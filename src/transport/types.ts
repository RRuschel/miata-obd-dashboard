/** Byte-oriented link to an ELM327 (or mock). One request in flight at the session layer. */
export interface ObdTransport {
  readonly kind: TransportKind
  readonly label: string
  connect(): Promise<void>
  disconnect(): Promise<void>
  isConnected(): boolean
  /** Write raw ASCII/bytes; ELM expects CRLF-terminated commands. */
  write(data: string | Uint8Array): Promise<void>
  /**
   * Read until the ELM prompt `>` or timeout.
   * Implementations may buffer partial chunks.
   */
  readUntilPrompt(timeoutMs?: number): Promise<string>
}

export type TransportKind = 'mock' | 'serial' | 'ble'

export class TransportError extends Error {
  readonly code:
    | 'unsupported'
    | 'user-cancelled'
    | 'disconnected'
    | 'timeout'
    | 'init-failed'

  constructor(
    message: string,
    code:
      | 'unsupported'
      | 'user-cancelled'
      | 'disconnected'
      | 'timeout'
      | 'init-failed',
  ) {
    super(message)
    this.name = 'TransportError'
    this.code = code
  }
}
