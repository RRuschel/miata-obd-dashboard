import type { ObdTransport } from './types.ts'
import { TransportError } from './types.ts'

/**
 * Stub for Web Serial → Bluetooth Classic SPP ELM327.
 * Not required for MVP mock; throws until a real adapter path is wired.
 */
export class SerialTransport implements ObdTransport {
  readonly kind = 'serial' as const
  readonly label = 'Web Serial (Classic BT / USB)'

  private port: SerialPort | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null
  private readBuf = ''
  private abort: AbortController | null = null

  async connect(): Promise<void> {
    if (!('serial' in navigator)) {
      throw new TransportError(
        'Web Serial is not available in this browser',
        'unsupported',
      )
    }
    try {
      this.port = await navigator.serial.requestPort()
      await this.port.open({ baudRate: 38400 })
      this.writer = this.port.writable!.getWriter()
      this.reader = this.port.readable!.getReader()
      this.abort = new AbortController()
      void this.pump()
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        throw new TransportError('No serial port selected', 'user-cancelled')
      }
      throw err
    }
  }

  async disconnect(): Promise<void> {
    this.abort?.abort()
    try {
      await this.reader?.cancel()
    } catch {
      /* ignore */
    }
    this.reader?.releaseLock()
    try {
      await this.writer?.close()
    } catch {
      /* ignore */
    }
    this.writer?.releaseLock()
    await this.port?.close().catch(() => undefined)
    this.port = null
    this.reader = null
    this.writer = null
    this.readBuf = ''
  }

  isConnected(): boolean {
    return this.port != null
  }

  async write(data: string | Uint8Array): Promise<void> {
    if (!this.writer) throw new TransportError('Serial not connected', 'disconnected')
    const bytes =
      typeof data === 'string' ? new TextEncoder().encode(data) : data
    await this.writer.write(bytes)
  }

  async readUntilPrompt(timeoutMs = 5000): Promise<string> {
    const deadline = performance.now() + timeoutMs
    while (performance.now() < deadline) {
      const idx = this.readBuf.indexOf('>')
      if (idx !== -1) {
        const chunk = this.readBuf.slice(0, idx + 1)
        this.readBuf = this.readBuf.slice(idx + 1)
        return chunk
      }
      await delay(15)
    }
    throw new TransportError('Serial read timeout', 'timeout')
  }

  private async pump(): Promise<void> {
    if (!this.reader) return
    const dec = new TextDecoder()
    try {
      while (!this.abort?.signal.aborted) {
        const { value, done } = await this.reader.read()
        if (done) break
        if (value) this.readBuf += dec.decode(value, { stream: true })
      }
    } catch {
      /* closed */
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

/** Minimal Serial typings so the stub compiles without @types. */
interface SerialPort {
  open(options: { baudRate: number }): Promise<void>
  close(): Promise<void>
  readonly readable: ReadableStream<Uint8Array> | null
  readonly writable: WritableStream<Uint8Array> | null
}

interface Serial {
  requestPort(): Promise<SerialPort>
}

declare global {
  interface Navigator {
    serial: Serial
  }
}
