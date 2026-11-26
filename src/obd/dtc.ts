import { extractObdHex, hexToBytes } from './decode.ts'

export interface DtcEntry {
  code: string
  status: 'stored' | 'pending'
  description: string
}

const DESCRIPTIONS: Record<string, string> = {
  P0300: 'Random/multiple cylinder misfire detected',
  P0171: 'System too lean (Bank 1)',
  P0420: 'Catalyst system efficiency below threshold (Bank 1)',
  P0301: 'Cylinder 1 misfire detected',
  P0302: 'Cylinder 2 misfire detected',
  P0303: 'Cylinder 3 misfire detected',
  P0304: 'Cylinder 4 misfire detected',
  P0113: 'Intake air temperature sensor circuit high',
  P0122: 'Throttle position sensor circuit low',
}

export function describeDtc(code: string): string {
  return DESCRIPTIONS[code] ?? 'Unknown / manufacturer-specific code'
}

/** Decode Mode 03 / 07 payload into DTC strings. */
export function decodeDtcResponse(
  raw: string,
  status: 'stored' | 'pending',
): DtcEntry[] {
  const hex = extractObdHex(raw)
  if (!hex) return []
  const bytes = hexToBytes(hex)
  let offset = 0
  if (bytes.length >= 5 && bytes[0] === 0x48 && bytes[1] === 0x6b) offset = 3
  const mode = bytes[offset]
  if (mode !== 0x43 && mode !== 0x47) return []

  const data = bytes.slice(offset + 1)
  const codes: DtcEntry[] = []
  for (let i = 0; i + 1 < data.length; i += 2) {
    const a = data[i]!
    const b = data[i + 1]!
    if (a === 0 && b === 0) continue
    const code = bytesToDtc(a, b)
    codes.push({ code, status, description: describeDtc(code) })
  }
  return codes
}

function bytesToDtc(a: number, b: number): string {
  const typeBits = (a >> 6) & 0x03
  const types = ['P', 'C', 'B', 'U'] as const
  const type = types[typeBits] ?? 'P'
  const n = ((a & 0x3f) << 8) | b
  return `${type}${n.toString(16).toUpperCase().padStart(4, '0')}`
}
