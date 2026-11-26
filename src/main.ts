import './style.css'
import { ObdScheduler, type DashboardState } from './obd/scheduler.ts'
import { MockTransport } from './transport/mock.ts'
import { SerialTransport } from './transport/serial.ts'
import { BleTransport } from './transport/ble.ts'
import { TransportError } from './transport/types.ts'

const app = document.querySelector<HTMLDivElement>('#app')!
const scheduler = new ObdScheduler()

app.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark">Miata <span>96</span></div>
        <div class="brand-sub">NA · OBD Dashboard</div>
      </div>
      <div class="status-cluster">
        <div class="pill" id="status-pill" data-live="false">
          <span class="dot"></span>
          <span id="status-text">Disconnected</span>
        </div>
        <div class="mock-badge hidden" id="mock-badge">Mock mode</div>
        <div class="controls">
          <button type="button" class="primary" id="btn-connect">Connect mock</button>
          <button type="button" id="btn-disconnect" disabled>Disconnect</button>
          <button type="button" id="btn-serial" title="Stub — needs adapter">Serial</button>
          <button type="button" id="btn-ble" title="Stub — needs BLE UUID map">BLE</button>
        </div>
      </div>
    </header>

    <section class="hero-gauges" aria-label="Primary gauges">
      <div class="gauge-primary">
        <div class="gauge-label">Engine speed</div>
        <div class="gauge-value" id="rpm-value">—<span class="gauge-unit">rpm</span></div>
        <div class="rpm-arc" aria-hidden="true"><span id="rpm-bar"></span></div>
      </div>
      <div class="speed-block">
        <div class="gauge-label">Road speed</div>
        <div class="speed-dual" aria-live="polite">
          <div class="gauge-value" id="speed-mph">—<span class="gauge-unit">mph</span></div>
          <div class="speed-alt" id="speed-kmh">— <span class="speed-alt-unit">km/h</span></div>
        </div>
      </div>
    </section>

    <section class="secondary" aria-label="Secondary readings">
      <div class="metric" id="metric-coolant">
        <div class="metric-label">Coolant</div>
        <div class="metric-value" id="coolant-value">—<span class="metric-unit">°C</span></div>
      </div>
      <div class="metric" id="metric-throttle">
        <div class="metric-label">Throttle</div>
        <div class="metric-value" id="throttle-value">—<span class="metric-unit">%</span></div>
      </div>
      <div class="metric" id="metric-load">
        <div class="metric-label">Load</div>
        <div class="metric-value" id="load-value">—<span class="metric-unit">%</span></div>
      </div>
      <div class="metric" id="metric-o2">
        <div class="metric-label">O2 voltage</div>
        <div class="metric-value" id="o2-value">—<span class="metric-unit">V</span></div>
      </div>
    </section>

    <section class="diagnose" aria-label="Diagnostic trouble codes">
      <div>
        <h2>Trouble codes</h2>
        <ul class="dtc-list" id="dtc-list">
          <li class="dtc-empty">Connect to read DTCs</li>
        </ul>
      </div>
      <div class="dtc-actions">
        <button type="button" id="btn-refresh-dtc" disabled>Refresh</button>
        <button type="button" class="danger" id="btn-clear-dtc" disabled>Clear DTCs</button>
      </div>
    </section>

    <div class="meta-row">
      <span id="transport-label">Transport: —</span>
      <span id="poll-hz">Poll: —</span>
      <span id="pid-count">PIDs: —</span>
      <span class="error-line hidden" id="error-line"></span>
    </div>
  </div>

  <div class="dialog-backdrop hidden" id="clear-dialog" role="dialog" aria-modal="true" aria-labelledby="clear-title">
    <div class="dialog">
      <h3 id="clear-title">Clear diagnostic codes?</h3>
      <p>
        This resets stored DTCs and readiness monitors. Emissions testing
        may fail until drive cycles complete. Prefer ignition ON, engine OFF.
      </p>
      <div class="dialog-actions">
        <button type="button" id="btn-clear-cancel">Cancel</button>
        <button type="button" class="danger" id="btn-clear-confirm">Clear codes</button>
      </div>
    </div>
  </div>
`

const el = {
  statusPill: must('#status-pill'),
  statusText: must('#status-text'),
  mockBadge: must('#mock-badge'),
  btnConnect: must<HTMLButtonElement>('#btn-connect'),
  btnDisconnect: must<HTMLButtonElement>('#btn-disconnect'),
  btnSerial: must<HTMLButtonElement>('#btn-serial'),
  btnBle: must<HTMLButtonElement>('#btn-ble'),
  rpmValue: must('#rpm-value'),
  rpmBar: must('#rpm-bar'),
  speedMph: must('#speed-mph'),
  speedKmh: must('#speed-kmh'),
  coolantValue: must('#coolant-value'),
  throttleValue: must('#throttle-value'),
  loadValue: must('#load-value'),
  o2Value: must('#o2-value'),
  metricCoolant: must('#metric-coolant'),
  metricThrottle: must('#metric-throttle'),
  metricLoad: must('#metric-load'),
  metricO2: must('#metric-o2'),
  dtcList: must('#dtc-list'),
  btnRefreshDtc: must<HTMLButtonElement>('#btn-refresh-dtc'),
  btnClearDtc: must<HTMLButtonElement>('#btn-clear-dtc'),
  transportLabel: must('#transport-label'),
  pollHz: must('#poll-hz'),
  pidCount: must('#pid-count'),
  errorLine: must('#error-line'),
  clearDialog: must('#clear-dialog'),
  btnClearCancel: must<HTMLButtonElement>('#btn-clear-cancel'),
  btnClearConfirm: must<HTMLButtonElement>('#btn-clear-confirm'),
}

function must<T extends HTMLElement = HTMLElement>(sel: string): T {
  const node = app.querySelector<T>(sel) ?? document.querySelector<T>(sel)
  if (!node) throw new Error(`Missing ${sel}`)
  return node
}

function fmt(n: number | null, digits = 0): string {
  if (n == null || Number.isNaN(n)) return '—'
  return n.toFixed(digits)
}

function render(state: DashboardState): void {
  const live = state.status === 'connected'
  const connecting = state.status === 'connecting'
  const err = state.status === 'error'

  el.statusPill.dataset.live = live ? 'true' : 'false'
  el.statusPill.dataset.error = err ? 'true' : 'false'

  const statusLabel =
    state.status === 'connected'
      ? state.mockMode
        ? 'Mock connected'
        : 'Connected'
      : state.status === 'connecting'
        ? 'Connecting…'
        : state.status === 'error'
          ? 'Error'
          : 'Disconnected'

  el.statusText.textContent = statusLabel
  el.mockBadge.classList.toggle('hidden', !(live && state.mockMode))

  el.btnConnect.disabled = live || connecting
  el.btnConnect.classList.toggle('primary', !live && !connecting)
  el.btnDisconnect.disabled = !(live || connecting || err)
  el.btnRefreshDtc.disabled = !live
  el.btnClearDtc.disabled = !live
  el.btnSerial.disabled = live || connecting
  el.btnBle.disabled = live || connecting

  const rpm = state.values.rpm
  el.rpmValue.innerHTML = `${fmt(rpm, 0)}<span class="gauge-unit">rpm</span>`
  el.rpmValue.classList.toggle('hot', rpm != null && rpm >= 6500)
  const rpmPct = rpm == null ? 0 : Math.min(100, (rpm / 7200) * 100)
  el.rpmBar.style.width = `${rpmPct}%`

  // PID $0D is km/h; mph is derived for the US drive view
  const kmh = state.values.speedKmh
  const mph = kmh == null ? null : kmh * 0.621371
  el.speedMph.innerHTML = `${fmt(mph, 0)}<span class="gauge-unit">mph</span>`
  el.speedKmh.innerHTML =
    kmh == null
      ? `— <span class="speed-alt-unit">km/h</span>`
      : `${fmt(kmh, 0)} <span class="speed-alt-unit">km/h</span>`
  el.coolantValue.innerHTML = `${fmt(state.values.coolantC, 0)}<span class="metric-unit">°C</span>`
  el.throttleValue.innerHTML = `${fmt(state.values.throttle, 0)}<span class="metric-unit">%</span>`
  el.loadValue.innerHTML = `${fmt(state.values.load, 0)}<span class="metric-unit">%</span>`
  el.o2Value.innerHTML = `${fmt(state.values.o2V, 2)}<span class="metric-unit">V</span>`

  const supported = new Set(state.supportedPids)
  toggleMetric(el.metricCoolant, !live || supported.has(0x05) || state.values.coolantC != null)
  toggleMetric(el.metricThrottle, !live || supported.has(0x11) || state.values.throttle != null)
  toggleMetric(el.metricLoad, !live || supported.has(0x04) || state.values.load != null)
  toggleMetric(el.metricO2, !live || supported.has(0x14) || state.values.o2V != null)

  if (!live && state.dtcs.length === 0) {
    el.dtcList.innerHTML = `<li class="dtc-empty">Connect to read DTCs</li>`
  } else if (state.dtcs.length === 0) {
    el.dtcList.innerHTML = `<li class="dtc-empty">No codes reported</li>`
  } else {
    el.dtcList.innerHTML = state.dtcs
      .map(
        (d) => `
      <li class="dtc-item">
        <span class="dtc-code">${escapeHtml(d.code)}</span>
        <span class="dtc-meta">${escapeHtml(d.status)} · ${escapeHtml(d.description)}</span>
      </li>`,
      )
      .join('')
  }

  el.transportLabel.textContent = `Transport: ${state.transportLabel || '—'}`
  el.pollHz.textContent = `Poll: ${live ? `${state.pollHz.toFixed(1)} Hz` : '—'}`
  el.pidCount.textContent = `PIDs: ${state.supportedPids.length || '—'}`

  if (state.lastError) {
    el.errorLine.textContent = state.lastError
    el.errorLine.classList.remove('hidden')
  } else {
    el.errorLine.classList.add('hidden')
  }
}

function toggleMetric(node: HTMLElement, show: boolean): void {
  node.style.opacity = show ? '1' : '0.35'
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

scheduler.subscribe(render)

el.btnConnect.addEventListener('click', () => {
  void scheduler.connect(new MockTransport())
})

el.btnDisconnect.addEventListener('click', () => {
  void scheduler.disconnect()
})

el.btnSerial.addEventListener('click', async () => {
  try {
    await scheduler.connect(new SerialTransport())
  } catch (err) {
    const msg =
      err instanceof TransportError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err)
    alert(`Serial unavailable: ${msg}`)
  }
})

el.btnBle.addEventListener('click', async () => {
  try {
    await scheduler.connect(new BleTransport())
  } catch (err) {
    const msg =
      err instanceof TransportError
        ? err.message
        : err instanceof Error
          ? err.message
          : String(err)
    alert(`BLE unavailable: ${msg}`)
  }
})

el.btnRefreshDtc.addEventListener('click', () => {
  void scheduler.refreshDtcs()
})

el.btnClearDtc.addEventListener('click', () => {
  el.clearDialog.classList.remove('hidden')
})

el.btnClearCancel.addEventListener('click', () => {
  el.clearDialog.classList.add('hidden')
})

el.btnClearConfirm.addEventListener('click', async () => {
  el.clearDialog.classList.add('hidden')
  await scheduler.clearDtcs()
})

el.clearDialog.addEventListener('click', (e) => {
  if (e.target === el.clearDialog) el.clearDialog.classList.add('hidden')
})

// Auto-start mock so the dashboard is immediately alive for demos
void scheduler.connect(new MockTransport())
