# Backend API and Gateway Integration

New IoT service on port 3013 behind gateway `/api/v1/iot`. Main document Section 28.

## Endpoints

| Method | Path | Purpose | Auth | Success |
|---|---|---|---|---|
| POST | /api/v1/iot/devices/pairing-code | Generate short pairing code for a device (admin/nutritionist or device provisioning) | JWT (admin/clinician), device serial | 201 Created |
| POST | /api/v1/iot/devices/claim | Bind a paired device to the authenticated user | JWT (user), pairing_code | 200 OK / 409 Conflict |
| GET | /api/v1/iot/devices | List devices owned by the user (or all for admin) | JWT | 200 OK |
| GET | /api/v1/iot/devices/:id | Device details, battery, firmware version, last sync | JWT | 200 OK / 403 |
| PATCH | /api/v1/iot/devices/:id | Update device label or active state | JWT | 200 OK |
| GET | /api/v1/iot/devices/:id/status | Latest online/offline, battery, queue and sensor status | JWT | 200 OK |
| POST | /api/v1/iot/ingest | Ingest a single validated sensor reading | JWT (device/service scope) + device_id | 201 Created / 200 idempotent replay |
| POST | /api/v1/iot/ingest/batch | Ingest 1-50 readings from offline sync replay | JWT + device_id | 200 OK with per-record accepted/duplicate/error |
| GET | /api/v1/iot/readings | Query historical readings by device and time range (paginated) | JWT | 200 OK |
| GET | /api/v1/iot/readings/latest | Latest reading for dashboard | JWT | 200 OK |
| GET | /api/v1/iot/readings/:id | Single reading detail | JWT | 200 OK / 404 |
| GET | /api/v1/iot/alerts | List health/technical alerts | JWT | 200 OK |
| PATCH | /api/v1/iot/alerts/:id | Acknowledge or resolve an alert | JWT | 200 OK |
| GET | /api/v1/iot/summary/daily | Daily health summary (aggregates) for charts | JWT | 200 OK |
| GET | /api/v1/iot/admin/devices | Admin device registry and sync status | JWT (admin) | 200 OK |
| POST | /api/v1/iot/admin/devices/:id/revoke | Revoke device credentials (lost/stolen) | JWT (admin) | 200 OK |
| GET | /api/v1/iot/health | Service liveness and dependency check | Public (internal probe) | 200 OK |

## Gateway patch

Add to `backend/gateway/.env.example`: `IOT_SERVICE_URL=http://localhost:3013`. Proxy `/api/v1/iot` to `IOT_SERVICE_URL` stripping the `/api/v1/iot` prefix and forwarding Authorization headers. See `integration/backend/`.

## Behaviour rules

- Idempotency: unique `(device_id, reading_id)`; duplicates return 200 with duplicates count.
- Batch limit 1-50 readings; partial success allowed with per-record errors.
- Validation ranges: HR 20-250, SpO2 50-100, temperature -40..85, movement >=0; reject future timestamps >5 min skew.
- Owner check on all user queries; admin role for registry/revoke.
- Pairing code: 6-digit random, stored hash, single use, 10 min expiry, max 5 attempts / 15 min.
- Error envelope `{error:{code,message,details?}}`.

## Status

Contract designed; implementation reference under `integration/backend/`. All tests PENDING INTEGRATION.
