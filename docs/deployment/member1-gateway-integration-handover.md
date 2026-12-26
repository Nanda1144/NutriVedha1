# Member 1 Gateway Integration Handover — Member 2 Services

**Date:** 26 December 2026  
**Scope:** Gateway integration for Member 2 services, plus the explicitly requested direct nutritionist notification route and logging/config hardening in `backend/gateway/src/index.ts` and `backend/tests/gateway-security.test.mjs`.  
**Status:** Direct route implemented and regression-tested in the current working tree; pending code review, commit/merge by the integrating owner, and deployment smoke verification.

## 1. Direct nutritionist notification route (implemented)

The specific route is now registered in `backend/gateway/src/index.ts` before the generic `/api/v1/nutritionist` entry:

```ts
{
  prefix: '/api/v1/nutritionist/notifications',
  target: serviceTarget('NOTIFICATION_SERVICE_URL', 'http://localhost:3010'),
  rewriteTo: '/nutritionist/notifications',
},
```

`backend/tests/gateway-security.test.mjs` now asserts that `/api/v1/nutritionist/notifications` reaches Notification Service directly, bypasses Nutritionist Service, and preserves query parameters during path rewriting. The path rewriter now splits query strings before rewriting and appends them unchanged, which also corrects the trailing-slash behavior for exact prefix paths with queries.

## 2. Service routing matrix

| # | Public Gateway prefix | Target service / env var | Path rewrite | Current state | Member 2 notes |
|---|---|---|---|---|---|
| 1 | `/api/v1/auth` | Auth `3001` / `AUTH_SERVICE_URL` | None | Present | Public allowlist only for login/register/refresh/logout/password/OTP/provider-login paths. |
| 2 | `/api/v1/users` | User `3002` / `USER_SERVICE_URL` | None | Present | User portal. |
| 3 | `/api/v1/ai` | AI `3003` / `AI_SERVICE_URL` | None | Present | AI scan, image screening, assistant, history, diet, recipes, foods, chat. |
| 4 | `/api/v1/medical` | Medical `3005` / `MEDICAL_SERVICE_URL` | None | Present | Report CRUD/consent/download and internal provider-read routes. |
| 5 | `/api/v1/doctor/notifications` | Notification `3010` / `NOTIFICATION_SERVICE_URL` | `/doctor/notifications` | Present before generic doctor route | Shared `notifications` table; recipient type `DOCTOR`. |
| 6 | `/api/v1/fitness-partner/notifications` | Notification `3010` / `NOTIFICATION_SERVICE_URL` | `/fitness-partner/notifications` | Present before generic fitness route | Member 3 provider notifications. |
| 7 | `/api/v1/doctor` | Telemedicine & Doctor `3006` / `TELEMEDICINE_SERVICE_URL` | `/doctor` | Present | Doctor login/profile/verification/availability/leaves/appointments/patients/reports/consultations/prescriptions/settings/dashboard. |
| 8 | `/api/v1/telemedicine` | Telemedicine & Doctor `3006` / `TELEMEDICINE_SERVICE_URL` | None | Present | Public doctor directory and user appointment booking routes. |
| 9 | `/api/v1/nutritionist/notifications` | Notification `3010` / `NOTIFICATION_SERVICE_URL` | `/nutritionist/notifications` | **Present (implemented, before generic route)** | Recipient type `NUTRITIONIST`. |
| 10 | `/api/v1/nutritionist` | Nutritionist `3012` / `NUTRITIONIST_SERVICE_URL` | `/nutritionist` | Present | Profile/verification/patients/diet plans/AI plans/foods/recipes/logs/progress/consultations/settings. |
| 11 | `/api/v1/admin/auth` | Auth `3001` / `AUTH_SERVICE_URL` | `/admin/auth` | Present | Admin raw JSON; login is public. |
| 12 | `/api/v1/admin/administrators`, `/api/v1/admin/roles` | Auth `3001` / `AUTH_SERVICE_URL` | `/admin/administrators`, `/admin/roles` | Present, before generic admin | Admin raw JSON; admin role required. |
| 13 | `/api/v1/admin/users` | User `3002` / `USER_SERVICE_URL` | `/admin/users` | Present | Admin raw JSON. |
| 14 | `/api/v1/admin/doctors`, `/api/v1/admin/appointments` | Telemedicine & Doctor `3006` / `TELEMEDICINE_SERVICE_URL` | `/admin/doctors`, `/admin/appointments` | Present | Admin governance/oversight raw JSON. |
| 15 | `/api/v1/admin/nutritionists` | Nutritionist `3012` / `NUTRITIONIST_SERVICE_URL` | `/admin/nutritionists` | Present | Admin nutritionist governance raw JSON. |
| 16 | `/api/v1/notifications` | Notification `3010` / `NOTIFICATION_SERVICE_URL` | None | Present | User inbox and preferences; Notification Service mounts user router at `/`. |
| 17 | `/api/v1/analytics` | Analytics `3011` / `ANALYTICS_SERVICE_URL` | None | Present | Audit/analytics public-facing authenticated routes as defined by Member 4. |
| 18 | `/api/v1/settings/public-theme` | Analytics `3011` / `ANALYTICS_SERVICE_URL` | `/settings/public-theme` | Present | Public GET/HEAD allowlist; no envelope from Gateway. |
| 19 | `/health` | Gateway itself | None | Present | Public health response with no DB probe. |
| 20 | `/internal`, `/internal/*`, `/api/v1/internal*` | None | None | Blocked with 404 | Internal routes must never be exposed publicly. |

Other existing Gateway prefixes (fitness, marketplace, orders, content, admin marketplace/orders/settings, etc.) remain Member 3/4 ownership and were not changed.

## 3. Required provider notification endpoints

After the direct routes are in place, the Notification Service exposes these routes with its provider routers (`backend/services/notification/src/app.ts`):

| Method | Public path | Success shape |
|---|---|---|
| `GET` | `/api/v1/{doctor|nutritionist|fitness-partner}/notifications?page=&limit=` | `{ success: true, data: Notification[], meta: { total, unreadCount, page, limit, totalPages } }` |
| `PATCH` | `/api/v1/{doctor|nutritionist|fitness-partner}/notifications/read-all` | `{ success: true, data: { updated: true } }` |
| `PATCH` | `/api/v1/{doctor|nutritionist|fitness-partner}/notifications/:id/read` | `{ success: true, data: Notification }` |
| `GET` | `/api/v1/{doctor|nutritionist|fitness-partner}/notifications/preferences` | `{ success: true, data: { preferences: object } }` |
| `PUT` | `/api/v1/{doctor|nutritionist|fitness-partner}/notifications/preferences` | `{ success: true, data: { preferences: object } }` |

Provider notification routes require a valid provider JWT and the matching role (`DOCTOR`, `NUTRITIONIST`, or `FITNESS_PARTNER`/`TRAINER`/`FITNESS`). Notification rows are scoped by recipient type and the profile/user IDs resolved from the authenticated identity.

## 4. Gateway contract to preserve

### Authentication and identity

- Bearer JWT is verified in the Gateway with `JWT_SECRET` using `HS256`, `HS384`, or `HS512`.
- Verified claims are accepted from `sub` or `id`, with `role`, optional `portal`, optional `permissions`, and optional `email`.
- Client-supplied identity headers are removed before verification and again before proxying. The Gateway injects only verified values:
  - `x-user-id`
  - `x-user-role`
  - `x-portal` (when present)
  - `x-permissions` (comma-joined when present)
  - `x-user-email` (when present)
  - `x-request-id` (generated or propagated)
- Services default to `TRUST_GATEWAY_HEADERS=false` and verify the Bearer JWT themselves. If `TRUST_GATEWAY_HEADERS=true` is enabled in a deployment, services must be reachable only through the Gateway and ingress must not allow direct client access.
- Gateway role gates:
  - `/api/v1/admin/*` and `/api/v1/admin` require `ADMIN`, `SUPER_ADMIN`, or `SUPERADMIN` except the public admin login route.
  - `/api/v1/doctor/*` requires `DOCTOR`.
  - `/api/v1/nutritionist/*` requires `NUTRITIONIST`.
  - `/api/v1/fitness-partner/*` requires `FITNESS_PARTNER`, `TRAINER`, or `FITNESS`.
- Public allowlist currently includes `/health`, `/api/v1/auth/*` public auth endpoints, public doctor directory (`GET /api/v1/telemedicine/doctors*`), public marketplace products, public content, and public theme.
- Internal routes are blocked by the Gateway and must remain inaccessible. Service-to-service calls use `x-internal-service-token` and the shared `INTERNAL_SERVICE_TOKEN`; `requireInternal` fails closed when the token is missing or wrong.

### Response envelopes

- Gateway must remain a transparent proxy; it does not wrap or unwrap downstream JSON.
- User and provider endpoints return `{ success, data, meta? }` from the owning service.
- `/api/v1/admin/*` responses remain raw and must not be wrapped by Gateway.
- Service errors use `{ success: false, error: { code, message, requestId? }, message, code }` (the Gateway adds its own structured 401/403/404/429/502/503 errors).

### Internal and cross-service contracts

- Notification creation: services call `POST http://<NOTIFICATION_SERVICE_URL>/internal/notifications` with `x-internal-service-token`; body includes recipient type/id, type, title, message, optional link/category/priority/metadata.
- Audit emission: services call `POST http://<ANALYTICS_SERVICE_URL>/internal/analytics/audit-logs` with the same internal token.
- Activity events: services call `POST http://<ANALYTICS_SERVICE_URL>/internal/analytics/activity-events`.
- AI internal regeneration routes are reachable only service-to-service under `/internal/ai/nutritionist-plan/regenerate` and `/internal/ai/diet-plan/regenerate`; they are not public Gateway routes.

### Rate limits, maintenance, health, and logging

- Gateway defaults: global `100` requests per 15 minutes; auth paths `10` per 15 minutes; AI scan `20` per hour per identity; broadcast `5` per 10 minutes. Override with `GATEWAY_RATE_LIMIT_GLOBAL`, `GATEWAY_RATE_LIMIT_AUTH`, `GATEWAY_RATE_LIMIT_AI_SCAN`, and `GATEWAY_RATE_LIMIT_BROADCAST`.
- Gateway maintenance mode reads `/internal/settings/maintenance` from the Analytics Service and fails open when unavailable. `/health`, `/internal/*`, `/api/v1/admin*`, `/api/v1/auth*`, and `/api/v1/settings/public-theme` bypass maintenance; allowed roles also bypass.
- `GET /health` returns `{ service: 'gateway', status: 'UP', port, version, timestamp, uptimeSeconds }` without a database check.
- Gateway access logs include request ID, method, status, duration, user ID, role, and the path only; query strings are stripped before logging, including not-found/proxy/internal error messages.
- Structured logging uses the shared sanitizer for sensitive keys and credential/PHI-like values. It must still not intentionally receive request bodies, Authorization headers, tokens, passwords, or PHI.

## 5. Environment variables used by Gateway

Required or operationally significant:

- `JWT_SECRET` — required; at least 8 characters in the Gateway, and at least 8 characters in shared service validation. Use a high-entropy production secret.
- `INTERNAL_SERVICE_TOKEN` — shared service-to-service secret; services require it, and Gateway uses it for maintenance checks.
- `AUTH_SERVICE_URL`, `USER_SERVICE_URL`, `AI_SERVICE_URL`, `MEDICAL_SERVICE_URL`, `TELEMEDICINE_SERVICE_URL`, `NUTRITIONIST_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`, `ANALYTICS_SERVICE_URL`, and other Member 3/4 service URLs.
- `CORS_ALLOWED_ORIGINS` — comma-separated explicit frontend origins; required in production and wildcard `*` is rejected at startup.
- `INTERNAL_SERVICE_TOKEN` — required in production (minimum 8 characters) when `GATEWAY_MAINTENANCE_CHECK` is enabled; also a shared service-to-service secret.
- `GATEWAY_PORT` or `PORT` — default `8080`.
- `GATEWAY_MAINTENANCE_CHECK` — default enabled.
- `GATEWAY_RATE_LIMIT_GLOBAL`, `GATEWAY_RATE_LIMIT_AUTH`, `GATEWAY_RATE_LIMIT_AI_SCAN`, `GATEWAY_RATE_LIMIT_BROADCAST`.
- `NODE_ENV=production` enables `trust proxy` for the Gateway behind a trusted proxy.

These Gateway variables are now listed in root `.env.example` alongside the service URLs and auth/security variables.

Member 2 canonical variables coordinated in the same `.env.example`: `AI_PROVIDER`, `AI_PROVIDER_API_KEY`, `AI_PROVIDER_MODEL`, `AI_PROVIDER_TIMEOUT_MS`, `MEDICAL_ENCRYPTION_KEY`, `MEDICAL_ENCRYPTION_KEY_VERSION`, `MEDICAL_STORAGE_PROVIDER`, `INTERNAL_SERVICE_TOKEN`, `DATABASE_URL`, `AI_SERVICE_PORT=3003`, `MEDICAL_SERVICE_PORT=3005`, `TELEMEDICINE_SERVICE_PORT=3006`, `NUTRITIONIST_SERVICE_PORT=3012`, `NOTIFICATION_SERVICE_URL`, and `ANALYTICS_SERVICE_URL`. Legacy `FREELLM_*` keys are fallback-only aliases when canonical `AI_PROVIDER_*` values are unset; do not duplicate both in a deployment. Payment credentials are out of Member 2 scope.

## 6. Verification completed and remaining deployment checks

Regression coverage in `backend/tests/gateway-security.test.mjs` now verifies:

1. `/api/v1/nutritionist/notifications` reaches Notification Service `3010` directly and bypasses Nutritionist Service `3012`.
2. Query parameters are preserved on the upstream request and excluded from access logs.
3. `/api/v1/doctor/notifications` reaches Notification Service and doctor profile routes reach `3006`.
4. Unauthenticated requests return `401`; role-gated provider/Admin routes reject wrong roles.
5. Spoofed `x-user-*` headers from clients are stripped and verified identity is injected.
6. `/internal` and `/api/v1/internal/*` return `404`.

Still confirm in the target environment after merge:

- Real Notification Service provider JWT smoke tests through the deployed Gateway.
- Production startup validation with actual `CORS_ALLOWED_ORIGINS` and `INTERNAL_SERVICE_TOKEN`.
- Deployed reverse-proxy/trust-proxy configuration (`trust proxy = 1` assumes exactly one trusted proxy hop).
- Admin raw-response pass-through and provider preferences routes against live services.
- `npm run --prefix backend build` and `npm test --prefix backend` remain green in the integrating branch.
