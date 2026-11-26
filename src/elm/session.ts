import type { ObdTransport } from '../transport/types.ts'

export class ElmSession {
  private transport: ObdTransport

  constructor(transport: ObdTransport) {
    this.transport = transport
  }

  async init(): Promise<void> {
    await this.command('ATZ', 3000)
    await delay(200)
    await this.command('ATE0')
    await this.command('ATL0')
    await this.command('ATS0')
    await this.command('ATH0')
    // Prefer ISO 9141-2 once known; ATSP0 for first discovery
    await this.command('ATSP3')
  }

  async command(cmd: string, timeoutMs = 2500): Promise<string> {
    const payload = cmd.endsWith('\r') ? cmd : `${cmd}\r`
    await this.transport.write(payload)
    return this.transport.readUntilPrompt(timeoutMs)
  }

  async requestPid(mode: number, pid: number): Promise<string> {
    const req = `${pad2(mode)}${pad2(pid)}`
    return this.command(req)
  }

  async requestMode(mode: number): Promise<string> {
    return this.command(pad2(mode))
  }
}

function pad2(n: number): string {
  return n.toString(16).toUpperCase().padStart(2, '0')
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}
