# 96 Miata OBD Dashboard

Local **Vite + TypeScript PWA** for a **1996 Mazda MX-5 / Miata NA**: live gauges and DTCs over an ELM327-style link. **Mock transport is the default** so you can develop and demo before the car (and adapter) arrive.

## Quick start

```bash
cd miata-obd-dashboard
npm install
npm run dev
```

Open the URL Vite prints (usually `http://localhost:5173`). The app **auto-connects in mock mode** — you should see RPM/speed animate through an idle → drive → coast cycle, plus sample DTCs.

| Script | Purpose |
|--------|---------|
| `npm run dev` | Dev server with HMR |
| `npm run build` | Typecheck + production build → `dist/` |
| `npm run preview` | Serve the production build locally |

## Mock vs live

| Path | Status |
|------|--------|
| **Mock** (`MockTransport`) | Working now. Simulates ISO 9141-2 ELM327 replies for Mode 01 PIDs, Mode 03/07 DTCs, and Mode 04 clear. |
| **Web Serial** (`SerialTransport`) | Stubbed interface + requestPort flow. Use later with Classic Bluetooth SPP / USB-serial ELM after pairing. |
| **Web Bluetooth** (`BleTransport`) | Stub only — needs vendor UART service/characteristic UUIDs once a BLE adapter is chosen. |

Architecture:

```
UI gauges / DTCs
    → ObdScheduler (gentle sequential poll)
    → ElmSession (AT init, `>` sync)
    → ObdTransport (Mock | Serial | BLE)
```

PID support is discovered via Mode 01 `$00` bitmask (mock returns a realistic 96-NA-ish set). Polling stays gentle (~2–4 Hz for RPM/speed combined) for ISO K-line friendliness.

## PWA

`vite-plugin-pwa` ships a web app manifest and service worker. After a production build (or HTTPS host), Android Chrome can install it to the home screen. For phone LAN testing during development, use HTTPS or `adb reverse`.

## Safety notes

- Drive view keeps primary RPM + speed large (mph primary, km/h always shown under it — OBD `$0D` is km/h); DTC work is secondary.
- **Clear DTCs** requires an explicit confirm dialog (readiness monitors reset).
- Hobby diagnostic UI — not a certified scan tool.

## Project docs

Canonical plan and context live in the Cursor Project store:

- `docs/miata-obd-dashboard-plan.md`
- `docs/project-context.md`
