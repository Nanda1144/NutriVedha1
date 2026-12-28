# IoT backend integration (port 3013)

Reference for the new NutriVedha IoT service. Not production-ready; tests TC-26..TC-29 are
PENDING INTEGRATION. Wire it into the existing backend as `backend/services/iot` (or your layout)
with the gateway patch below.

## Files

- `iot-service.ts` — Express + `pg` reference implementation of the main endpoints.
- `gateway.patch.md` — exact additions to `backend/gateway/src/index.ts` and `.env.example`.
- `../prisma/iot.prisma` — six additive Prisma models (merge into `database/schema/schema.prisma`).
- `../sql/iot_schema.sql` — equivalent PostgreSQL DDL for manual migration review.
- `../mobile/README.md` — mobile API/BLE integration notes and six-screen checklist.

## Auth model

- The existing gateway verifies NutriVedha JWTs and injects `x-user-id`, `x-user-role`,
  `x-user-email`. The IoT service trusts those headers **only** when bound to localhost behind the gateway.
- User endpoints: `role = user`; admin endpoints: `role = admin` (or existing admin portal role names).
- Device ingest: issue a device-scoped JWT at provisioning (`role: "device"`, `sub: <device_id>`,
  `serial: <device_serial>`), signed with the same `JWT_SECRET`. Gateway forwards
  `x-user-id = device_id`, `x-user-role = device`. The firmware sends it as
  `Authorization: Bearer <IOT_DEVICE_TOKEN>`; the service checks the device row is ACTIVE and matches the body.
  Long-lived device credentials are a pilot simplification; rotate/revoke via `/admin/devices/:id/revoke`.

## Run (local)

```powershell
$env:DATABASE_URL = "postgresql://postgres:postgres@localhost:5432/nutrivedha"
$env:JWT_SECRET = "same-secret-as-gateway"
$env:IOT_SERVICE_PORT = "3013"
node --loader ts-node/esm iot-service.ts
```
