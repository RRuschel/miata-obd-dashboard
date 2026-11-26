export interface PidDefinition {
  pid: number
  name: string
  unit: string
  bytes: number
  decode: (data: number[]) => number
  /** Hide from secondary strip if false after discovery */
  gauge?: 'primary' | 'secondary' | 'hidden'
}

export const MODE01: Record<number, PidDefinition> = {
  0x04: {
    pid: 0x04,
    name: 'Load',
    unit: '%',
    bytes: 1,
    decode: ([a]) => ((a ?? 0) * 100) / 255,
    gauge: 'secondary',
  },
  0x05: {
    pid: 0x05,
    name: 'Coolant',
    unit: '°C',
    bytes: 1,
    decode: ([a]) => (a ?? 0) - 40,
    gauge: 'secondary',
  },
  0x06: {
    pid: 0x06,
    name: 'STFT',
    unit: '%',
    bytes: 1,
    decode: ([a]) => ((a ?? 0) - 128) * 100 / 128,
    gauge: 'hidden',
  },
  0x0b: {
    pid: 0x0b,
    name: 'MAP',
    unit: 'kPa',
    bytes: 1,
    decode: ([a]) => a ?? 0,
    gauge: 'hidden',
  },
  0x0c: {
    pid: 0x0c,
    name: 'RPM',
    unit: 'rpm',
    bytes: 2,
    decode: ([a, b]) => ((a ?? 0) * 256 + (b ?? 0)) / 4,
    gauge: 'primary',
  },
  0x0d: {
    pid: 0x0d,
    name: 'Speed',
    unit: 'km/h',
    bytes: 1,
    decode: ([a]) => a ?? 0,
    gauge: 'primary',
  },
  0x0f: {
    pid: 0x0f,
    name: 'IAT',
    unit: '°C',
    bytes: 1,
    decode: ([a]) => (a ?? 0) - 40,
    gauge: 'hidden',
  },
  0x11: {
    pid: 0x11,
    name: 'Throttle',
    unit: '%',
    bytes: 1,
    decode: ([a]) => ((a ?? 0) * 100) / 255,
    gauge: 'secondary',
  },
  0x14: {
    pid: 0x14,
    name: 'O2',
    unit: 'V',
    bytes: 2,
    decode: ([a]) => (a ?? 0) / 200,
    gauge: 'secondary',
  },
  0x1f: {
    pid: 0x1f,
    name: 'Run time',
    unit: 's',
    bytes: 2,
    decode: ([a, b]) => (a ?? 0) * 256 + (b ?? 0),
    gauge: 'hidden',
  },
}

/** PIDs we poll for the drive view, in priority order within each tier. */
export const FAST_PIDS = [0x0c, 0x0d] as const
export const MEDIUM_PIDS = [0x11, 0x04] as const
export const SLOW_PIDS = [0x05, 0x14] as const

/**
 * Parse Mode 01 PID $00 (or $20/$40) bitmask into supported PID numbers.
 * `base` is the first PID in the 32-bit window (1, 33, 65…).
 */
export function parseSupportBitmask(bytes: number[], base = 1): number[] {
  const supported: number[] = []
  for (let i = 0; i < 4; i++) {
    const byte = bytes[i] ?? 0
    for (let bit = 7; bit >= 0; bit--) {
      if (byte & (1 << bit)) {
        const pid = base + i * 8 + (7 - bit)
        supported.push(pid)
      }
    }
  }
  return supported
}
