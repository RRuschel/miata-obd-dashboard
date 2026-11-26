import type { ObdTransport } from './types.ts'

/**
 * Simulates an ISO 9141-2 ELM327 over time: idle → drive → coast.
 * Speaks the same AT / Mode 01–04 text protocol the live session expects.
 */
export class MockTransport implements ObdTransport {
  readonly kind = 'mock' as const
  readonly label = 'Mock ELM327 (ISO 9141-2)'

  private connected = false
  private buffer = ''
  private startedAt = 0
  private echo = true
  private spaces = true
  private headers = false
  private protocol = 'AUTO'
  /** Sample stored + pending DTCs until cleared. */
  private storedDtcs = ['P0300', 'P0171']
  private pendingDtcs = ['P0420']
  private milOn = true

  async connect(): Promise<void> {
    this.connected = true
    this.startedAt = performance.now()
    this.buffer = ''
    // Brief ISO bus-init feel
    await delay(180)
  }

  async disconnect(): Promise<void> {
    this.connected = false
    this.buffer = ''
  }

  isConnected(): boolean {
    return this.connected
  }

  async write(data: string | Uint8Array): Promise<void> {
    if (!this.connected) throw new Error('Mock transport not connected')
    const text =
      typeof data === 'string' ? data : new TextDecoder().decode(data)
    const cmd = text.replace(/[\r\n]+/g, '').trim()
    if (!cmd) return

    // Approximate ISO 9141 / ELM round-trip feel (not instant)
    const upper = cmd.toUpperCase()
    const latency =
      upper === 'ATZ' || upper === 'ATD'
        ? 220
        : upper.startsWith('AT')
          ? 40
          : 90 + Math.floor(Math.random() * 50)
    await delay(latency)

    const reply = this.handle(cmd)
    const echoed = this.echo ? `${cmd}\r` : ''
    this.buffer += `${echoed}${reply}\r\n>`
  }

  async readUntilPrompt(timeoutMs = 3000): Promise<string> {
    if (!this.connected) throw new Error('Mock transport not connected')
    const deadline = performance.now() + timeoutMs
    while (performance.now() < deadline) {
      const idx = this.buffer.indexOf('>')
      if (idx !== -1) {
        const chunk = this.buffer.slice(0, idx + 1)
        this.buffer = this.buffer.slice(idx + 1)
        return chunk
      }
      await delay(8)
    }
    throw new Error('MockTransport read timeout')
  }

  private handle(cmd: string): string {
    const upper = cmd.toUpperCase()

    if (upper === 'ATZ' || upper === 'ATD') {
      this.echo = true
      this.spaces = true
      this.headers = false
      this.protocol = 'AUTO'
      return 'ELM327 v1.5'
    }
    if (upper.startsWith('ATE')) {
      this.echo = upper.endsWith('1')
      return 'OK'
    }
    if (upper.startsWith('ATL') || upper.startsWith('ATM')) return 'OK'
    if (upper.startsWith('ATS')) {
      this.spaces = upper.endsWith('1')
      return 'OK'
    }
    if (upper.startsWith('ATH')) {
      this.headers = upper.endsWith('1')
      return 'OK'
    }
    if (upper.startsWith('ATSP')) {
      this.protocol = upper.slice(4) || '0'
      return 'OK'
    }
    if (upper === 'ATI') return 'ELM327 v1.5'
    if (upper === 'ATDP' || upper === 'ATDPN') {
      return this.protocol === '3' || this.protocol === '03'
        ? 'ISO 9141-2'
        : 'AUTO, ISO 9141-2'
    }
    if (upper === 'ATRVV' || upper === 'ATRV') return '12.4V'

    // Mode 04 — clear DTCs
    if (upper === '04' || upper === '0400') {
      this.storedDtcs = []
      this.pendingDtcs = []
      this.milOn = false
      return this.formatObd('44')
    }

    // Mode 03 — stored DTCs
    if (upper === '03') {
      return this.formatDtcResponse('43', this.storedDtcs)
    }

    // Mode 07 — pending
    if (upper === '07') {
      return this.formatDtcResponse('47', this.pendingDtcs)
    }

    // Mode 01
    if (/^01[0-9A-F]{2}$/.test(upper)) {
      const pid = parseInt(upper.slice(2), 16)
      const payload = this.mode01(pid)
      if (payload == null) return 'NO DATA'
      return this.formatObd(`41${pad2(pid)}${payload}`)
    }

    return '?'
  }

  private mode01(pid: number): string | null {
    const t = (performance.now() - this.startedAt) / 1000
    const drive = driveCycle(t)

    switch (pid) {
      case 0x00:
        // Bitmask: PIDs 01–20 supported (bits for 01,03,04,05,06,07,0B,0C,0D,0E,0F,11,14,1C,1F)
        // Byte layout: A B C D for PIDs 01-08, 09-10, 11-18, 19-20
        return 'BE3EB813'
      case 0x01: {
        const dtcCount = this.storedDtcs.length & 0x7f
        const a = (this.milOn ? 0x80 : 0) | dtcCount
        return `${pad2(a)}070000`
      }
      case 0x03:
        // Closed loop
        return '02'
      case 0x04: {
        const load = Math.round(clamp(drive.load, 0, 100) * 2.55)
        return pad2(load)
      }
      case 0x05: {
        const cool = Math.round(clamp(drive.coolantC, -40, 215) + 40)
        return pad2(cool)
      }
      case 0x06: {
        // STFT ~ ± a few %
        const pct = 50 + Math.round(Math.sin(t * 0.7) * 4)
        return pad2(pct)
      }
      case 0x07: {
        const pct = 50 + Math.round(Math.sin(t * 0.15) * 3)
        return pad2(pct)
      }
      case 0x0b: {
        const map = Math.round(clamp(drive.mapKpa, 0, 255))
        return pad2(map)
      }
      case 0x0c: {
        const rpm4 = Math.round(clamp(drive.rpm, 0, 16383.75) * 4)
        return pad2((rpm4 >> 8) & 0xff) + pad2(rpm4 & 0xff)
      }
      case 0x0d: {
        return pad2(Math.round(clamp(drive.speedKmh, 0, 255)))
      }
      case 0x0e: {
        // Timing advance degrees: (A/2) - 64
        const deg = 12 + Math.sin(t * 0.4) * 3
        return pad2(Math.round((deg + 64) * 2))
      }
      case 0x0f: {
        return pad2(Math.round(clamp(drive.iatC, -40, 215) + 40))
      }
      case 0x11: {
        const tps = Math.round(clamp(drive.throttle, 0, 100) * 2.55)
        return pad2(tps)
      }
      case 0x14: {
        // Narrowband O2 voltage A/200, STFT B
        const v = clamp(drive.o2V, 0, 1.275)
        const a = Math.round(v * 200)
        const b = 50 + Math.round(Math.sin(t * 2.2) * 6)
        return pad2(a) + pad2(b)
      }
      case 0x1c:
        // OBD-II as defined by CARB
        return '01'
      case 0x1f: {
        const sec = Math.min(65535, Math.floor(t))
        return pad2((sec >> 8) & 0xff) + pad2(sec & 0xff)
      }
      default:
        return null
    }
  }

  private formatObd(hex: string): string {
    const spaced = this.spaces
      ? hex.match(/.{1,2}/g)?.join(' ') ?? hex
      : hex
    if (this.headers) return `48 6B 10 ${spaced}`
    return spaced
  }

  private formatDtcResponse(modeEcho: string, codes: string[]): string {
    if (codes.length === 0) {
      return this.formatObd(`${modeEcho}000000`)
    }
    const packed = codes.map(dtcToBytes).join('')
    // Pad to even DTC slots of 2 bytes; ELM often returns count implicitly via frames
    return this.formatObd(`${modeEcho}${packed}`)
  }
}

interface DriveState {
  rpm: number
  speedKmh: number
  coolantC: number
  throttle: number
  load: number
  o2V: number
  mapKpa: number
  iatC: number
}

/** ~45s loop: idle → pull → cruise → coast → idle */
function driveCycle(t: number): DriveState {
  const phase = t % 45
  let rpm: number
  let speed: number
  let throttle: number
  let load: number

  if (phase < 8) {
    // Idle
    rpm = 820 + Math.sin(t * 3.1) * 35 + Math.sin(t * 11) * 8
    speed = 0
    throttle = 8 + Math.sin(t * 1.2) * 1.5
    load = 18 + Math.sin(t * 0.9) * 2
  } else if (phase < 18) {
    // Acceleration
    const u = (phase - 8) / 10
    const ease = u * u * (3 - 2 * u)
    rpm = 820 + ease * 4200 + Math.sin(t * 8) * 40
    speed = ease * 95
    throttle = 35 + ease * 45 + Math.sin(t * 2) * 3
    load = 35 + ease * 50
  } else if (phase < 32) {
    // Cruise
    rpm = 2800 + Math.sin(t * 0.6) * 120 + Math.sin(t * 4) * 25
    speed = 88 + Math.sin(t * 0.5) * 4
    throttle = 28 + Math.sin(t * 0.7) * 4
    load = 42 + Math.sin(t * 0.55) * 5
  } else {
    // Coast / brake to stop
    const u = (phase - 32) / 13
    rpm = 2800 - u * 1980 + Math.sin(t * 2) * 30
    speed = Math.max(0, 88 * (1 - u * u))
    throttle = 10 + (1 - u) * 8
    load = 25 + (1 - u) * 15
  }

  const warmup = Math.min(1, t / 90)
  const coolantC = 45 + warmup * 42 + Math.sin(t * 0.08) * 1.2
  const o2V =
    0.1 +
    0.35 * (0.5 + 0.5 * Math.sin(t * 2.4)) +
    0.15 * (0.5 + 0.5 * Math.sin(t * 5.1))
  const mapKpa = 35 + load * 0.55 + Math.sin(t * 1.1) * 2
  const iatC = 22 + warmup * 8 + Math.sin(t * 0.05) * 1.5

  return {
    rpm: Math.max(0, rpm),
    speedKmh: Math.max(0, speed),
    coolantC,
    throttle: clamp(throttle, 0, 100),
    load: clamp(load, 0, 100),
    o2V,
    mapKpa,
    iatC,
  }
}

function dtcToBytes(code: string): string {
  // P0xxx → A = high nibble type|digit, B = remaining
  const typeChar = code[0]!.toUpperCase()
  const typeMap: Record<string, number> = { P: 0, C: 1, B: 2, U: 3 }
  const type = typeMap[typeChar] ?? 0
  const digits = code.slice(1)
  const n = parseInt(digits, 16)
  const a = (type << 6) | ((n >> 8) & 0x3f)
  const b = n & 0xff
  return pad2(a) + pad2(b)
}

function pad2(n: number): string {
  return (n & 0xff).toString(16).toUpperCase().padStart(2, '0')
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n))
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
