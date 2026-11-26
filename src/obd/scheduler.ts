import type { ObdTransport } from '../transport/types.ts'
import { ElmSession } from '../elm/session.ts'
import { decodeMode01, decodeSupportPayload } from './decode.ts'
import { decodeDtcResponse, type DtcEntry } from './dtc.ts'
import {
  FAST_PIDS,
  MEDIUM_PIDS,
  SLOW_PIDS,
  parseSupportBitmask,
} from './pids.ts'

export type ConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error'

export interface LiveValues {
  rpm: number | null
  speedKmh: number | null
  coolantC: number | null
  throttle: number | null
  load: number | null
  o2V: number | null
}

export interface DashboardState {
  status: ConnectionStatus
  transportLabel: string
  mockMode: boolean
  lastError: string | null
  supportedPids: number[]
  values: LiveValues
  dtcs: DtcEntry[]
  pollHz: number
}

type Listener = (state: DashboardState) => void

const emptyValues = (): LiveValues => ({
  rpm: null,
  speedKmh: null,
  coolantC: null,
  throttle: null,
  load: null,
  o2V: null,
})

export class ObdScheduler {
  private session: ElmSession | null = null
  private transport: ObdTransport | null = null
  private running = false
  private listeners = new Set<Listener>()
  private supported = new Set<number>()
  private rpmSamples = 0
  private pollWindowStart = performance.now()
  private state: DashboardState = {
    status: 'disconnected',
    transportLabel: '',
    mockMode: true,
    lastError: null,
    supportedPids: [],
    values: emptyValues(),
    dtcs: [],
    pollHz: 0,
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    fn(this.state)
    return () => this.listeners.delete(fn)
  }

  getState(): DashboardState {
    return this.state
  }

  async connect(transport: ObdTransport): Promise<void> {
    if (this.running) await this.disconnect()

    this.patch({
      status: 'connecting',
      lastError: null,
      values: emptyValues(),
      dtcs: [],
      transportLabel: transport.label,
      mockMode: transport.kind === 'mock',
    })

    try {
      await transport.connect()
      this.transport = transport
      this.session = new ElmSession(transport)
      await this.session.init()
      await this.discover()
      this.patch({ status: 'connected' })
      this.running = true
      void this.loop()
      void this.refreshDtcs()
    } catch (err) {
      this.running = false
      this.session = null
      await transport.disconnect().catch(() => undefined)
      this.transport = null
      this.patch({
        status: 'error',
        lastError: err instanceof Error ? err.message : String(err),
      })
    }
  }

  async disconnect(): Promise<void> {
    this.running = false
    await this.transport?.disconnect().catch(() => undefined)
    this.session = null
    this.transport = null
    this.patch({
      status: 'disconnected',
      values: emptyValues(),
      pollHz: 0,
    })
  }

  async refreshDtcs(): Promise<void> {
    if (!this.session || this.state.status !== 'connected') return
    try {
      const storedRaw = await this.session.requestMode(0x03)
      const pendingRaw = await this.session.requestMode(0x07)
      const stored = decodeDtcResponse(storedRaw, 'stored')
      const pending = decodeDtcResponse(pendingRaw, 'pending')
      this.patch({ dtcs: [...stored, ...pending] })
    } catch (err) {
      this.patch({
        lastError: err instanceof Error ? err.message : String(err),
      })
    }
  }

  async clearDtcs(): Promise<void> {
    if (!this.session || this.state.status !== 'connected') return
    await this.session.requestMode(0x04)
    await this.refreshDtcs()
  }

  private async discover(): Promise<void> {
    if (!this.session) return
    const raw = await this.session.requestPid(0x01, 0x00)
    const payload = decodeSupportPayload(raw)
    this.supported = new Set()
    if (payload) {
      for (const pid of parseSupportBitmask(payload, 1)) {
        this.supported.add(pid)
      }
    } else {
      ;[0x04, 0x05, 0x0c, 0x0d, 0x11, 0x14].forEach((p) => this.supported.add(p))
    }
    this.patch({ supportedPids: [...this.supported].sort((a, b) => a - b) })
    try {
      localStorage.setItem(
        'miata-obd-supported-pids',
        JSON.stringify([...this.supported]),
      )
    } catch {
      /* ignore */
    }
  }

  private async loop(): Promise<void> {
    let tick = 0
    while (this.running && this.session) {
      const queue: number[] = []
      for (const pid of FAST_PIDS) {
        if (this.supported.has(pid)) queue.push(pid)
      }
      if (tick % 2 === 0) {
        for (const pid of MEDIUM_PIDS) {
          if (this.supported.has(pid)) queue.push(pid)
        }
      }
      if (tick % 5 === 0) {
        for (const pid of SLOW_PIDS) {
          if (this.supported.has(pid)) queue.push(pid)
        }
      }

      for (const pid of queue) {
        if (!this.running || !this.session) break
        try {
          const raw = await this.session.requestPid(0x01, pid)
          const value = decodeMode01(raw, pid)
          if (value != null) this.applyPid(pid, value)
          if (pid === 0x0c) this.noteRpmSample()
        } catch (err) {
          this.patch({
            lastError: err instanceof Error ? err.message : String(err),
          })
          await delay(200)
        }
      }

      tick++
      await delay(40)
    }
  }

  private applyPid(pid: number, value: number): void {
    const v = { ...this.state.values }
    switch (pid) {
      case 0x0c:
        v.rpm = value
        break
      case 0x0d:
        v.speedKmh = value
        break
      case 0x05:
        v.coolantC = value
        break
      case 0x11:
        v.throttle = value
        break
      case 0x04:
        v.load = value
        break
      case 0x14:
        v.o2V = value
        break
    }
    this.patch({ values: v })
  }

  /** Report how often the primary RPM PID updates (target ~2–4 Hz). */
  private noteRpmSample(): void {
    this.rpmSamples++
    const now = performance.now()
    const elapsed = (now - this.pollWindowStart) / 1000
    if (elapsed >= 1) {
      this.patch({ pollHz: this.rpmSamples / elapsed })
      this.rpmSamples = 0
      this.pollWindowStart = now
    }
  }

  private patch(partial: Partial<DashboardState>): void {
    this.state = { ...this.state, ...partial }
    for (const fn of this.listeners) fn(this.state)
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
