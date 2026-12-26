# Gateway patch (IoT route)

The existing gateway verifies the JWT, strips client-supplied identity headers and injects
`x-user-id` / `x-user-role` / `x-user-email` before proxying. IoT is just one more `ServiceRoute`.

## 1. `backend/gateway/.env.example`

```dotenv
IOT_SERVICE_URL=http://localhost:3013
```

## 2. `backend/gateway/src/index.ts`

Add near the other `*_SERVICE_URL` constants (after `ANALYTICS_SERVICE_URL`):

```ts
const IOT_SERVICE_URL = (process.env.IOT_SERVICE_URL ?? 'http://localhost:3013').replace(/\/+$/, '');
```

Add entries to the `services: ServiceRoute[]` array (before `notifications`):

```ts
{ prefix: '/api/v1/iot', target: serviceTarget('IOT_SERVICE_URL', 'http://localhost:3013') },
```

`pathRewrite` strips `/api/v1/iot`, so:

| Public (gateway) | IoT service receives |
|---|---|
| `GET /api/v1/iot/health` | `GET /health` |
| `POST /api/v1/iot/ingest/batch` | `POST /ingest/batch` |
| `GET /api/v1/iot/readings?device_id=...` | `GET /readings?device_id=...` |

## 3. Public/internal allowlist

`/health` is unauthenticated at the service, but the gateway requires auth on `/api/v1/*`
except its allowlist. Add only `GET /api/v1/iot/health` to the gateway's internal probe
allowlist if needed; all other IoT paths stay JWT-protected.

## 4. Device JWTs for upload

Issue device tokens at provisioning with the same `JWT_SECRET`:

```json
{ "sub": "<device_id>", "role": "device", "serial": "<device_serial>", "iat": 0, "exp": 0 }
```

The gateway forwards `x-user-id=<device_id>` and `x-user-role=device`; `iot-service.ts`
checks that the device row is `ACTIVE` and that `device_serial` matches. For the guided pilot
a long-lived device JWT is acceptable; rotate via revoke + re-provision. User login tokens (role
`user`) can read devices/readings/alerts but cannot call ingest. Admin tokens reach `/admin/devices*`.
