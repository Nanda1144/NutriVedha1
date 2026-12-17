# 03 - Software Integration

This document covers the requested sections **16. Backend Integration**, **17. Database Integration**, **18. Frontend Integration**, and **19. Real-Time Data Flow**.

The reference implementation lives in:

- [`reference/backend/`](./reference/backend/) - Express + Socket.IO service (`@nutrivedha/service-iot`)
- [`reference/prisma/iot.prisma`](./reference/prisma/iot.prisma) - Prisma models to merge
- [`reference/frontend/`](./reference/frontend/) - typed service, hook, and UI components
- [`reference/gateway/gateway-iot.patch.md`](./reference/gateway/gateway-iot.patch.md) - exact gateway/env/script changes

Nothing here is wired into the live build automatically. The team copies the
reference files into the monorepo when it is ready, exactly as described in each
section.

---

## 16. Backend Integration

### 16.1 Where the service fits

The platform is a TypeScript monorepo with React frontends, an Express gateway
on port **8080**, and per-domain Express microservices (auth 3001, user 3002, and
so on up to analytics 3011). This proposal adds one more microservice, **iot**, on
port **3012**, behind the same gateway pattern:

```text
Browser (user/admin)
      |  HTTPS  + WebSocket
      v
API Gateway :8080  --- /api/v1/iot --->  IoT service :3012  --->  PostgreSQL
                                            |
                                            +-- Socket.IO --> Browser
```

The IoT service is the only new process. It reuses the existing PostgreSQL
database through Prisma; it does not create a second database.

### 16.2 Service responsibilities

| Responsibility | Detail |
|---|---|
| Device ingest | Validate and store one reading per upload |
| Device identity | Hash-and-match device tokens; scope to one device |
| Pairing | Create and consume one-time pairing codes |
| Ownership | Map each device to exactly one `User` |
| Idempotency | De-duplicate on `(deviceId, deviceReadingId)` |
| Alerts | Apply wellness thresholds and store `HealthAlert` rows |
| Realtime | Push readings, device status, and alerts over Socket.IO |
| Admin | List/revoke devices, create pairing codes, report stats |

The service deliberately does **not** own user accounts, JWT issuance, or
medical records. It trusts the JWT that the gateway forwards and only reads the
`sub`/`role` claims.

### 16.3 Folder structure (after integration)

```text
backend/services/iot/
├── package.json
├── tsconfig.json
├── .env.example
├── README.md
└── src/
    ├── index.ts          <- app, HTTP server, Socket.IO, route mounting
    ├── config.ts         <- env parsing and alert thresholds
    ├── prisma.ts         <- PrismaClient singleton
    ├── security.ts       <- hashing, token generation, auth middleware
    ├── schemas.ts        <- Zod request schemas
    ├── serialize.ts      <- Decimal/Date -> JSON DTOs
    ├── alerts.ts         <- wellness threshold evaluation
    ├── realtime.ts       <- Socket.IO room helpers
    ├── types.ts          <- Express Request augmentation
    └── routes/
        ├── ingest.ts     <- POST /ingest
        ├── devices.ts    <- claim/list/latest/history/summary/revoke
        ├── alerts.ts     <- list/ack
        └── admin.ts      <- admin device + pairing + stats
```

### 16.4 API surface

All routes below are what the service sees after the gateway strips
`/api/v1/iot`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | none | Liveness |
| POST | `/ingest` | device token | Ingest one reading |
| POST | `/devices/claim` | user JWT | Claim with a pairing code; returns token once |
| GET | `/devices` | user JWT | List the user's devices + latest reading |
| GET | `/devices/:id` | user JWT | One device |
| DELETE | `/devices/:id` | user JWT | Revoke the user's device |
| GET | `/devices/:id/latest` | user JWT | Latest reading |
| GET | `/devices/:id/readings` | user JWT | History (`from`, `to`, `limit`) |
| GET | `/devices/:id/summary` | user JWT | Daily summary (`date`) |
| GET | `/alerts` | user JWT | Alerts (`?unacknowledged=true`) |
| PATCH | `/alerts/:id/ack` | user JWT | Acknowledge an alert |
| GET | `/admin/devices` | admin JWT | All devices + owner + latest |
| POST | `/admin/pairing-codes` | admin JWT | Create a one-time code |
| POST | `/admin/devices/:id/revoke` | admin JWT | Revoke any device |
| GET | `/admin/stats` | admin JWT | Counts for the dashboard |

### 16.5 Device authentication

The device sends `Authorization: Bearer <deviceToken>` on every ingest. The
service never stores the raw token:

```text
stored      = sha256(rawToken + DEVICE_TOKEN_PEPPER)
on request  = sha256(headerToken + DEVICE_TOKEN_PEPPER)
lookup      = Device WHERE tokenHash = <computed> AND status = 'ACTIVE'
```

`deviceAuth` in `security.ts` performs this lookup and attaches `req.device`.
The ingest route then enforces `payload.deviceId === req.device.hardwareId`, so a
token can only write to its own device. The backend never accepts a `userId`
from the device; it uses the `userId` already linked to the device row.

### 16.6 Pairing and claim flow

```text
Admin                         IoT service                     Device
  | POST /admin/pairing-codes     |                              |
  |   { hardwareId }              |                              |
  |------------------------------>| store code hash (30 min)     |
  |<------------------------------| return code (once)           |
  |                               |                              |
User                            |                              |
  | POST /devices/claim           |                              |
  |   { hardwareId, code, name }  |                              |
  |------------------------------>| verify hash, expiry, unclaimed|
  |                               | create Device row            |
  |                               | generate raw token, store hash
  |<------------------------------| return deviceToken (once)    |
  |                               |                              |
  | copy deviceToken into device firmware secrets.h             |
  |                               |<---- POST /ingest (Bearer) ---|
```

The claim response is the **only** time the raw device token is returned. The
user (or admin) copies it into `secrets.h` and re-flashes. If it is lost, revoke
and re-claim.

### 16.7 Request validation

Every route validates its body/query with Zod (`schemas.ts`) before touching the
database. The ingest schema mirrors the firmware payload and rejects
out-of-range values (for example `spo2Percent` outside 0-100, or an invalid ISO
timestamp). Validation failures return:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid payload",
    "details": { "fieldErrors": { "readingId": ["Required"] } }
  }
}
```

Zod is already a dependency of the existing services, so no new validation
concept is introduced.

### 16.8 Idempotency

The firmware may retry after a lost response. Ingest first looks up
`(deviceId, deviceReadingId)`:

- If found, it returns **200** with `{ duplicate: true }` and writes nothing.
- If not found, it creates the row and returns **201**.
- Under a race, the unique index raises Prisma `P2002`, which is caught and
  also returned as a duplicate.

This means a network retry can never create two readings.

### 16.9 Response envelope and status codes

The service follows the platform envelope `{ success, data, meta }`:

| Status | When |
|---:|---|
| 200 | Health, duplicate ingest, list/get success |
| 201 | New reading stored, device claimed, pairing code created |
| 400 | Validation error, invalid/expired pairing code |
| 401 | Missing/invalid token, unknown or revoked device |
| 403 | Device id mismatch, non-admin on admin route |
| 404 | Device/alert not found or not owned by the user |
| 409 | Device already claimed |
| 500 | Unexpected error (logged, generic message returned) |

### 16.10 Rate limiting (recommended)

The reference service does not include a limiter to keep the drop-in small. For
production, add `express-rate-limit` keyed on the device id for `/ingest` (for
example 30 requests/minute) and keyed on IP for auth endpoints. This protects
the database from a misbehaving or spoofed device.

### 16.11 Security controls

| Control | Implementation |
|---|---|
| User auth | JWT verified with the shared `JWT_SECRET` (`userAuth`) |
| Admin auth | Role allow-list + `permissions:['*']` (`adminOnly`) |
| Device auth | Hashed token lookup, ACTIVE status required |
| Token storage | SHA-256 + pepper; raw token never persisted |
| Pairing codes | SHA-256 + separate pepper; single-use + expiry |
| Ownership checks | Every user route filters by `userId` |
| Revocation | `status='REVOKED'` plus token-hash rotation |
| Input validation | Zod on every route |
| Body size | `express.json({ limit: '32kb' })` |
| Transport | HTTPS in production; Socket.IO over WSS |

> **JWT assumption:** the current auth service is still a health-check stub, so
> the reference service assumes the standard `{ sub, role }` claims. When the
> real auth service issues tokens, confirm the claim names and update
> `userAuth` if needed.

### 16.12 Gateway integration

Add one line to the gateway `services` array:

```ts
{ prefix: '/api/v1/iot', target: serviceTarget('IOT_SERVICE_URL', 'http://localhost:3012') },
```

The gateway strips the prefix, so `POST /api/v1/iot/ingest` becomes `POST
/ingest`. The complete diff, env variables, and verification commands are in
[`reference/gateway/gateway-iot.patch.md`](./reference/gateway/gateway-iot.patch.md).

### 16.13 Environment variables

| Variable | Purpose |
|---|---|
| `PORT` | Service port (3012) |
| `JWT_SECRET` | Verify user/admin tokens; must match the auth service |
| `DEVICE_TOKEN_PEPPER` | Server-side pepper for device token hashes |
| `PAIRING_CODE_PEPPER` | Server-side pepper for pairing code hashes |
| `CORS_ALLOWED_ORIGINS` | Frontend origins for REST and Socket.IO |
| `DEVICE_OFFLINE_SECONDS` | Online/offline threshold (default 90) |
| `ALERT_HIGH_HR`, `ALERT_LOW_HR`, `ALERT_LOW_SPO2`, `ALERT_HIGH_TEMP_C` | Optional threshold overrides |

### 16.14 Operational notes

- The service logs unhandled errors but never logs raw tokens or JWTs.
- Start it with the other services (`dev:all`) so the gateway target exists.
- In development, the browser connects to Socket.IO on `:3012` directly because
  the gateway does not proxy upgrades. See section 19.7.

---

## 17. Database Integration

### 17.1 New tables

Merge [`reference/prisma/iot.prisma`](./reference/prisma/iot.prisma) into
`database/schema/schema.prisma`. It adds five tables:

| Table | Purpose |
|---|---|
| `devices` | One row per physical ESP32, owned by a `User` |
| `device_pairing_codes` | One-time claim codes (hashed) |
| `sensor_readings` | Time-series measurements from devices |
| `health_alerts` | Threshold alerts derived from readings |
| `daily_health_summaries` | Optional per-day aggregates |

Plus five relation fields on the existing `User` model:
`devices`, `sensorReadings`, `healthAlerts`, `dailyHealthSummaries` (and the
`DevicePairingCode` table is intentionally unlinked so an admin can pre-generate
codes before a device is claimed).

### 17.2 Entity relationships

```text
User 1---* Device 1---* SensorReading
              |               |
              |               *---* HealthAlert
              |
              *---* DailyHealthSummary

User 1---* SensorReading
User 1---* HealthAlert
User 1---* DailyHealthSummary

DevicePairingCode  (standalone: hardwareId + codeHash + expiry)
```

- A `User` can own many `Device`s.
- A `Device` produces many `SensorReading`s.
- A `HealthAlert` can point at the reading that triggered it (`SetNull` on delete).
- Summaries are per `(user, device, date)`.

### 17.3 Key fields and constraints

| Table | Constraint | Why |
|---|---|---|
| `devices` | `hardware_id` unique | One row per physical board |
| `devices` | `token_hash` unique | Fast, deterministic auth lookup |
| `device_pairing_codes` | `hardware_id`, `expires_at` indexed | Fast claim + cleanup |
| `sensor_readings` | `@@unique([deviceId, deviceReadingId])` | Idempotent ingest |
| `sensor_readings` | `@@index([userId, receivedAt])` | History queries |
| `sensor_readings` | `@@index([deviceId, receivedAt])` | Per-device history |
| `health_alerts` | `@@index([userId, createdAt])` | Alert feed |
| `daily_health_summaries` | `@@unique([userId, deviceId, summaryDate])` | One summary per day |

Measurements use `Decimal` (not `Float`) so values round-trip cleanly; the
`quality` flags are stored as `Json` exactly as received.

### 17.4 Why `Decimal` and `Json`

- **Decimal** avoids binary floating-point drift in stored health values and
  keeps `NULL` distinct from `0`. The service converts to `number` only when
  building JSON responses.
- **Json** stores the arbitrary `quality` object without forcing a schema
  change every time the firmware adds a flag.

### 17.5 Migration steps

```bash
# from the repo root
npm run --prefix backend db:migrate -- --name add_iot_monitoring
npm run --prefix backend db:generate
```

The migrate command uses `database/schema/schema.prisma` as configured in
`backend/package.json`. Review the generated SQL before applying it to a shared
database. On a fresh environment, `prisma migrate deploy` is the production-safe
command.

### 17.6 Data volume estimate

At one reading every 15 seconds, a device produces **5,760 rows/day**. For a
five-member team with five devices, that is about **29k rows/day** or **10.5M
rows/year**. This is small for PostgreSQL, but recommended practices are:

- Keep `sensor_readings` append-only.
- Add a retention policy later (for example, roll raw rows older than 90 days
  into `daily_health_summaries` and delete them).
- Always query with `receivedAt` bounds and a `LIMIT`.

### 17.7 Privacy and compliance

- `sensor_readings` are health-adjacent data. Apply the same access rules as
  `medical_reports`: only the owner and authorised admins can read them.
- Never log raw tokens, JWTs, or full payloads in production.
- The device payload carries no name, email, or `userId`; the mapping lives only
  in the server-side `devices` row.
- Store only what is used. Do not store raw PPG waveforms; store derived values.
- Follow the platform's existing encryption guidance for any export of health
  data.

### 17.8 Optional daily summary job

The summary endpoint computes on demand when no stored row exists. A nightly job
can persist summaries for faster dashboards:

```text
for each active (user, device):
  aggregate readings for the previous UTC day
  upsert daily_health_summaries on (userId, deviceId, summaryDate)
```

This is a documented follow-up, not part of the drop-in service.

---

## 18. Frontend Integration

### 18.1 User dashboard: live vitals

Add a `/health/live` route under the protected `UserLayout` and render the live
panel. The reference component is
[`reference/frontend/LiveVitalsPanel.tsx`](./reference/frontend/LiveVitalsPanel.tsx).

Routing edit in `frontend/user/src/routes/AppRoutes.tsx`:

```tsx
const LiveVitals = lazy(() => import('../pages/MyHealthLive').then((m) => ({ default: m.MyHealthLive })));

// inside the protected <Route element={<UserLayout />}> block:
<Route path="/health/live" element={<LiveVitals />} />
```

A minimal page wrapper:

```tsx
import { LiveVitalsPanel } from '../components/health/LiveVitalsPanel';
import { useIotDevices } from '../hooks/useIotDevices'; // or fetch directly

export const MyHealthLive = () => {
  const { devices } = useIotDevices();
  const deviceId = devices[0]?.id;
  return (
    <div className="p-6">
      <h1 className="text-2xl font-semibold text-forest mb-4">Live Vitals</h1>
      <LiveVitalsPanel deviceId={deviceId} />
    </div>
  );
};
```

Add a sidebar link in `frontend/user/src/components/navigation/UserSidebar.tsx`
under the My Health group:

```tsx
{ label: 'Live Vitals', to: '/health/live', icon: Activity }
```

### 18.2 Claiming a device (user)

Show a small form that posts to `iotService.claimDevice`, then display the
returned `deviceToken` once with a warning to save it:

```tsx
const { device, deviceToken } = await iotService.claimDevice({
  hardwareId: 'esp32-health-node-001',
  code: pairingCode,
  name: 'My Node',
});
// Show deviceToken in a one-time dialog with a copy button.
```

### 18.3 Admin dashboard: device monitoring

Add a protected admin route and page. The reference page is
[`reference/frontend/DeviceMonitorPage.tsx`](./reference/frontend/DeviceMonitorPage.tsx).

Routing edit in `frontend/admin/src/routes/AppRoutes.tsx`:

```tsx
const DeviceMonitorPage = lazy(() => import('../pages/DeviceMonitorPage').then((m) => ({ default: m.DeviceMonitorPage })));

// inside the protected AdminLayout block:
<Route path="/admin/devices" element={<DeviceMonitorPage />} />
```

Add a navigation entry in the admin sidebar (for example under "Infrastructure &
Governance"):

```tsx
{ label: 'Connected Devices', to: '/admin/devices', icon: Cpu }
```

### 18.4 API client (`iotService.ts`)

The reference [`reference/frontend/iotService.ts`](./reference/frontend/iotService.ts)
wraps every endpoint and returns typed data. Copy it to:

- `frontend/user/src/services/iotService.ts`
- `frontend/admin/src/services/iotService.ts`

Both existing `apiClient` files already attach the correct bearer token
(`nv_user_token` / `nv_admin_token`) and point at `/api/v1`, so the service paths
(`/iot/...`) go through the gateway unchanged.

### 18.5 Realtime hook

[`reference/frontend/useLiveVitals.ts`](./reference/frontend/useLiveVitals.ts)
opens a Socket.IO connection, listens for `iot:vitals`, and falls back to a 15 s
REST poll when the socket is not connected.

```bash
# one-time dependency
npm install socket.io-client --workspace frontend/user
npm install socket.io-client --workspace frontend/admin
```

The hook reads the token from `localStorage` and passes it as
`socket.handshake.auth.token`, which the service verifies.

### 18.6 UX states to implement

| State | UI |
|---|---|
| Connecting | Neutral badge, skeleton or "Connecting" |
| Live | Success badge, values update in place |
| Polling | Warning badge "Polling" |
| Offline / stale | Danger badge + "Last updated ..." |
| No finger | Show `--` and "No finger" hint |
| Invalid measurement | Show `--` and the matching quality hint |
| No device | Empty state with "Claim a device" action |
| Claim success | One-time token dialog with copy + warning |

The panel already handles null values and quality flags; do not replace `--`
with a zero, because zero would be a fabricated measurement.

### 18.7 Visual language

Use the existing `@shared` components (`Card`, `Badge`, `Button`,
`AnimatedNumber`) and the earth-tone Tailwind tokens (`forest`, `teal`,
`ink-muted`, `surface-border`) so the new pages match the rest of the product.
The reference panel and device table follow this convention.

### 18.8 Disclaimers

Every live-vitals view must include a short, visible line such as:

> Wellness estimate, not a medical diagnosis.

The reference panel renders this under the title.

### 18.9 Frontend environment

```dotenv
# frontend/user/.env and frontend/admin/.env
VITE_IOT_WS_URL=http://localhost:3012
```

`VITE_API_BASE_URL` is unchanged because REST goes through the gateway.

---

## 19. Real-Time Data Flow

### 19.1 End-to-end sequence

```text
1. ESP32 samples sensors and assembles JSON.
2. ESP32 POSTs to /api/v1/iot/ingest with its device token.
3. Gateway forwards to the IoT service (prefix stripped).
4. deviceAuth hashes the token and finds the ACTIVE device.
5. Zod validates the body; deviceId must match the token's device.
6. Idempotency check on (deviceId, deviceReadingId).
7. Reading inserted; device.lastSeenAt/battery/firmware updated.
8. Wellness thresholds evaluated; HealthAlert rows may be inserted.
9. Service emits:
     - `iot:vitals`        -> room user:<userId>
     - `iot:device-status` -> rooms user:<userId> and admin:devices
     - `iot:alert`         -> rooms user:<userId> and admin:devices
10. Browser socket receives the event and updates the panel.
11. If the socket is down, the hook polls GET /devices/:id/latest every 15 s.
```

Diagram references: **Diagram 5** (`diagrams/05-data-flow.svg`) and **Diagram 7**
(`diagrams/07-software-integration.svg`).

### 19.2 Timing and latency

| Stage | Typical |
|---|---|
| Sensor compute + upload interval | 15 s |
| Device → gateway (same network) | 20-100 ms |
| Gateway → IoT service | < 5 ms (localhost) |
| DB insert + alerts | 10-40 ms |
| Socket fan-out to browser | < 50 ms |
| End-to-end (device to screen) | ~15 s cadence, sub-second transport |

The 15 s cadence is a design choice for battery and traffic, not a transport
limit. Lowering `SEND_INTERVAL_MS` increases resolution at the cost of power.

### 19.3 Socket.IO rooms

| Room | Members | Receives |
|---|---|---|
| `user:<userId>` | The device owner's browser | `iot:vitals`, `iot:device-status`, `iot:alert` |
| `admin:devices` | Admin browsers | `iot:device-status`, `iot:alert` |

Rooms are joined automatically on connection based on the verified JWT
(`userId` and `role`). A user never receives another user's readings because the
emit target is derived from the device's owning `userId`, not from client input.

### 19.4 Event payloads

`iot:vitals`:

```json
{
  "id": "uuid",
  "deviceId": "uuid",
  "readingId": "esp32-health-node-001-305419896-17",
  "heartRateBpm": 74.0,
  "spo2Percent": 97.2,
  "skinTemperatureC": 33.4,
  "accelMagnitude": 1.02,
  "movementIndex": 0.03,
  "batteryVoltage": 4.05,
  "batteryPercent": 83,
  "quality": { "fingerPresent": true, "hrValid": true, "spo2Valid": true, "tempValid": true, "motionValid": true },
  "recordedAt": "2026-12-14T09:15:00Z",
  "receivedAt": "2026-12-14T09:15:01Z"
}
```

`iot:device-status`:

```json
{
  "userId": "uuid",
  "deviceId": "uuid",
  "hardwareId": "esp32-health-node-001",
  "online": true,
  "lastSeenAt": "2026-12-14T09:15:01Z",
  "batteryPercent": 83
}
```

`iot:alert`:

```json
{
  "id": "uuid",
  "userId": "uuid",
  "deviceId": "uuid",
  "type": "LOW_SPO2",
  "severity": "CRITICAL",
  "message": "Estimated SpO2 88.0% is below 90%. This is a wellness estimate, not a diagnosis.",
  "value": 88.0,
  "createdAt": "2026-12-14T09:15:01Z"
}
```

### 19.5 Failure handling

| Failure | Behaviour |
|---|---|
| Device offline | No rows; panel shows stale/offline until next upload |
| Upload 5xx/timeout | Firmware queues and retries later |
| Duplicate reading | 200 duplicate; no double insert |
| Socket disconnect | Hook switches to 15 s polling |
| Service restart | Clients auto-reconnect (Socket.IO reconnection) |
| Invalid token | 401; device cannot ingest until re-claimed |
| Revoked device | 401; admin/user see REVOKED in the UI |

### 19.6 Why polling is still present

Sockets are an optimisation, not a requirement. The REST endpoints are the
source of truth, so a browser that never opens a socket (or loses it) still
works. This also makes the feature testable with `curl` alone.

### 19.7 Socket security and the gateway

- The service verifies the JWT during the Socket.IO handshake (`io.use`).
- Unauthenticated sockets are rejected before they join any room.
- In development the browser connects directly to `http://localhost:3012`
  because the current gateway does not proxy WebSocket upgrades.
- In production, either expose the IoT service with restricted CORS or add the
  WebSocket proxy described in the gateway patch file.

---

Next: [`04-project-plan.md`](./04-project-plan.md) for cost, staffing, timeline,
testing, safety, limitations, and references.
