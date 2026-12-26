# Mobile integration notes (React Native / Capacitor)

Mirrors the six wireframes and Section 27. Reference only; mobile tests TC-20, TC-24, TC-25,
TC-30 are PENDING INTEGRATION.

## API base and auth

- Base URL: gateway `http://<gateway-host>:8080/api/v1/iot`
- Headers: `Authorization: Bearer <user JWT>` (login token from existing auth service), `x-request-id`
- JSON error envelope: `{ "error": { "code": "...", "message": "...", "details"?: ... } }`
- No health payload in crash logs/analytics.

## Endpoints used by screens

| Screen | Call |
|---|---|
| 1 Connect | BLE scan filtered on service UUID `0000a000-0000-1000-8000-00805f9b34fb`, connect, read `a001` identity |
| 2 Pairing | `POST /devices/claim` `{ pairing_code }` (6 digits, single-use, 10 min expiry) |
| 3 Live | BLE `a002` notifications; fallback `GET /readings/latest?device_id=` |
| 4 Sensor status | Read `a003`; fallback `GET /devices/{id}/status`; alerts via `GET /alerts?status=OPEN` |
| 5 History | `GET /readings?device_id=&from=&to=&limit=100`, `GET /summary/daily?device_id=&date=YYYY-MM-DD` |
| 6 Offline sync | Write `SYNC_START` to `a004`; reassemble `a005` chunks; optional phone upload via `POST /ingest/batch` with device scope token |

## BLE contract

- Service: `0000a000-0000-1000-8000-00805f9b34fb`
- `a001` identity (read): `serial|firmware|hardware_rev|model`
- `a002` live vitals (notify): JSON same fields as a reading record (`reading_id`, `recorded_at`,
  `heart_rate_bpm`, `spo2_pct`, `skin_temp_c`, `ambient_temp_c`, `accel_mean_g`,
  `movement_index`, `quality`, `source`)
- `a003` status (read/notify): `{"battery_pct":…,"queue":…,"wifi":"…","sensors":{…}}`
- `a004` sync control (write): ASCII `SYNC_START` / `SYNC_STOP`
- `a005` sync batch (notify chunks): concatenate chunks until complete JSON parses; each batch is
  `{ batch_id, device_serial, transport:"BLE", readings:[…] }`; apply idempotently by `reading_id`
- `a006` pairing hint (read): identity only; **no secret is ever exposed over BLE**

## Permissions

- Android 12+: `BLUETOOTH_SCAN` (neverForLocation where acceptable), `BLUETOOTH_CONNECT`.
- Android <=11: `ACCESS_FINE_LOCATION` for scan; explain rationale.
- iOS: `NSBluetoothAlwaysUsageDescription`.
- Reconnect by serial from `a001`, not by MAC address (iOS hides MACs).

## UX rules

- Always show the wellness disclaimer chip: "Wellness estimate — not a medical device."
- Mark readings stale after 15 s without a fresh sample; show `—` for null values.
- Show `quality` badges GOOD / POOR / INVALID; never hide INVALID readings silently.
- Pairing screen explains that the backend binds ownership using the pairing code; the phone
  never stores a device secret.
- Offline queue screen shows SD queue count from `a003` and battery/voltage from the device.

## Suggested file layout (future)

```
mobile/src/iot/
  api/iotClient.ts        // typed fetch wrapper around gateway endpoints
  ble/bleManager.ts       // scan, connect, MTU, characteristic subscribe/write, chunk reassembly
  screens/ConnectScreen.tsx
  screens/PairingScreen.tsx
  screens/LiveScreen.tsx
  screens/StatusScreen.tsx
  screens/HistoryScreen.tsx
  screens/SyncScreen.tsx
```
