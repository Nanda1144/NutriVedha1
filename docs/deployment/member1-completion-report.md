# Member 1 handoff: gateway, identity and user

## Status
| Area | State |
|---|---|
| Auth A1–A4, A6–A9, A14 | Implemented. Codes are delivered only if a delivery webhook is configured. |
| Admin auth A5, A10–A13 | Implemented, with refresh tokens (idle limit from policy, 12 hours at most). |
| User U2–U5, U7, U8, U10–U12 | Implemented |
| U1 dashboard | Partial: no diet plan, nutrition targets or fitness logs |
| U6 export | Partial: no medical or AI history, no expiring link |
| U9 search | Partial: reads tables directly, no relevance ranking |
| Gateway | Routing, JWT, role checks, limits, session checks. See limitations. |

## Code
- `backend/gateway/src/index.ts`
- `backend/services/auth/src/`: `identity.ts` (users, providers, internal), `admin.ts`
- `backend/services/user/src/`: `account.ts` (own account), `admin.ts`, `lifecycle.ts`
- `database/migrations/`: `001`, `011`, `012`, `013`, `014`

## Gateway routes (`/api/v1/...`)
| Prefix | Service |
|---|---|
| `auth`, `admin/auth`, `admin/administrators`, `admin/roles` | auth |
| `users`, `admin/users` | user |
| `ai` | ai |
| `medical` | medical |
| `doctor`, `telemedicine`, `admin/doctors`, `admin/appointments` | telemedicine |
| `nutritionist`, `admin/nutritionists` | nutritionist |
| `fitness`, `fitness-partner`, `admin/fitness-partners` | fitness |
| `marketplace`, `admin/marketplace`, `admin/categories`, `admin/sellers` | marketplace |
| `orders`, `admin/orders`, `admin/delivery-partners` | orders |
| `notifications`, `content`, `admin/notifications`, `admin/content` | notification |
| `analytics`, `admin/analytics`, `admin/dashboard`, `admin/audit-logs`, `admin/monitoring`, `admin/settings`, `settings/public-theme` | analytics |

A route listed here does not mean the target service implements it. `/internal` paths are blocked.

## Auth endpoints (`/api/v1/auth`)
| Method and path | Body |
|---|---|
| POST `/register` | fullName, email, phone, password, confirmPassword, agreeToTerms |
| POST `/login`, `/doctor/login`, `/nutritionist/login`, `/fitness-partner/login` | identifier, password, rememberMe |
| POST `/otp/request` | identifier |
| POST `/otp/verify` | identifier, otp, rememberMe |
| GET `/me` | none |
| POST `/refresh` | refreshToken |
| POST `/logout` | optional refreshToken, allDevices |
| POST `/forgot-password` | identifier or email |
| POST `/reset-password` | token, password |

Sign-in responses: `{ success, data: { user, token, refreshToken }, meta }`.

Admin (`/api/v1/admin`): `auth/login`, `auth/refresh`, `auth/accept-invite`, `auth/me`, `auth/logout`, `auth/sessions`,
`auth/change-password`, `administrators`, `roles`. These return the object without the envelope.

## User endpoints (`/api/v1/users`)
| Method and path | Notes |
|---|---|
| GET `/dashboard` | summary |
| GET, PUT `/profile` | partial update; changing email or phone needs `currentPassword` |
| GET, POST `/addresses`; PUT, DELETE `/addresses/:id`; PATCH `/addresses/:id/default` | owner only |
| GET, PUT `/preferences`, `/settings` | partial update |
| GET, POST `/saved`; DELETE `/saved/:itemType/:itemId` | RECIPE, DIET_PLAN, REPORT, PRODUCT |
| POST `/export-data` | JSON attachment |
| DELETE `/account` | optional reason; opens a review |
| GET `/search?q=&filterType=` | all, products, doctors, recipes |

Admin (`/api/v1/admin/users`): list, detail, `:id/status`, delete, `:id/deletion-review`.

## Tokens
- Access token: 15 minutes. Claims: `sub`, `role`, `email`, `sid`; providers also `portal`.
- Refresh token: 7 days, or 30 with rememberMe. Stored hashed, rotated on use; reuse ends all sessions.
- Admin token: lifetime from `security_policies`, with a server-side session.

## For other services
- Verify callers with `requireAuth` and `requireRole` from `@nutrivedha/shared`.
- Service-to-service calls send `x-internal-service-token`.
- Create provider logins with POST `/internal/auth/accounts`
  (fullName, email, password, role: DOCTOR, NUTRITIONIST or FITNESS_PARTNER), on the auth service directly.
- Responses: `sendOk`, `sendCreated`, `sendList`, `sendNoContent`, `sendRaw`.
- Errors: 400 `VALIDATION_FAILED` / `INVALID_REFERENCE`, 401 `UNAUTHORIZED` / `SESSION_ENDED`,
  403 `FORBIDDEN`, 404 `NOT_FOUND`, 409 `CONFLICT`, 422 `UNPROCESSABLE_ENTITY`.

## Environment
| Variable | Used for |
|---|---|
| `DATABASE_URL` | services and migrations |
| `JWT_SECRET` | same value for gateway and services |
| `INTERNAL_SERVICE_TOKEN` | same value everywhere; without it the gateway skips session checks |
| `AUTH_SERVICE_URL`, `USER_SERVICE_URL`, other `*_SERVICE_URL` | gateway targets |
| `GATEWAY_PORT`, `GATEWAY_RATE_LIMIT_{GLOBAL,AUTH,AI_SCAN,BROADCAST}` | gateway |
| `AUTH_DELIVERY_WEBHOOK_URL`, `AUTH_DELIVERY_WEBHOOK_TOKEN` | receives `{channel, to, template, code, link, expiresInMinutes}`; https in production |
| `PASSWORD_RESET_URL` | reset page; the token is added as `?token=` |
| `AUTH_EXPOSE_DEV_CODES` | `true` returns OTP and reset codes, never in production |

## Run, seed and test (from `backend/`)
```bash
npm install && npm run build
npm run db:migrate                      # back up the database first
DEMO_PASSWORD='choose-one' npm run db:seed:demo   # local only
npm run --prefix services/auth dev      # likewise services/user and gateway
npm test --prefix services/auth         # likewise services/user
node --test --test-concurrency=1 "tests/*.test.mjs"
```
Tests write data: use a disposable database.

In Postman, POST to `/api/v1/auth/login` with identifier and password, then send `data.token` as a Bearer token.

## Deployment
Back up, migrate, set the variables above, deploy auth and user, then the gateway.

## Test report (auth, user and backend suite)
Run with this branch combined with `develop` and `feat/member4-admin-ops` (`954d848`): auth 10/10,
user 6/6, analytics 15/15, notification 11/11, backend suite 53/56. The three failures (AI image screening,
Member 2 service start-up, D19–D22) also occur on `develop`; D19–D22 is intermittent.
No browser-based frontend integration test was run.

## Known limitations
- The finalized user frontend does not store the refresh token, so sessions end after 15 minutes.
- New email addresses and phone numbers are not verified.
- No fitness partner approval check.
- Gateway rate limits are in memory, per instance. The session check allows requests if auth is unreachable.
- Gateway health response differs from the guide.
