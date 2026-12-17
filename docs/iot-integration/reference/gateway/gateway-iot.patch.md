# Gateway, environment, and script changes for the IoT service

These are the exact edits needed to route the new IoT service through the
existing gateway. All paths are relative to the repository root.

## 1. `.env.example` (and `.env`)

Add the service port and URL next to the other services:

```dotenv
# --- MICROSERVICES PORTS ---
IOT_SERVICE_PORT=3012

# --- GATEWAY -> MICROSERVICE TARGETS ---
IOT_SERVICE_URL=http://localhost:3012
# Render production example:
# IOT_SERVICE_URL=https://iotbackend.nutrivedha.render.app

# --- IOT SERVICE ---
JWT_SECRET=replace_with_the_same_jwt_secret_used_by_the_auth_service
DEVICE_TOKEN_PEPPER=replace_with_a_long_random_device_pepper
PAIRING_CODE_PEPPER=replace_with_a_long_random_pairing_pepper
DEVICE_OFFLINE_SECONDS=90
```

## 2. `backend/gateway/src/index.ts`

Add one entry to the `services` array (after the analytics line):

```ts
const services = [
  // ...existing entries...
  { prefix: '/api/v1/analytics', target: serviceTarget('ANALYTICS_SERVICE_URL', 'http://localhost:3011') },
  { prefix: '/api/v1/iot', target: serviceTarget('IOT_SERVICE_URL', 'http://localhost:3012') },
];
```

No other gateway change is required for REST. The gateway strips
`/api/v1/iot`, so `POST /api/v1/iot/ingest` reaches `POST /ingest` on the IoT
service.

## 3. Root `package.json`

Add build and dev entries:

```json
{
  "scripts": {
    "dev:iot": "npm run --prefix backend/services/iot dev"
  }
}
```

And in `backend/package.json`, add `services/iot` to both scripts:

```json
{
  "scripts": {
    "build": "tsc -b gateway services/auth services/user services/ai services/medical services/telemedicine services/marketplace services/orders services/fitness services/notification services/analytics services/iot",
    "dev:all": "concurrently \"npm run --prefix gateway dev\" \"npm run --prefix services/auth dev\" \"npm run --prefix services/user dev\" \"npm run --prefix services/ai dev\" \"npm run --prefix services/medical dev\" \"npm run --prefix services/telemedicine dev\" \"npm run --prefix services/fitness dev\" \"npm run --prefix services/marketplace dev\" \"npm run --prefix services/orders dev\" \"npm run --prefix services/notification dev\" \"npm run --prefix services/analytics dev\" \"npm run --prefix services/iot dev\""
  }
}
```

## 4. Copy the service

```text
docs/iot-integration/reference/backend/   -> backend/services/iot/
docs/iot-integration/reference/prisma/iot.prisma -> merge into database/schema/schema.prisma
```

Then:

```bash
npm install
npm run --prefix backend db:migrate
npm run --prefix backend db:generate
npm run --prefix backend/services/iot dev
```

## 5. Frontend environment

REST calls go through the existing gateway, so `VITE_API_BASE_URL` is unchanged.
Only the realtime endpoint is new:

```dotenv
# frontend/user/.env and frontend/admin/.env
VITE_IOT_WS_URL=http://localhost:3012
```

In production, point `VITE_IOT_WS_URL` at the deployed IoT service (or add the
WebSocket proxy below and point it at the gateway).

## 6. Optional: WebSocket proxying through the gateway

The current gateway uses `app.listen(...)` and does not handle WebSocket
upgrades. For development it is simpler to connect the browser directly to
`http://localhost:3012` (as the reference hook does). To proxy sockets in
production, change the gateway to use an explicit HTTP server:

```ts
import http from 'http';
// ...
const server = http.createServer(app);
server.on('upgrade', (req, socket, head) => {
  if (req.url?.startsWith('/api/v1/iot/socket.io')) {
    const target = serviceTarget('IOT_SERVICE_URL', 'http://localhost:3012');
    // Use http-proxy (not http-proxy-middleware) for raw upgrades.
    proxy.ws(req, socket, head, { target });
  }
});
server.listen(PORT, () => {
  console.log(`[NutriVedha API Gateway] Running on port ${PORT}`);
});
```

This requires adding the `http-proxy` package and CORS/origin checks for the
socket handshake. If the team does not need production sockets, skip this step
and keep the direct connection.

## 7. Verification

```bash
# Service health (direct)
curl http://localhost:3012/health

# Through the gateway
curl http://localhost:8080/api/v1/iot/health

# Admin creates a pairing code (replace <ADMIN_JWT>)
curl -X POST http://localhost:8080/api/v1/iot/admin/pairing-codes \
  -H "Authorization: Bearer <ADMIN_JWT>" \
  -H "Content-Type: application/json" \
  -d '{"hardwareId":"esp32-health-node-001"}'

# User claims the device and receives the device token once
curl -X POST http://localhost:8080/api/v1/iot/devices/claim \
  -H "Authorization: Bearer <USER_JWT>" \
  -H "Content-Type: application/json" \
  -d '{"hardwareId":"esp32-health-node-001","code":"<CODE>","name":"My Node"}'

# Device ingests a reading (replace <DEVICE_TOKEN>)
curl -X POST http://localhost:8080/api/v1/iot/ingest \
  -H "Authorization: Bearer <DEVICE_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"deviceId":"esp32-health-node-001","readingId":"test-1","timestamp":"2026-12-14T09:15:00Z","heartRateBpm":74,"spo2Percent":97.2,"skinTemperatureC":33.4,"quality":{"fingerPresent":true,"hrValid":true,"spo2Valid":true,"tempValid":true}}'
```
