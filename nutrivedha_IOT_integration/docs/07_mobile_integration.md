# Mobile Application Integration

Six-screen specification and mobile integration notes. Main document Section 27 and wireframes in the PDF.

## Screens

| # | Screen | Purpose | Data/action |
|---|---|---|---|
| 1 | Device Connection | BLE scan and connect | BLE scan filtered by service UUID 0000a000; connect |
| 2 | Device Pairing | Claim ownership | POST /devices/claim with 6-digit code |
| 3 | Live Monitoring | Real-time vitals | BLE notify a002; fallback GET /readings/latest |
| 4 | Sensor Status | Health/battery/queue | BLE a003 or GET /devices/:id/status |
| 5 | Historical Data | Trends and summaries | GET /readings and GET /summary/daily |
| 6 | Offline Sync | Queue and sync control | BLE a004/a005; POST /ingest/batch for phone queue |

## BLE profile

| Characteristic | UUID suffix | Properties | Payload |
|---|---|---|---|
| Device identity | a001 | Read | serial, firmware, hardware_rev, model |
| Live vitals | a002 | Notify | HR, SpO2, temps, movement, quality, ts |
| Sensor status | a003 | Read/Notify | sensor states, battery, queue, last_sync |
| Sync control | a004 | Write | sync_start/stop/set_time |
| Sync batch | a005 | Notify/Write | chunked batches <=20 records or <=512 B |
| Pairing hint | a006 | Read | serial, pairing state (no secret) |

## Implementation notes

- Request Android 12+ BLUETOOTH_SCAN/CONNECT and legacy location permission; iOS NSBluetoothAlwaysUsageDescription.
- Reconnect by device serial, not MAC.
- Pairing ownership decided by backend, not BLE.
- Show quality badges; stale indicator after 15 s; never show raw stack traces.
- No health payloads in logs/analytics; disclaimer banner on Live and History.
