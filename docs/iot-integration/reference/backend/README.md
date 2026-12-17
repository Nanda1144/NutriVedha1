# IoT service reference (`@nutrivedha/service-iot`)

A drop-in Express + Socket.IO service for device ingest and remote monitoring.
It is kept outside `backend/services` so it cannot break the existing build until
the team chooses to integrate it.

## Install into the monorepo

1. Copy this folder to `backend/services/iot`.
2. In `backend/package.json`, add `services/iot` to the `build` and `dev:all`
   scripts (see `reference/gateway/gateway-iot.patch.md`).
3. Merge `reference/prisma/iot.prisma` into `database/schema/schema.prisma`
   (including the `User` relation fields listed at the bottom of that file).
4. Run `npm install` at the repo root, then:
   - `npm run --prefix backend db:migrate`
   - `npm run --prefix backend db:generate`
5. Add the variables from `.env.example` to the repo root `.env`.
6. Start the service: `npm run --prefix services/iot dev` (from `backend/`) or
   add it to `dev:all`.

## Endpoints

The gateway maps `/api/v1/iot` to this service and strips the prefix, so the
paths below are what the service sees.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | Liveness |
| POST | `/ingest` | device token | Device uploads one reading |
| POST | `/devices/claim` | user JWT | Claim a device with a pairing code; returns the token once |
| GET | `/devices` | user JWT | List the user's devices with the latest reading |
| GET | `/devices/:id` | user JWT | One device |
| DELETE | `/devices/:id` | user JWT | Revoke the user's device |
| GET | `/devices/:id/latest` | user JWT | Latest reading |
| GET | `/devices/:id/readings` | user JWT | History (`from`, `to`, `limit`) |
| GET | `/devices/:id/summary` | user JWT | Daily summary (`date=YYYY-MM-DD`) |
| GET | `/alerts` | user JWT | Alerts (`?unacknowledged=true`) |
| PATCH | `/alerts/:id/ack` | user JWT | Acknowledge an alert |
| GET | `/admin/devices` | admin JWT | All devices + owner + latest reading |
| POST | `/admin/pairing-codes` | admin JWT | Create a one-time pairing code |
| POST | `/admin/devices/:id/revoke` | admin JWT | Revoke any device |
| GET | `/admin/stats` | admin JWT | Device/reading/alert counts |

## Socket.IO

Connect with the same JWT the REST client uses:

```ts
import { io } from 'socket.io-client';
const socket = io('http://localhost:3012', { auth: { token } });
socket.on('iot:vitals', (reading) => { /* ... */ });
socket.on('iot:device-status', (status) => { /* ... */ });
socket.on('iot:alert', (alert) => { /* ... */ });
```

Rooms are joined automatically:

- `user:<userId>` for a user's private readings and alerts.
- `admin:devices` for admins (all device status and alerts).

The current gateway does not proxy WebSocket upgrades. In development connect
directly to `http://localhost:3012`. In production add WebSocket support to the
gateway (see the patch file) or expose the IoT service and restrict origins.

## Security notes

- Device tokens and pairing codes are stored only as SHA-256 hashes with a
  pepper (`DEVICE_TOKEN_PEPPER`, `PAIRING_CODE_PEPPER`). The raw device token is
  returned exactly once at claim time.
- The device token is scoped to a single device; `ingest` rejects a payload whose
  `deviceId` differs from the authenticated device.
- Revoking a device rotates its token hash, so the old token stops working even
  if `status` is later changed.
- Ingest is idempotent on `(deviceId, deviceReadingId)`.
- Alerts are wellness flags, not diagnoses.

## Not included (documented follow-ups)

- A scheduled job to persist `DailyHealthSummary` rows (the summary endpoint
  computes on demand when no stored row exists).
- An offline-device scanner that raises `DEVICE_OFFLINE` alerts.
- Rate limiting per device (add `express-rate-limit` keyed on device id).
