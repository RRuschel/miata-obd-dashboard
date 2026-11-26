import type { ObdTransport } from './types.ts'
import { TransportError } from './types.ts'

/**
 * Stub for Web Bluetooth GATT UART-style ELM327 adapters.
 * Service/characteristic UUIDs vary by vendor — filled in when a BLE dongle is chosen.
 */
export class BleTransport implements ObdTransport {
  readonly kind = 'ble' as const
  readonly label = 'Web Bluetooth (BLE ELM)'

  private device: BluetoothDevice | null = null

  async connect(): Promise<void> {
    if (!('bluetooth' in navigator)) {
      throw new TransportError(
        'Web Bluetooth is not available in this browser',
        'unsupported',
      )
    }
    throw new TransportError(
      'BLE transport is stubbed — pick Mock for MVP, or wire adapter UUIDs after hardware arrives',
      'unsupported',
    )
  }

  async disconnect(): Promise<void> {
    this.device?.gatt?.disconnect()
    this.device = null
  }

  isConnected(): boolean {
    return this.device?.gatt?.connected === true
  }

  async write(_data: string | Uint8Array): Promise<void> {
    throw new TransportError('BLE not connected', 'disconnected')
  }

  async readUntilPrompt(_timeoutMs?: number): Promise<string> {
    throw new TransportError('BLE not connected', 'disconnected')
  }
}

interface BluetoothRemoteGATTServer {
  readonly connected: boolean
  disconnect(): void
}

interface BluetoothDevice {
  readonly gatt?: BluetoothRemoteGATTServer
}

interface Bluetooth {
  requestDevice(options: unknown): Promise<BluetoothDevice>
}

declare global {
  interface Navigator {
    bluetooth: Bluetooth
  }
}
