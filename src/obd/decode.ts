import { MODE01 } from './pids.ts'

/** Strip ELM echo / headers / whitespace and return uppercase hex pairs. */
export function extractObdHex(raw: string): string {
  const lines = raw
    .replace(/>/g, '')
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean)

  const hexLines: string[] = []
  for (const line of lines) {
    const upper = line.toUpperCase()
    if (
      upper === 'OK' ||
      upper === 'SEARCHING...' ||
      upper === 'STOPPED' ||
      upper.startsWith('ELM') ||
      upper.startsWith('AT') ||
      upper === '?' ||
      upper === 'NODATA' ||
      upper === 'NO DATA' ||
      upper === 'UNABLE TO CONNECT' ||
      upper === 'BUSY' ||
      upper === 'CAN ERROR'
    ) {
      continue
    }
    // Drop pure echo of the request (e.g. "010C")
    if (/^[0-9A-F]{2,8}$/.test(upper) && upper.length <= 4 && !upper.startsWith('4')) {
      // Could be request echo without spaces — skip short non-41 lines later
    }
    const cleaned = upper.replace(/[^0-9A-F]/g, '')
    if (cleaned.length >= 2) hexLines.push(cleaned)
  }

  // Prefer the response that starts with 4x (positive response)
  const positive = hexLines.find((h) => /^4[0-9A-F]/.test(h))
  return positive ?? hexLines[hexLines.length - 1] ?? ''
}

export function hexToBytes(hex: string): number[] {
  const clean = hex.replace(/\s+/g, '')
  const out: number[] = []
  for (let i = 0; i + 1 < clean.length; i += 2) {
    out.push(parseInt(clean.slice(i, i + 2), 16))
  }
  return out
}

export function decodeMode01(raw: string, expectedPid: number): number | null {
  const hex = extractObdHex(raw)
  if (!hex) return null
  const bytes = hexToBytes(hex)
  // Optional ISO headers: 48 6B 10 …
  let offset = 0
  if (bytes.length >= 6 && bytes[0] === 0x48 && bytes[1] === 0x6b) {
    offset = 3
  }
  if (bytes[offset] !== 0x41) return null
  if (bytes[offset + 1] !== expectedPid) return null
  const data = bytes.slice(offset + 2)
  const def = MODE01[expectedPid]
  if (!def) {
    // Support bitmask etc. — return raw first byte as placeholder; callers handle specially
    return data[0] ?? null
  }
  return def.decode(data)
}

export function decodeSupportPayload(raw: string): number[] | null {
  const hex = extractObdHex(raw)
  if (!hex) return null
  const bytes = hexToBytes(hex)
  let offset = 0
  if (bytes.length >= 6 && bytes[0] === 0x48 && bytes[1] === 0x6b) offset = 3
  if (bytes[offset] !== 0x41 || bytes[offset + 1] !== 0x00) return null
  return bytes.slice(offset + 2, offset + 6)
}
