# NutriVedha - 4-Member Backend & Database Task Allocation (User, Doctor, Nutritionist, Yoga & Fitness, Admin Dashboards)

> **Project**: NutriVedha HealthTech Platform
> **Frontend status**: All portals are finalized. No UI, component, style, route, or frontend behavior changes are allowed in this phase.
> **This phase**: Backend services, REST API contracts, PostgreSQL schema/migrations, seed data, security, observability, tests, and production readiness only.
> **Architecture**: Microservices monorepo (`backend/gateway`, `backend/services/*`, `backend/shared`) + PostgreSQL 16 (`database/`)
> **Development model**: Contract-first, 4-member parallel development with zero shared-folder conflicts, followed by integration and production hardening.
> **Explicit exclusion**: No hardware, IoT devices, sensors, Bluetooth, MQTT, device telemetry, or embedded firmware work is part of this phase. NutriVedha is a pure software application for this delivery.

---

## Table of Contents

1. [Scope, Frontend Contract Rules & Production Standards](#1-scope-frontend-contract-rules--production-standards)
2. [Service & Port Ownership Map](#2-service--port-ownership-map)
3. [Dashboard-to-Member Ownership Matrix](#3-dashboard-to-member-ownership-matrix)
4. [Database Migration, Ownership & Seed Strategy](#4-database-migration-ownership--seed-strategy)
5. [Member 1 - Identity, Access Gateway, User Dashboard Core & Admin Governance](#5-member-1---identity-access-gateway-user-dashboard-core--admin-governance)
6. [Member 2 - Doctor, Nutritionist, Clinical AI, Medical Vault & Telemedicine](#6-member-2---doctor-nutritionist-clinical-ai-medical-vault--telemedicine)
7. [Member 3 - Yoga & Fitness (Trainer), Marketplace & Orders](#7-member-3---yoga--fitness-trainer-marketplace--orders)
8. [Member 4 - Notifications, Content, Analytics, Audit, Monitoring & Platform Settings](#8-member-4---notifications-content-analytics-audit-monitoring--platform-settings)
9. [Cross-Member Contracts (must be agreed in Phase 0)](#9-cross-member-contracts-must-be-agreed-in-phase-0)
10. [Integration & Merge Protocol](#10-integration--merge-protocol)
11. [Production Readiness & End-to-End Verification Checklist](#11-production-readiness--end-to-end-verification-checklist)

---

## 1. Scope, Frontend Contract Rules & Production Standards

### 1.1 Scope of this backend phase

Deliver a production-grade backend and database for these 5 finalized dashboards/portals:

1. **User Dashboard / Portal** (`frontend/user`, port `5173`)
2. **Doctor Dashboard / Portal** (`frontend/doctor`, port `5176`)
3. **Nutritionist Dashboard / Portal** (`frontend/nutritionist`)
4. **Yoga & Fitness Dashboard / Portal** (`frontend/trainer`, port `5177`)
5. **Admin Dashboard / Console** (`frontend/admin`, port `5174`)

Frontend files are the source of truth for:
- Form fields and validation rules already shown in UI
- TypeScript model shapes and enum strings
- Service contracts and endpoint maps already present in:
  - `frontend/user/src/services/*.ts`
  - `frontend/admin/src/services/*.ts`
  - `frontend/doctor/src/features/doctor/services/doctorService.ts`
  - `frontend/nutritionist/src/services/nutritionistService.ts`
  - `frontend/trainer/src/services/fitnessService.ts`

No frontend edits will be made. Backend responses must match each portal's existing deserialization style.

### 1.2 Frontend response-shape contracts (critical, do not mix these)

The finalized frontends consume responses differently. The backend must honor both contracts:

| Portal | Frontend consumption | Required HTTP body shape |
|---|---|---|
| User (`/api/v1/auth`, `/users`, `/ai`, `/medical`, `/telemedicine`, `/marketplace`, `/orders`, `/fitness`, `/notifications`) | User services read `res.data.data` | `{ "success": true, "data": <payload>, "meta": { "requestId": "...", "timestamp": "..." } }` |
| Doctor (`/api/v1/doctor/*`) | Service contract only; use same envelope for future client | `{ "success": true, "data": <payload> }` |
| Nutritionist (`/api/v1/nutritionist/*`) | Endpoint map exists; use same envelope for future client | `{ "success": true, "data": <payload> }` |
| Fitness Partner (`/api/v1/fitness-partner/*`) | Endpoint map exists; use same envelope for future client | `{ "success": true, "data": <payload> }` |
| Admin (`/api/v1/admin/*`) | Admin services return `res.data` directly (no `.data.data`) | Raw JSON payload: `AdminAuthResponse` for login (`{ token, admin }`), `PaginatedResult<T>` for lists (`{ data, total, page, pageSize, totalPages }`), raw entity objects for CRUD |
| Admin errors | HTTP status + JSON error body | `{ "message": "...", "code": "..." }` with correct 4xx/5xx status |

> **Important**: The Gateway must not wrap or unwrap Admin `/api/v1/admin/*` responses. User-facing and provider-portal endpoints must return the `{ success, data, meta? }` envelope.

### 1.3 Global production rules

- **Language/runtime**: Node.js + TypeScript strict mode, Express, `pg` Pool, `zod` validation.
- **API base**: `http://localhost:8080/api/v1` in development.
- **Auth**: `Authorization: Bearer <accessToken>`; short-lived access token + rotating refresh token.
- **Correlation**: Gateway injects `x-request-id`; all services log it.
- **Identity forwarding**: Gateway injects `x-user-id`, `x-user-role`, `x-portal`, `x-permissions` after verifying JWT. Services never trust these headers from the public internet; internal calls require `x-internal-service-token`.
- **Validation**: Every request body, query, and path param validated with Zod. Reject unknown fields on mutation payloads.
- **SQL**: Parameterized queries only; no string concatenation of user input. Transactions for multi-table writes.
- **Pagination**: Admin list endpoints return `{ data, total, page, pageSize, totalPages }` (matching admin frontend types). User/provider list endpoints use `limit`/`offset` with metadata inside `meta`.
- **Errors**: Consistent error codes and HTTP status. Never leak stack traces, SQL, or secrets.
- **Security**: `helmet`, strict CORS allowlist, rate limiting, bcrypt password hashing, JWT key rotation plan, AES-256-GCM envelope encryption for medical vault, input sanitization, file upload validation.
- **Audit**: All admin mutations and sensitive provider/user actions emit audit events to the Analytics service via internal API. Audit table is append-only.
- **Observability**: Structured JSON logs, request IDs, `/health` on every service, latency/error metrics, monitoring pings.
- **Tests**: Unit + integration/contract tests per service; critical flows covered by end-to-end API tests.
- **No IoT/hardware code, tables, endpoints, device simulators, MQTT brokers, or firmware modules**.

---

## 2. Service & Port Ownership Map

| Service | Port | Owner | Gateway Prefixes | Dashboards Served |
|---|---|---|---|---|
| API Gateway | `8080` | **Member 1** | `/api/v1/*`, `/health` | All |
| Auth Service | `3001` | **Member 1** | `/api/v1/auth`, `/api/v1/admin/auth`, `/api/v1/admin/administrators`, `/api/v1/admin/roles` | User, Doctor, Nutritionist, Fitness Partner, Admin |
| User Service | `3002` | **Member 1** | `/api/v1/users`, `/api/v1/admin/users` | User, Admin |
| AI Service | `3003` | **Member 2** | `/api/v1/ai` | User |
| Medical Service | `3005` | **Member 2** | `/api/v1/medical` | User, Doctor, Nutritionist |
| Telemedicine & Doctor Service | `3006` | **Member 2** | `/api/v1/telemedicine`, `/api/v1/doctor`, `/api/v1/doctor/notifications`, `/api/v1/admin/doctors`, `/api/v1/admin/appointments` | User, Doctor, Admin |
| Nutritionist Service (new) | `3012` | **Member 2** | `/api/v1/nutritionist`, `/api/v1/nutritionist/notifications`, `/api/v1/admin/nutritionists` | Nutritionist, User, Admin |
| Fitness & Yoga Service | `3009` | **Member 3** | `/api/v1/fitness`, `/api/v1/fitness-partner`, `/api/v1/fitness-partner/notifications`, `/api/v1/admin/fitness-partners` | User, Yoga & Fitness, Admin |
| Marketplace Service | `3007` | **Member 3** | `/api/v1/marketplace`, `/api/v1/admin/marketplace`, `/api/v1/admin/categories`, `/api/v1/admin/sellers` | User, Admin |
| Orders Service | `3008` | **Member 3** | `/api/v1/orders`, `/api/v1/admin/orders`, `/api/v1/admin/delivery-partners` | User, Admin |
| Notification & Content Service | `3010` | **Member 4** | `/api/v1/notifications`, `/api/v1/notifications/internal`, `/api/v1/admin/notifications`, `/api/v1/admin/content` | User, All Providers, Admin |
| Analytics, Audit, Monitoring & Settings Service | `3011` | **Member 4** | `/api/v1/analytics`, `/api/v1/admin/dashboard`, `/api/v1/admin/analytics`, `/api/v1/admin/audit-logs`, `/api/v1/admin/monitoring`, `/api/v1/admin/settings`, `/api/v1/settings/public-theme` | Admin, public theme |

> Route ordering in Gateway: place more specific prefixes (e.g. `/api/v1/doctor/notifications`, `/api/v1/admin/auth`, `/api/v1/admin/dashboard`, `/api/v1/admin/marketplace`) before generic prefixes. Provider notification routes are proxied to Notification Service (`3010`) so all notifications use one table/service.

---

## 3. Dashboard-to-Member Ownership Matrix

| Dashboard | Member 1 | Member 2 | Member 3 | Member 4 |
|---|---|---|---|---|
| **User Dashboard** | Gateway, auth, profile, health profile, addresses, preferences, settings, saved items, dashboard aggregation, global search, data export, account deletion | AI symptom scan, image screening, AI assistant, sign-language result history, diet planner, recipes, food intelligence, medical vault + report consent, doctor discovery/booking/appointments, nutrition tracker APIs | Yoga/fitness library + logs/streak, marketplace categories/products, wishlist, cart, checkout, orders, tracking | Notifications inbox, unread count, mark read, public theme/content |
| **Doctor Dashboard** | Doctor login/account/role/refresh/session foundation | Doctor profile, verification, availability, leaves, appointment requests/accept/reject/reschedule/cancel/complete, patients/notes, report consent access, consultations, prescriptions, consultation history, doctor notifications, doctor settings, admin doctor governance | - | Shared notifications infrastructure, audit ingestion |
| **Nutritionist Dashboard** | Nutritionist login/account/role/refresh/session foundation | Nutritionist profile, verification, patients, dietary profiles, diet plans, AI plan review/regenerate/convert, food database, recipes, nutrition logs, progress, consultations, notifications, settings, admin nutritionist governance | - | Shared notifications infrastructure, audit ingestion |
| **Yoga & Fitness Dashboard** | Fitness partner login/account/role/refresh/session foundation | - | Partner profile, verification, gym profile, trainers, members, workout plans, exercise library, yoga schedules, training calendar/sessions, attendance, progress, training history, membership plans/memberships, notifications, settings, admin fitness partner governance | Shared notifications infrastructure, audit ingestion |
| **Admin Dashboard** | Admin login/session, administrators, roles/permissions, admin profile, user governance, user deletion review, audit emission | Admin doctors, admin nutritionists, admin appointments oversight | Admin fitness partners, admin sellers, admin delivery partners, admin products/categories, admin orders/refunds/tracking | Admin dashboard metrics/trends, analytics summary/export, audit log viewer, system monitoring, database metrics, ping, system settings, maintenance mode, feature flags, fluid themes, content management, broadcasts, notification campaigns |

**Admin dashboard is intentionally split by domain ownership.** Member 4 owns the Admin console aggregation/observability layer; Members 1-3 own the domain mutation APIs used by Admin pages.

---

## 4. Database Migration, Ownership & Seed Strategy

### 4.1 Migration files by member

| Migration | Owner | Contents |
|---|---|---|
| `database/migrations/001_identity_and_user.sql` | Member 1 | roles, permissions, role_permissions, users, admin_accounts, admin_sessions, refresh_tokens, password_reset_tokens, otp_codes, user_profiles, user_addresses, user_preferences, user_settings, user_saved_items, user_status_history, user_deletion_requests |
| `database/migrations/002_clinical_and_nutrition.sql` | Member 2 | doctor_profiles, doctor_documents, doctor_availability, doctor_leaves, doctor_settings, doctor_status_history, doctor_patients, patient_notes, appointments, consultations, prescriptions, prescription_medicines, medical_reports, report_access_grants, report_access_logs, ai_requests, diet_plans, saved_recipes, nutritionist_profiles, nutritionist_documents, nutritionist_patients, dietary_profiles, nutritionist_diet_plans, nutritionist_diet_plan_meals, ai_generated_plan_reviews, foods, recipes, nutrition_logs, progress_records, nutritionist_consultations, nutritionist_status_history |
| `database/migrations/003_fitness_and_commerce.sql` | Member 3 | fitness_logs, yoga_asanas, workouts, fitness_partner_profiles, fitness_partner_documents, gyms, gym_documents, fitness_partner_status_history, fitness_trainers, fitness_members, exercises, workout_plans, workout_plan_days, workout_plan_exercises, yoga_classes, fitness_sessions, membership_plans, member_memberships, attendance_records, fitness_progress_records, training_history, product_categories, products, wishlists, carts, sellers, seller_documents, orders, order_items, payments, tracking_events, delivery_partners, delivery_partner_documents |
| `database/migrations/004_platform_ops.sql` | Member 4 | notifications, broadcast_campaigns, broadcast_recipients, content_banners, content_faqs, content_announcements, audit_logs, activity_events, system_settings, fluid_theme_configs, service_health_checks, admin read views / materialized views |

### 4.2 Database production rules

- All DDL idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`), forward-only migrations with documented rollback.
- UUID primary keys via `gen_random_uuid()`; `TIMESTAMPTZ` timestamps; `updated_at` triggers on mutable tables.
- Foreign keys with explicit `ON DELETE` behavior; `CHECK` constraints for statuses/enums where practical.
- Partial unique indexes for invariants (e.g., one default address per user, one cart per user, one review per AI plan, unique wishlist item, unique attendance per member/session/day).
- Composite indexes for list/filter paths (user + created_at, doctor + date, patient + date, status + created_at, recipient_type + recipient_id + is_read).
- No cross-member writes to another member's tables. Cross-domain data is fetched through internal APIs or read-only SQL views owned by Member 4.
- Seed scripts split by domain in `database/seed/` and must be safe to re-run with upserts.
- Use `pgcrypto` for UUIDs; medical payload encryption uses Node.js `crypto` with key versioning.

### 4.3 Seed data checklist

- Roles/permissions: `USER`, `DOCTOR`, `NUTRITIONIST`, `FITNESS_PARTNER`, `ADMIN` roles; admin sub-roles: `SUPER_ADMIN`, `SYSTEM_OPERATOR`, `CONTENT_MANAGER`, `COMPLIANCE_OFFICER`, `SUPPORT_SPECIALIST`; future read-only roles `TRAINER`, `FARMER`, `DELIVERY`.
- Admin accounts matching demo login rules (password hash for `Admin@Nutri2026` stored as bcrypt hash, never plaintext).
- Demo user account, profile, preferences, addresses.
- Demo approved doctor, nutritionist, fitness partner, gym, trainers, members, plans, sessions, attendance, progress.
- Product categories/products, orders/tracking events, notifications, content banners/FAQs/announcements, system settings, fluid theme defaults.
- Seed scripts do not contain real PII or production secrets.

---

## 5. Member 1 - Identity, Access Gateway, User Dashboard Core & Admin Governance

**Role title**: Platform Identity, Gateway & User/Admin Governance Engineer
**Git branch**: `feat/member1-identity-gateway-user`
**Owned paths**:
- `backend/gateway/`
- `backend/services/auth/`
- `backend/services/user/`
- `backend/shared/` (shared DB pool, response helpers, error types, validation helpers, logger, internal HTTP client, auth middleware)
- `database/migrations/001_identity_and_user.sql`

**Ports**: `8080`, `3001`, `3002`

**Owned tables**: `roles`, `permissions`, `role_permissions`, `users`, `admin_accounts`, `admin_sessions`, `refresh_tokens`, `password_reset_tokens`, `otp_codes`, `user_profiles`, `user_addresses`, `user_preferences`, `user_settings`, `user_saved_items`, `user_status_history`, `user_deletion_requests`

---

### 5.1 Module 1A - API Gateway (`backend/gateway`, port `8080`)

**Purpose**: Single ingress for all portals. Terminates CORS/TLS proxy concerns, validates JWT, injects identity, enforces role gates, applies rate limits, injects correlation IDs, serves health, enforces maintenance mode.

| ID | Feature / Function | Behaviour | Inputs / Outputs | Notes |
|---|---|---|---|---|
| G1 | Reverse proxy routing | Route each prefix to its service per Section 2 table, preserving path/query/body; add proxy error envelope on upstream failure | Incoming HTTP request -> upstream service response | Use `http-proxy-middleware`; specific routes before generic routes |
| G2 | JWT authentication gate | Verify `Authorization: Bearer` on protected routes; decode claims; reject expired/invalid/revoked tokens with 401 | Token -> verified claims in request context | Public allowlist: `/api/v1/auth/*`, `/api/v1/telemedicine/doctors*`, `/api/v1/marketplace/products*`, `/api/v1/settings/public-theme`, `/health` |
| G3 | Identity forwarding | Add `x-user-id`, `x-user-role`, `x-portal`, `x-permissions`, `x-request-id` to proxied requests; strip client-supplied spoofed values | Token claims -> headers | Header names must match downstream middleware expectations |
| G4 | Role & permission route guard | Reject wrong portal/role (e.g., USER token on `/api/v1/admin/*`, non-approved provider on provider routes); support permission codes for Admin actions | Role/permission matrix | 403 with structured error |
| G5 | Rate limiting | Global 100 req/15 min; auth login/register/otp 10 req/15 min; AI scan 20 req/hour per user; broadcast 5 req/10 min | Client IP + user ID keys | Trust proxy config only in production |
| G6 | CORS & security headers | Preserve existing allowlist (`5173`-`5179`), credentials true, allowed headers/methods; `helmet`; request body limits | Env `CORS_ALLOWED_ORIGINS` | No wildcard origin in production |
| G7 | Maintenance mode gate | Read cached `system_settings.maintenanceMode`; if enabled, allow admin + health/auth/admin routes and return 503 for user/provider traffic | Setting flag + message | Cache 30-60s; internal endpoint from Member 4 |
| G8 | Correlation & access logging | Generate `x-request-id` if missing; log method, path, status, latency, user/role (no sensitive bodies/tokens) | Request metadata | Structured JSON logs |
| G9 | Internal service routes | Never expose internal endpoints publicly; internal service calls use `x-internal-service-token` validated by each service | Service token | Internal endpoints prefixed `/internal` not routed from public gateway |
| G10 | Gateway health | `GET /health` returns `{ service, status, port, timestamp, uptimeSeconds }` | None | Used by Admin monitoring |

**New/changed gateway proxy prefixes to add**:
- `/api/v1/doctor` -> `TELEMEDICINE_SERVICE_URL` (`3006`), except `/api/v1/doctor/notifications` -> Notification service (`3010`)
- `/api/v1/nutritionist` -> `NUTRITIONIST_SERVICE_URL` (`3012`), except `/api/v1/nutritionist/notifications` -> Notification service (`3010`)
- `/api/v1/fitness-partner` -> `FITNESS_SERVICE_URL` (`3009`), except `/api/v1/fitness-partner/notifications` -> Notification service (`3010`)
- `/api/v1/admin/auth`, `/api/v1/admin/administrators`, `/api/v1/admin/roles` -> Auth service (`3001`)
- `/api/v1/admin/users` -> User service (`3002`)
- `/api/v1/admin/doctors`, `/api/v1/admin/appointments` -> Telemedicine service (`3006`)
- `/api/v1/admin/nutritionists` -> Nutritionist service (`3012`)
- `/api/v1/admin/fitness-partners` -> Fitness service (`3009`)
- `/api/v1/admin/marketplace`, `/api/v1/admin/categories`, `/api/v1/admin/sellers` -> Marketplace service (`3007`)
- `/api/v1/admin/orders`, `/api/v1/admin/delivery-partners` -> Orders service (`3008`)
- `/api/v1/admin/dashboard`, `/api/v1/admin/analytics`, `/api/v1/admin/audit-logs`, `/api/v1/admin/monitoring`, `/api/v1/admin/settings` -> Analytics service (`3011`)
- `/api/v1/admin/notifications`, `/api/v1/admin/content` -> Notification & Content service (`3010`)
- `/api/v1/notifications` -> Notification service (`3010`) (user inbox, internal route not public)
- `/api/v1/settings/public-theme` -> Analytics/Settings service (`3011`)

---

### 5.2 Module 1B - Auth Service (`backend/services/auth`, port `3001`)

**Purpose**: Single identity provider for users, providers, and administrators. Owns credentials, tokens, sessions, OTP/reset flows, admin accounts, roles and permissions.

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| A1 | User registration | `POST /api/v1/auth/register` | Validate fullName/email/phone/password/confirmPassword/terms; normalize email; reject duplicate email/phone; hash password bcrypt (cost >=12); create `users` + empty profile/preferences/settings in one transaction; issue token pair; never allow role escalation from request body | `users`, `roles`, `user_profiles`, `user_preferences`, `user_settings`, `refresh_tokens` |
| A2 | User login | `POST /api/v1/auth/login` | Accept `identifier` (email or phone) + `password` or OTP; check user active, verified rules; bcrypt compare; account lockout after 5 failed attempts for 15 min; honor `rememberMe` (refresh TTL 30d vs 7d); return `{ user, token, refreshToken }` inside envelope; emit audit/activity event | `users`, `refresh_tokens`, `activity_events` (via internal API) |
| A3 | OTP login/verify | `POST /api/v1/auth/otp/request`, `POST /api/v1/auth/otp/verify` | Generate 6-digit OTP, store hash with expiry 10 min and attempt limit; call pluggable email/SMS adapter (stub/console adapter in dev, provider adapter in prod); verify consumes OTP; issue token pair | `otp_codes`, `users`, `refresh_tokens` |
| A4 | Provider login | `POST /api/v1/auth/doctor/login`, `POST /api/v1/auth/nutritionist/login`, `POST /api/v1/auth/fitness-partner/login` | Validate credentials and role match; block `SUSPENDED`/`INACTIVE`/`REJECTED` accounts; include portal/role claims; issue token pair | `users`, `roles`, `refresh_tokens`, provider status join/read |
| A5 | Admin login | `POST /api/v1/admin/auth/login` | Validate admin email/password against `admin_accounts`; reject suspended/inactive; create admin session row; return raw `{ token, admin }` (admin frontend expects raw); update `last_login_at`; audit `ADMIN_LOGIN`; support demo seed account | `admin_accounts`, `admin_sessions`, `refresh_tokens` |
| A6 | Current identity | `GET /api/v1/auth/me`, `GET /api/v1/admin/auth/me` | Return current user/admin profile, role, permissions; from token + DB; no password or secrets | `users`, `admin_accounts` |
| A7 | Refresh token rotation | `POST /api/v1/auth/refresh` | Verify refresh token hash, expiry, not revoked; single-use rotation: revoke old row, create new pair; detect reuse and revoke all user sessions if reused | `refresh_tokens` |
| A8 | Logout / revoke session | `POST /api/v1/auth/logout`, `POST /api/v1/admin/auth/logout` | Mark refresh token/session revoked; optional all-devices flag | `refresh_tokens`, `admin_sessions` |
| A9 | Forgot/reset password | `POST /api/v1/auth/forgot-password`, `POST /api/v1/auth/reset-password` | Always return generic success on forgot to prevent account enumeration; create single-use hashed reset token (expiry 30 min); reset validates token, updates hash, revokes refresh tokens, audits | `password_reset_tokens`, `users`, `refresh_tokens` |
| A10 | Admin sessions | `GET /api/v1/admin/auth/sessions`, `DELETE /api/v1/admin/auth/sessions/:sessionId` | List current admin sessions with IP/UA/created/lastActive/isCurrent; revoke non-current or any session; audit | `admin_sessions` |
| A11 | Admin change password | `POST /api/v1/admin/auth/change-password` | Verify current password; validate new password policy; update hash; revoke other sessions; audit `ADMIN_PASSWORD_CHANGE` | `admin_accounts`, `admin_sessions` |
| A12 | List/invite administrators | `GET /api/v1/admin/administrators`, `POST /api/v1/admin/administrators/invite` | List admin accounts with role/permissions/lastLogin/status; invite validates unique email, creates inactive/pending account or tokenized invite; audit `ADMIN_INVITE` | `admin_accounts`, `roles`, `role_permissions` |
| A13 | Roles & permissions | `GET /api/v1/admin/roles`, `PUT /api/v1/admin/roles/:roleId/permissions` | List system + future roles with permissions and userCount; future roles (`DOCTOR`, `TRAINER`, `FARMER`, `DELIVERY`) read-only; update permission codes transactionally for non-super/system-protected roles; audit `ROLE_PERMISSIONS_UPDATE` | `roles`, `permissions`, `role_permissions`, `admin_accounts` |
| A14 | Internal provider account creation | `POST /internal/auth/accounts` | Service-token-protected endpoint used by Member 2/3 registration flows to create provider user credentials and role; validates role allowed; returns user id/email | `users`, `roles`, `user_profiles` |

**Token claims**: `sub` (UUID), `role`, `portal`, `permissions` (admin), `jti`, `iat`, `exp`. Access token 15 min, refresh token 7/30 days. Use `JWT_SECRET`/private key from env; never commit secrets.

**Admin response contract**: `/api/v1/admin/auth/*`, `/administrators`, `/roles` return raw JSON (no envelope) per finalized admin frontend.

---

### 5.3 Module 1C - User Service (`backend/services/user`, port `3002`)

**Purpose**: User profile/health profile, address book, preferences/settings, saved items, dashboard aggregation BFF, global search, data export/deletion, and Admin user governance.

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| U1 | User dashboard aggregation | `GET /api/v1/users/dashboard` | Auth user only. Aggregate in parallel with timeouts: profile + dosha, active diet plan targets/defaults (calories 2000, protein 120, carbs 250, fat 60), recent fitness logs (Member 3 internal API), reports summary (Member 2), upcoming appointments (Member 2), unread notifications (Member 4). Tolerate partial downstream failure and return available data with defaults | `user_profiles`, `user_preferences` + internal calls |
| U2 | Get/update account + health profile | `GET /api/v1/users/profile`, `PUT /api/v1/users/profile` | Merge `users` (`fullName`, `email`, `phone`, `avatarUrl`) + `user_profiles` (gender, DOB, heightCm, weightKg, primaryDosha, secondaryDosha, bloodGroup, emergencyContact). Validate ranges (height 50-250 cm, weight 20-400 kg, DOB not future). Upsert profile. Return UserProfile shape | `users`, `user_profiles` |
| U3 | Addresses CRUD + default | `GET /api/v1/users/addresses`, `POST /api/v1/users/addresses`, `PUT /api/v1/users/addresses/:id`, `DELETE /api/v1/users/addresses/:id`, `PATCH /api/v1/users/addresses/:id/default` | List user addresses; create validates required fields; setting default clears previous default in transaction; partial unique index guarantees one default; delete if default promotes another deterministically (oldest or newest) | `user_addresses` |
| U4 | Preferences | `GET /api/v1/users/preferences`, `PUT /api/v1/users/preferences` | Get/update notification flags, dietaryPreference, allergies[], chronicConditions[], healthGoals[]; normalize strings/arrays | `user_preferences` |
| U5 | Settings | `GET /api/v1/users/settings`, `PUT /api/v1/users/settings` | Get/update emailAlerts, pushAlerts, twoFactor, shareWithDoctors, researchConsent, allowAnalytics; `twoFactor` toggles flag and optional TOTP endpoints; changes emit activity event | `user_settings` |
| U6 | Data export (GDPR) | `POST /api/v1/users/export-data` | Queue/execute export of profile, preferences, addresses, reports metadata, orders, appointments, AI history into a downloadable JSON/ZIP artifact; return job id; audit | `activity_events`, `user_profiles`, domain reads via internal APIs |
| U7 | Account deletion request | `DELETE /api/v1/users/account` | Set user status `PENDING_DELETION`, store reason/requestedAt; revoke sessions; do not hard-delete; admin reviews deletion request | `users`, `user_deletion_requests`, `refresh_tokens` |
| U8 | Saved items | `GET /api/v1/users/saved`, `POST /api/v1/users/saved`, `DELETE /api/v1/users/saved/:itemType/:itemId` | List saved recipes, diet plans, reports, products; validate item type; unique constraint prevents duplicates; verify referenced item exists when possible | `user_saved_items` |
| U9 | Global search | `GET /api/v1/users/search?q=&filterType=` | Aggregate foods/recipes (Member 2), doctors (Member 2), products (Member 3) via internal APIs; trim query, min 2 chars, relevance ordering, per-type limits, partial failure handling | None (aggregation) |
| U10 | Admin user list/detail | `GET /api/v1/admin/users`, `GET /api/v1/admin/users/:id` | Raw JSON. Filters: search (name/email/mobile/city), status, dosha, pagination; detail includes dosha, status, registrationDate, lastActive, ordersCount, healthScansCount, appointmentsCount, city/state, deletion fields; counts via aggregate queries/views | `users`, `user_profiles`, `user_addresses`, `user_status_history`, `user_deletion_requests` |
| U11 | Admin user status change | `PATCH /api/v1/admin/users/:id/status` | Body `{ status, reason }`; allowed statuses ACTIVE/INACTIVE/SUSPENDED/PENDING_DELETION; require reason for suspend/deactivate; update `users.is_active`; revoke refresh tokens; insert `user_status_history`; audit `USER_STATUS_CHANGE` | `users`, `refresh_tokens`, `user_status_history` |
| U12 | Admin deletion review | `POST /api/v1/admin/users/:userId/deletion-review` | Body `{ action: APPROVE|REJECT, notes }`. APPROVE -> status `SUSPENDED`, retain data per policy, clear/flag deletion request; REJECT -> status `ACTIVE`, clear deletion fields; audit `USER_DELETION_REVIEW` | `users`, `user_deletion_requests`, `user_status_history` |

**Provider onboarding/auth interaction**: Provider portals call Auth internal account endpoint (A14) and then create their domain profile via Member 2/3 endpoints. Auth remains the only owner of credentials and roles.

---

### 5.4 Member 1 Database Tasks (production detail)

1. Create migration `database/migrations/001_identity_and_user.sql`:
   - `roles` (`id`, `name` unique, `display_name`, `description`, `is_system_role`, `is_future_role`, `created_at`)
   - `permissions` (`id`, `code` unique, `description`, `created_at`)
   - `role_permissions` (`role_id`, `permission_id`, PK both, FKs cascade)
   - `users` (`id`, `email` unique, `phone` unique, `password_hash`, `full_name`, `role_id` FK, `is_active`, `is_verified`, `avatar_url`, `last_login_at`, `created_at`, `updated_at`)
   - `admin_accounts` (`id`, `username` unique, `email` unique, `password_hash`, `display_name`, `role_id` FK, `is_active`, `last_login_at`, `created_at`, `updated_at`)
   - `refresh_tokens` (`id`, `user_id` nullable, `admin_id` nullable, `token_hash` unique, `expires_at`, `is_revoked`, `revoked_at`, `created_at`, check exactly one owner)
   - `admin_sessions` (`id`, `admin_id` FK, `token_jti`, `ip_address`, `user_agent`, `location`, `is_revoked`, `created_at`, `last_active_at`)
   - `password_reset_tokens` (`id`, `user_id` nullable, `admin_id` nullable, `token_hash`, `expires_at`, `used_at`)
   - `otp_codes` (`id`, `identifier`, `purpose`, `code_hash`, `expires_at`, `attempts`, `consumed_at`, `created_at`)
   - `user_profiles` (`id`, `user_id` unique FK, `gender`, `date_of_birth`, `height_cm`, `weight_kg`, `primary_dosha`, `secondary_dosha`, `blood_group`, `avatar_url`, `emergency_contact JSONB`, `updated_at`)
   - `user_addresses` (`id`, `user_id` FK, `address_line1`, `address_line2`, `city`, `state`, `postal_code`, `country`, `is_default`, `created_at`; partial unique index on `(user_id) WHERE is_default = TRUE`)
   - `user_preferences` (`id`, `user_id` unique FK, `email_notifications`, `sms_notifications`, `push_notifications`, `dietary_preference`, `allergies TEXT[]`, `chronic_conditions TEXT[]`, `health_goals TEXT[]`, `updated_at`)
   - `user_settings` (`user_id` PK FK, `email_alerts`, `push_alerts`, `two_factor_enabled`, `share_with_doctors`, `research_consent`, `allow_analytics`, `updated_at`)
   - `user_saved_items` (`id`, `user_id` FK, `item_type`, `item_id UUID`, `created_at`, unique `(user_id, item_type, item_id)`)
   - `user_status_history` (`id`, `user_id` FK, `previous_status`, `new_status`, `changed_by` FK admin, `reason`, `created_at`)
   - `user_deletion_requests` (`id`, `user_id` FK, `reason`, `status`, `reviewed_by`, `reviewed_at`, `review_notes`, `created_at`)
2. Add indexes: `users(email)`, `users(phone)`, `users(role_id)`, `users(created_at)`, `refresh_tokens(user_id)`, `refresh_tokens(admin_id)`, `user_addresses(user_id)`, `user_saved_items(user_id)`, `user_status_history(user_id, created_at DESC)`, `admin_sessions(admin_id, is_revoked)`.
3. Add `updated_at` trigger function for all mutable tables.
4. Seed roles/permissions/admin accounts/demo user (bcrypt hashes generated at seed time or via env-driven seed script).
5. Ensure seed script never stores plaintext passwords in SQL checked into git; use a Node seed script that hashes values.

### 5.5 Member 1 Step-by-Step "How to Do"

1. **Shared foundation**
   - Create `backend/shared/src` with `db.ts` (pg Pool + graceful shutdown), `http.ts` (response envelope + admin raw response helpers), `errors.ts` (AppError, error codes, Express error middleware), `validation.ts` (Zod helpers), `logger.ts` (pino/winston JSON), `internalClient.ts` (axios/fetch with service token + timeout + retry), `authMiddleware.ts` (read `x-user-*` headers), `audit.ts` (internal audit emitter).
   - Export shared types and build config; every service imports it.
2. **Gateway**
   - Refactor `backend/gateway/src/index.ts` into modular proxy config (`proxyRoutes.ts`), JWT middleware, rate limiter, CORS/helmet, request ID, maintenance cache, error handler.
   - Add all prefixes from Section 2, ordered specifically first.
   - Test each prefix with curl against running/stub services.
3. **Auth service**
   - Scaffold `src/{config,controllers,middleware,repositories,routes,services,validators,types}`.
   - Implement validators, repositories, services, controllers in that order.
   - Implement bcrypt hash/compare, JWT sign/verify, refresh rotation with reuse detection, OTP/reset token hashing.
   - Implement admin login/sessions/roles/invite/change-password using raw JSON responses.
   - Add internal account creation endpoint guarded by service token.
4. **User service**
   - Implement profile/addresses/preferences/settings with transactions for default address.
   - Implement dashboard aggregator with `Promise.allSettled` and per-call 2s timeout.
   - Implement saved items and search aggregator.
   - Implement Admin user governance endpoints with raw JSON responses and audit calls.
5. **Migrations & seeds**
   - Run migration on local PostgreSQL; test idempotent re-run.
   - Run seed script; verify demo admin login, demo user login, duplicate registration rejection.
6. **Tests**
   - Unit tests for validators/services; integration tests with test DB (or testcontainers) for register/login/refresh/reuse/role guards/admin user status/history/address default invariant.
7. **Handoff**
   - Publish auth token claims, internal endpoints, response envelope helpers, permission codes, and header names to other members.

### 5.6 Member 1 Acceptance Criteria

- User can register, log in (password + OTP), refresh, log out, reset password, and fetch `/me`.
- Doctor/nutritionist/fitness partner accounts can log in with correct role and are blocked when suspended/rejected.
- Admin logs in and receives raw `{ token, admin }`; sessions list/revoke and password change work and audit.
- Roles/permissions endpoints match admin frontend types; future roles are read-only.
- User profile, addresses (one default invariant), preferences, settings, saved items, dashboard aggregation, search, export, deletion request work.
- Admin user list/filter/detail/status/deletion review work with audit and history.
- Gateway routes every prefix correctly, rejects invalid/expired tokens, injects identity headers, rate limits auth, and preserves admin raw responses.
- Migration and seed run cleanly from empty database.

---

## 6. Member 2 - Doctor, Nutritionist, Clinical AI, Medical Vault & Telemedicine

**Role title**: Clinical Intelligence & Provider Care Engineer
**Git branch**: `feat/member2-clinical-provider`
**Owned paths**:
- `backend/services/ai/`
- `backend/services/medical/`
- `backend/services/telemedicine/` (also serves `/api/v1/doctor/*`)
- `backend/services/nutritionist/` (new, port `3012`)
- `database/migrations/002_clinical_and_nutrition.sql`

**Ports**: `3003`, `3005`, `3006`, `3012`

**Owned tables**: `ai_requests`, `diet_plans`, `saved_recipes`, `medical_reports`, `report_access_grants`, `report_access_logs`, `doctor_profiles`, `doctor_documents`, `doctor_availability`, `doctor_leaves`, `doctor_settings`, `doctor_status_history`, `doctor_patients`, `patient_notes`, `appointments`, `consultations`, `prescriptions`, `prescription_medicines`, `nutritionist_profiles`, `nutritionist_documents`, `nutritionist_patients`, `dietary_profiles`, `nutritionist_diet_plans`, `nutritionist_diet_plan_meals`, `ai_generated_plan_reviews`, `foods`, `recipes`, `nutrition_logs`, `progress_records`, `nutritionist_consultations`, `nutritionist_status_history`

> Doctor/nutritionist notifications use the shared Notification Service (Member 4) through internal calls; no separate notification tables here.

---

### 6.1 Module 2A - AI Service (`backend/services/ai`, port `3003`)

**Purpose**: User-facing clinical AI: symptom screening with deterministic fallback, AI assistant, diet/recipe generation, food intelligence reads, sign-language result history. No hardware/IoT inference or device telemetry.

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| AI1 | Symptom scan | `POST /api/v1/ai/scan` | Body `{ symptoms, imageUrl? }`; validate 10-1000 chars; call configured LLM (Gemini/free LLM adapter) with 8s timeout; require valid JSON schema; on timeout/error/invalid JSON use deterministic Ayurvedic rule table; persist request with `is_fallback`, `model_used`, raw structured response; return `HealthScanResult` fields: conditionAssessment, doshaImbalance{primary,severity,description}, recommendations{herbs,lifestyleTips,dietAdjustments}, urgencyLevel, confidenceScore, isFallback, safetyDisclaimer, createdAt | `ai_requests` |
| AI2 | Image screening / save to vault | `POST /api/v1/ai/screenings` | Accept multipart image or secure upload reference; validate MIME/size (<=5MB); run same analysis with image context; optionally forward encrypted payload to Medical service; do not store raw image publicly | `ai_requests` (+ Medical service) |
| AI3 | Scan history | `GET /api/v1/ai/history` | Paginated user scan history, newest first; return ScanHistoryItem shape | `ai_requests` |
| AI4 | AI assistant | `POST /api/v1/ai/assistant` | Body `{ message, conversationId? }`; persist request type `ASSISTANT`; return assistant message + suggestedActions routes; guardrails: no diagnosis claim, always include safety disclaimer; rate limit per user | `ai_requests` |
| AI5 | Sign-language result history | `POST /api/v1/ai/sign-language/results`, `GET /api/v1/ai/sign-language/results` | Store client-translated result `{ detectedGesture, translatedText, confidence, timestamp }` and list history; recognition is software/client-side; no camera/device hardware integration on backend | `ai_requests` (request_type `SIGN_LANGUAGE`) |
| AI6 | 7-day diet plan generation | `POST /api/v1/ai/diet/generate` | Body `{ targetDosha, budgetWeeklyINR, dietaryPreference?, allergies? }`; validate budget > 0; generate 7 day plans with Breakfast/Lunch/Snacks/Dinner, calories, herbs, dosha suitability, prep time; validate LLM JSON; fallback from curated template; deactivate previous active plan; insert new active plan | `diet_plans` |
| AI7 | Current diet plan | `GET /api/v1/ai/diet/current` | Return active plan for user or 404/no-plan shape; include groceryList, doctorVerified, weeklyPlan | `diet_plans` |
| AI8 | Recipe recommendation & bookmarks | `POST /api/v1/ai/recipes/recommend`, `GET /api/v1/ai/recipes/saved`, `POST /api/v1/ai/recipes/saved` | Recommend recipes based on available ingredients/dosha; bookmark recipe snapshot into saved_recipes with unique guard; list saved recipes | `saved_recipes`, `recipes` (read via Nutritionist service internal call) |
| AI9 | Food intelligence | `GET /api/v1/ai/foods`, `GET /api/v1/ai/foods/:id` | Search/filter foods (category, query); return ayurvedicProperties, nutritionalFacts, therapeuticUses, relatedRecipes; data sourced from Nutritionist `foods`/`recipes` via internal API or shared read view | `foods`, `recipes` (owned by Nutritionist module) |

**LLM safety and reliability**:
- Never let LLM output be the only path; deterministic fallback is mandatory and covered by tests.
- Validate/parse model JSON against schema; strip unknown keys; cap output size.
- Include `safetyDisclaimer` on every scan/assistant response.
- Log model errors without PHI; do not log full symptoms unless redacted/configured.

---

### 6.2 Module 2B - Medical Service (`backend/services/medical`, port `3005`)

**Purpose**: Encrypted medical report vault with AES-256-GCM envelope encryption, access logs, and consent grants for doctor/nutritionist access.

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| M1 | Upload report | `POST /api/v1/medical/reports` | Auth user only; multipart `file`, `reportTitle`, `reportType`, `reportDate`, optional tags. Validate file type (PDF/JPEG/PNG), size <=5MB, sanitize filename. Encrypt payload with AES-256-GCM: per-file data key wrapped by master key (key version stored), random 96-bit IV, auth tag. Store ciphertext or object storage reference; never log plaintext. Return MedicalReport metadata shape (no ciphertext) | `medical_reports` |
| M2 | List reports | `GET /api/v1/medical/reports` | List current user's reports with search/filter/sort; metadata only; include dateUploaded, fileSizeBytes, fileName, isEncrypted, encryptionAlgorithm, reportType, tags, previewSnippet (optional safe snippet) | `medical_reports` |
| M3 | Retrieve/decrypt report | `GET /api/v1/medical/reports/:id` | Verify ownership OR active grant for caller; decrypt with auth tag verification; stream file/plaintext; on tag failure return 500/tamper error and audit; record access log | `medical_reports`, `report_access_grants`, `report_access_logs` |
| M4 | Delete report | `DELETE /api/v1/medical/reports/:id` | Owner only; delete record/object and revoke grants transactionally; audit | `medical_reports`, `report_access_grants` |
| M5 | Grant consent | `POST /api/v1/medical/reports/:id/grants` | Body `{ granteeType: DOCTOR|NUTRITIONIST, granteeId, expiresAt?, accessNote? }`; owner grants; unique/upsert active grant; status GRANTED; revoke old conflicting grant if needed; notify grantee optionally; audit | `report_access_grants` |
| M6 | List/revoke grants | `GET /api/v1/medical/reports/:id/grants`, `PATCH /api/v1/medical/reports/:id/grants/:grantId` | Owner lists grants; update status REVOKED/DENIED/EXPIRED; expired grants checked on read and serialized as EXPIRED | `report_access_grants` |
| M7 | Provider report list | `GET /internal/medical/reports?patientId=&providerType=&providerId=` | Internal service-token endpoint used by Doctor/Nutritionist services to fetch patient report metadata and computed access status; only metadata, no decryption | `medical_reports`, `report_access_grants` |
| M8 | Provider report retrieve | `GET /internal/medical/reports/:id?providerType=&providerId=` | Internal retrieval only if active GRANT exists; returns decrypted content; logs access with provider id | `medical_reports`, `report_access_grants`, `report_access_logs` |

**Crypto production requirements**:
- Use `crypto.createCipheriv('aes-256-gcm', key, iv)` and `createDecipheriv`; key from env/secret manager (`MEDICAL_ENCRYPTION_KEY`, versioned).
- Store `iv`, `auth_tag`, `key_version`; never store plaintext previews derived from PHI in logs.
- Rotation plan: support decrypting old key versions while encrypting new uploads with latest version.

---

### 6.3 Module 2C - Telemedicine & Doctor Portal Service (`backend/services/telemedicine`, port `3006`)

**Purpose**: Public doctor directory + user appointment booking + full Doctor Dashboard backend + Admin doctor/appointment governance.

#### User-facing telemedicine (shared with User Dashboard)

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| T1 | Doctor directory | `GET /api/v1/telemedicine/doctors?query=&specialization=&sort=` | Only `APPROVED` and available doctors; search by name/specialization; filter; sort by rating/fee/experience; pagination; return Doctor shape with availableDays/availableSlots computed | `doctor_profiles`, `doctor_availability` |
| T2 | Doctor detail | `GET /api/v1/telemedicine/doctors/:id` | Approved doctor profile, fee, rating, languages, clinic, slots; hide internal admin fields/notes | `doctor_profiles`, `doctor_availability` |
| T3 | Book appointment | `POST /api/v1/telemedicine/appointments` | Body `{ doctorId, date, timeSlot, consultationMode, notes? }`; validate doctor approved, slot within availability, not leave, not already booked (transaction + unique constraint on doctor/date/time for active statuses); snapshot fee; insert `appointments` status `PENDING`; notify doctor; return Appointment shape with frontend status mapping (Pending/Confirmed/Completed/Cancelled) | `appointments`, `doctor_availability`, `doctor_leaves` |
| T4 | My appointments | `GET /api/v1/telemedicine/appointments/my` | List user's appointments with doctor name/specialization/avatar, date, timeSlot, mode, status, fee, meetingLink only when confirmed | `appointments`, `doctor_profiles` |
| T5 | Cancel appointment | `POST /api/v1/telemedicine/appointments/:id/cancel` | User can cancel PENDING/CONFIRMED appointments before completion; status `CANCELLED`; store cancellation reason if provided; notify doctor; audit | `appointments` |

#### Doctor Portal (`/api/v1/doctor/*`)

| ID | Feature / Function | Endpoint(s) | Behaviour |
|---|---|---|---|
| D1 | Doctor profile | `GET /api/v1/doctor/profile`, `PUT /api/v1/doctor/profile` | Read/update fullName, email, mobile, avatarUrl, specialization, qualifications, registrationNumber, experienceYears, hospital, clinicAddress, city, state, languages, bio, consultationFee, consultationModes, workingHours, council, yearOfRegistration. Validate fee >=0, experience >=0. |
| D2 | Registration / verification | `POST /api/v1/doctor/register`, `GET /api/v1/doctor/verification`, `POST /api/v1/doctor/verification/resubmit` | Registration creates/updates profile + document metadata and sets status `PENDING`, progress 40, submittedAt now. Verification returns status, remarks, requiredDocuments, missingDocuments, documents, progress. Resubmit accepts note and moves `ADDITIONAL_DOCUMENTS_REQUIRED`/`REJECTED` to `PENDING`; blocked if `APPROVED`. |
| D3 | Document upload | `POST /api/v1/doctor/verification/documents` | Upload metadata/file (validate type/size); attach to doctor_documents with status Submitted; status to PENDING if needed. |
| D4 | Availability CRUD | `GET /api/v1/doctor/availability`, `POST /api/v1/doctor/availability`, `PUT /api/v1/doctor/availability/:id`, `DELETE /api/v1/doctor/availability/:id`, `PATCH /api/v1/doctor/availability/:id/toggle` | Slots with day, start/end, breakStart/breakEnd, mode, slotMinutes, active; validate times and overlap prevention. |
| D5 | Leaves CRUD | `GET /api/v1/doctor/leaves`, `POST /api/v1/doctor/leaves`, `DELETE /api/v1/doctor/leaves/:id` | Add leave date+reason; block booking on leave date; prevent duplicate leave date. |
| D6 | Appointment requests | `GET /api/v1/doctor/appointment-requests` | Returns PENDING + RESCHEDULE_REQUESTED appointments sorted newest/requestedAt; filter tabs ALL/PENDING/RESCHEDULE_REQUESTED. |
| D7 | Accept appointment | `PATCH /api/v1/doctor/appointments/:id/accept` | Allowed PENDING; set CONFIRMED, confirmed_at; if mode VIDEO generate meetingLink; notify patient; audit. |
| D8 | Reject appointment | `PATCH /api/v1/doctor/appointments/:id/reject` | Require reason; allowed PENDING; set REJECTED, rejectionReason; notify patient; audit. |
| D9 | Propose reschedule | `PATCH /api/v1/doctor/appointments/:id/reschedule` | Body date, time, note; allowed PENDING/CONFIRMED; set RESCHEDULE_REQUESTED with proposedDate/proposedTime/rescheduleNote; notify patient; audit. |
| D10 | Accept patient reschedule | `PATCH /api/v1/doctor/appointments/:id/accept-reschedule` | Allowed RESCHEDULE_REQUESTED; move existing appointment date/time to proposed values, set CONFIRMED, clear proposal fields; notify patient. |
| D11 | Cancel appointment (doctor) | `PATCH /api/v1/doctor/appointments/:id/cancel` | Require reason; allowed CONFIRMED/PENDING; set CANCELLED; notify patient; audit. |
| D12 | Complete appointment | `PATCH /api/v1/doctor/appointments/:id/complete` | Allowed CONFIRMED; set COMPLETED, completedAt; used directly or via complete consultation. |
| D13 | List appointments / calendar | `GET /api/v1/doctor/appointments?tab=&from=&to=` | Tabs TODAY/UPCOMING/COMPLETED/CANCELLED/MISSED/ALL; date range for calendar; return doctor appointments with patient snapshot fields. |
| D14 | Update appointment notes | `PATCH /api/v1/doctor/appointments/:id/notes` | Update notes only; audit. |
| D15 | Patients list/detail | `GET /api/v1/doctor/patients?accessFilter=ALL|AUTHORIZED|LIMITED`, `GET /api/v1/doctor/patients/:id` | Derive patients from appointments/authorized records; include age, gender, city, phone/email only when authorized; dosha, blood group, allergies, conditions, lastVisit, totalVisits, primaryConcern, authorization status/note. Enforce doctor owns patient relationship. |
| D16 | Patient notes | `GET /api/v1/doctor/patients/:id/notes`, `POST /api/v1/doctor/patients/:id/notes` | List/add clinical notes with author doctor and timestamp; only authorized patient relationship. |
| D17 | Patient reports | `GET /api/v1/doctor/patient-reports?patientId=&category=` | Call Medical internal API for reports; compute accessStatus GRANTED/DENIED/EXPIRED; return metadata + preview only when allowed; filter by category. |
| D18 | Consultations | `GET /api/v1/doctor/consultations`, `POST /api/v1/doctor/consultations` | Complete consultation: validate appointment CONFIRMED/COMPLETED, summary required; create ConsultationRecord with reference, appointmentRef, patient snapshot, date, mode, summary, notes, prescriptionRef, followUp; mark appointment COMPLETED; notify patient; audit. |
| D19 | Prescriptions | `GET /api/v1/doctor/prescriptions`, `POST /api/v1/doctor/prescriptions`, `PUT /api/v1/doctor/prescriptions/:id`, `DELETE /api/v1/doctor/prescriptions/:id`, `PATCH /api/v1/doctor/prescriptions/:id/complete` | Validate diagnosis + each medicine name and dosage required (matches frontend validation); save header + medicine rows in transaction; DRAFT/COMPLETED status; completed_at; print view uses same data. |
| D20 | Doctor notifications | `GET /api/v1/doctor/notifications`, `PATCH /api/v1/doctor/notifications/:id/read`, `PATCH /api/v1/doctor/notifications/read-all` | Routed to Notification service (Member 4) with recipient_type `DOCTOR`; return categories/link/createdAt. |
| D21 | Doctor settings | `GET /api/v1/doctor/settings`, `PUT /api/v1/doctor/settings` | Upsert doctor_settings boolean/mode/number fields with validation (slot duration 10-120, buffer 0-60). |
| D22 | Doctor dashboard aggregation (optional BFF) | `GET /api/v1/doctor/dashboard` | Optional: aggregate counts for overview (pending requests, today appointments, patients, unread notifications, shared reports, recent prescriptions/consultations). Pages may compute from list endpoints, so keep endpoint additive. |

**Verification status canonical mapping**:
- DB canonical enum: `NOT_SUBMITTED`, `PENDING`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, `ADDITIONAL_DOCUMENTS`, `SUSPENDED`, `INACTIVE`.
- Doctor portal expects `ADDITIONAL_DOCUMENTS_REQUIRED`; serializer maps canonical `ADDITIONAL_DOCUMENTS` -> `ADDITIONAL_DOCUMENTS_REQUIRED`. Admin expects `PENDING|APPROVED|REJECTED|SUSPENDED|INACTIVE`; map `NOT_SUBMITTED/UNDER_REVIEW/ADDITIONAL_DOCUMENTS` as appropriate for admin UI (e.g., `PENDING` for queue, `SUSPENDED` for suspended).

#### Admin Doctor & Appointment Governance (`/api/v1/admin/*`, raw JSON)

| ID | Feature / Function | Endpoint(s) | Behaviour |
|---|---|---|---|
| AD1 | List doctors | `GET /api/v1/admin/doctors?search=&status=&page=&limit=` | Raw JSON `PaginatedResult<ServiceProvider>` with kind DOCTOR, stats, documents count, status; search/filter/pagination. |
| AD2 | Doctor detail | `GET /api/v1/admin/doctors/:id` | Profile + documents (verified flags) + status history + notes + stats (experience, fee). |
| AD3 | Doctor status transition | `PATCH /api/v1/admin/doctors/:id/status` | Body `{ status, reason }`; allowed transitions PENDING/REJECTED/INACTIVE->APPROVED, PENDING/APPROVED->REJECTED (reason required), APPROVED->SUSPENDED (reason required), SUSPENDED->APPROVED; set approved_at; insert history; notify doctor; audit. |
| AD4 | Verify/unverify document | `PATCH /api/v1/admin/doctors/:id/documents/:documentId/verify` | Toggle document verified flag; audit. |
| AD5 | Admin notes | `PATCH /api/v1/admin/doctors/:id/notes` | Save internal notes; audit. |
| AD6 | Appointments oversight | `GET /api/v1/admin/appointments?search=&status=&mode=&page=&limit=`, `GET /api/v1/admin/appointments/:id` | Raw JSON paginated appointments with patient/provider snapshots, fee, mode, scheduledAt, symptoms note. |
| AD7 | Appointment status management | `PATCH /api/v1/admin/appointments/:id/status`, `PATCH /api/v1/admin/appointments/:id/reschedule` | Allowed transitions: PENDING->CONFIRMED/COMPLETED/CANCELLED (reason required), CONFIRMED->COMPLETED/CANCELLED/NO_SHOW; reschedule sets CONFIRMED with new time; notify parties; audit. |

---

### 6.4 Module 2D - Nutritionist Service (`backend/services/nutritionist`, new port `3012`)

**Purpose**: Full Nutritionist Dashboard backend + patient nutrition data used by User Dashboard.

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| N1 | Profile & verification | `GET /api/v1/nutritionist/me`, `PUT /api/v1/nutritionist/me`, `GET /api/v1/nutritionist/verification`, `POST /api/v1/nutritionist/verification`, `POST /api/v1/nutritionist/verification/documents` | Read/update nutritionist profile, specializations, qualifications, certifications, registration, experience, clinic, languages, bio, availability, notificationPreferences. Verification returns status, remarks, documents; submit documents/registration sets PENDING; resubmit allowed for additional docs/rejected. | `nutritionist_profiles`, `nutritionist_documents`, `nutritionist_status_history` |
| N2 | Patients list/detail | `GET /api/v1/nutritionist/patients?preference=&goal=&progress=&access=&sort=`, `GET /api/v1/nutritionist/patients/:id` | Filter/sort/paginate; return patient snapshot with referenceId, age, gender, dietaryPreference, nutritionGoal, restrictions, assignedDate, planStatus, progressStatus, accessLevel, authorizedFields, contact, nextConsultation. Enforce nutritionist ownership. | `nutritionist_patients`, `dietary_profiles`, `nutritionist_diet_plans`, `progress_records` |
| N3 | Dietary profile | `GET /api/v1/nutritionist/patients/:id/dietary-profile`, `PUT /api/v1/nutritionist/patients/:id/dietary-profile` | Read/update height, weight, activity level, allergies, intolerances, dislikes, restrictions, cuisines, meal timings, water intake, goals, conditions, clinician restrictions, notes. Compute BMI in serializer. Respect accessLevel/authorizedFields; restrictions changes audit. | `dietary_profiles`, `nutritionist_patients` |
| N4 | Diet plans CRUD | `GET /api/v1/nutritionist/diet-plans?patientId=&status=`, `POST /api/v1/nutritionist/diet-plans`, `PUT /api/v1/nutritionist/diet-plans/:id`, `DELETE /api/v1/nutritionist/diet-plans/:id`, `PATCH /api/v1/nutritionist/diet-plans/:id/status`, `POST /api/v1/nutritionist/diet-plans/:id/duplicate` | Save plan header + nested meals (`breakfast`, `midMorning`, `lunch`, `eveningSnack`, `dinner`) in transaction; compute totals from meal items; validate targets/timings; status transitions Draft/Active/Completed/Archived; duplicate creates Draft copy with new id; delete restrict if active or soft archive; notify patient on Active/Shared. | `nutritionist_diet_plans`, `nutritionist_diet_plan_meals` |
| N5 | AI plan review | `GET /api/v1/nutritionist/ai-plans?status=`, `PATCH /api/v1/nutritionist/ai-plans/:id/review`, `POST /api/v1/nutritionist/ai-plans/:id/regenerate`, `POST /api/v1/nutritionist/ai-plans/:id/convert-to-diet-plan` | List AI generated plans by status. Review sets status (AI Generated/Pending Review/Changes Required/Approved/Rejected/Shared with Patient) and comments; reviewedAt set on approval; reject/approve rules. Regenerate calls AI service internal endpoint and increments confidence capped 96, resets status AI Generated. Convert creates DietPlan + meals transactionally from AI plan and marks AI plan approved/shared. | `ai_generated_plan_reviews`, `nutritionist_diet_plans`, `nutritionist_diet_plan_meals` |
| N6 | Food database | `GET /api/v1/nutritionist/foods?query=&category=&maxCalories=&minProtein=`, `GET /api/v1/nutritionist/foods/:id`, `POST /api/v1/nutritionist/foods`, `PUT /api/v1/nutritionist/foods/:id` | Search/filter/sort foods; create custom food (`is_custom=true`, created_by); update custom/owned food (for non-custom shared foods, restrict edits or clone); validate nutrition values non-negative. | `foods` |
| N7 | Recipes | `GET /api/v1/nutritionist/recipes?category=&tag=&dietaryPreference=`, `GET /api/v1/nutritionist/recipes/:id`, `POST /api/v1/nutritionist/recipes/:id/recommend` | List/filter recipes; recommend to patient body `{ patientId }`; verify nutritionist owns patient; creates Plan Review notification for patient/nutritionist; optionally add ingredients to patient diet plan slot via existing update endpoint. | `recipes`, `nutritionist_patients` (+ notification internal call) |
| N8 | Nutrition logs | `GET /api/v1/nutritionist/nutrition-logs?patientId=&from=&to=`, `POST /api/v1/nutritionist/nutrition-logs`, `PUT /api/v1/nutritionist/nutrition-logs/:id` | List patient logs date-desc; create/update meals JSON (breakfast/lunch/dinner/snacks with calories/protein/carbs/fat/fibre), waterLitres, vitamins, minerals; validate non-negative; respect access; upsert by patient+date optional. | `nutrition_logs` |
| N9 | Progress tracking | `GET /api/v1/nutritionist/progress?status=&goal=&sort=`, `GET /api/v1/nutritionist/patients/:id/progress`, `POST /api/v1/nutritionist/progress`, `POST /api/v1/nutritionist/progress/:id/note` | List progress records filter/sort; record new progress (weight, BMI, calories, targetCalories, adherence, water, goalCompletion, note); add progress note clones latest record with today's date/note if frontend behavior requires; update patient progressStatus heuristics; notify on risk. | `progress_records`, `nutritionist_patients` |
| N10 | Consultations | `GET /api/v1/nutritionist/consultations?filter=&type=`, `POST /api/v1/nutritionist/consultations`, `POST /api/v1/nutritionist/consultations/:id/notes` | List upcoming/past/follow-up, type filters; create consultation with patient, date, type (Video/In-person/Phone/Chat), goals, summary, recommendedPlan, followUpDate, notes; append notes; update nextConsultation. | `nutritionist_consultations`, `nutritionist_patients` |
| N11 | Notifications | `GET /api/v1/nutritionist/notifications`, `PATCH /api/v1/nutritionist/notifications/:id/read`, `PATCH /api/v1/nutritionist/notifications/read-all` | Routed to Notification service with recipient_type `NUTRITIONIST`. | Shared `notifications` (Member 4) |
| N12 | Settings | `GET /api/v1/nutritionist/settings`, `PUT /api/v1/nutritionist/settings` | Read/update notificationPreferences flags and profile availability; validate. | `nutritionist_profiles` |
| N13 | Patient assignment (internal) | `POST /internal/nutritionist/patients/assign` | Service-token endpoint to assign patient to nutritionist, set accessLevel/authorizedFields; used by admin/onboarding flows. | `nutritionist_patients` |
| ND1 | Admin nutritionist governance | `GET /api/v1/admin/nutritionists`, `GET /api/v1/admin/nutritionists/:id`, `PATCH /api/v1/admin/nutritionists/:id/status`, `PATCH /api/v1/admin/nutritionists/:id/documents/:documentId/verify`, `PATCH /api/v1/admin/nutritionists/:id/notes` | Same governance pattern as doctors: raw paginated list, documents, transitions, history, notes, audit, notification. | `nutritionist_profiles`, `nutritionist_documents`, `nutritionist_status_history` |
| ND2 | Nutritionist internal APIs | `GET /internal/nutritionist/foods`, `GET /internal/nutritionist/recipes` | Service-token read endpoints for AI service food intelligence/recipes and user search. | `foods`, `recipes` |

**Nutritionist status mapping**: canonical `ADDITIONAL_DOCUMENTS` maps to frontend `ADDITIONAL_DOCUMENTS`; doctor uses `ADDITIONAL_DOCUMENTS_REQUIRED`.

---

### 6.5 Member 2 Database Tasks (production detail)

Create `database/migrations/002_clinical_and_nutrition.sql` with the tables listed in Section 4.1. Key columns/constraints:

- `doctor_profiles`: `user_id` unique FK `users`, profile fields, `verification_status`, `verification_remarks`, `submitted_at`, `reviewed_at`, `reviewed_by`, `is_available`, `created_at`, `updated_at`. Unique `registration_number`; index `(verification_status)`, `(specialization)`.
- `doctor_documents`: FK doctor, `label`, `file_name`, `file_url`, `uploaded_at`, `status`, `verified`, `verified_by`, `verified_at`, `remarks`.
- `doctor_availability`: FK doctor, `day_of_week`, `start_time`, `end_time`, `break_start`, `break_end`, `mode`, `slot_minutes`, `is_active`; check end > start.
- `doctor_leaves`: FK doctor, `leave_date`, `reason`, unique `(doctor_id, leave_date)`.
- `doctor_settings`: `doctor_id` PK FK, booleans, `default_mode`, `slot_duration_minutes`, `buffer_minutes`.
- `doctor_status_history`: `doctor_id`, `previous_status`, `new_status`, `changed_by`, `reason`, `created_at`.
- `doctor_patients`: FK doctor, FK patient user, `authorization_status`, `authorization_note`, `authorized_at`, `last_visit_at`, `total_visits`, `primary_concern`, unique `(doctor_id, patient_user_id)`.
- `patient_notes`: doctor_id, patient_id, note_date, note_text, author, created_at.
- `appointments`: FK patient `users`, FK doctor, `reference` unique, `appointment_date`, `time_slot`, `appointment_time TIMESTAMPTZ`, `mode`, `reason`, `status`, `fee`, `payment_status`, `meeting_link`, `notes`, `rejection_reason`, `reschedule_note`, `proposed_date`, `proposed_time`, `requested_at`, `confirmed_at`, `completed_at`, `cancelled_at`; partial unique index preventing duplicate active booking for doctor/date/time where status not in CANCELLED/REJECTED; indexes on patient+date, doctor+date, status.
- `consultations`: FK appointment, doctor, patient; `reference` unique, `consultation_date`, `mode`, `summary`, `notes`, `follow_up`, `prescription_id` nullable; index doctor+date.
- `prescriptions` + `prescription_medicines`: total transaction-write; indexes patient, doctor, status; check name/dosage not empty at app + optional DB check.
- `medical_reports`: `user_id` FK, `report_title`, `report_type`, `report_date`, `file_name`, `file_type`, `file_size_bytes`, `encrypted_data` (or storage key), `iv`, `auth_tag`, `key_version`, `encryption_algorithm`, `preview_snippet`, `tags TEXT[]`, `uploaded_at`; index user+uploaded_at.
- `report_access_grants`: FK report, `grantee_type`, `grantee_id`, `status`, `access_note`, `granted_at`, `expires_at`, `revoked_at`; unique active grant per report/grantee; indexes grantee.
- `report_access_logs`: report_id, grantee_type/id, action, ip_address, created_at.
- `ai_requests`: `user_id`, `request_type`, `input_symptoms`, `image_url`, `ai_response JSONB`, `model_used`, `is_fallback`, `created_at`; index user+created_at.
- `diet_plans`: `user_id`, `title`, `target_dosha`, `budget_weekly_inr`, `weekly_plan JSONB`, `grocery_list JSONB`, `doctor_verified`, `is_active`, `created_at`; partial unique active plan per user if needed.
- `saved_recipes`: `user_id`, `recipe_title`, `ingredients JSONB`, `instructions`, `dosha_affinity`, `saved_at`, unique `(user_id, recipe_title)`.
- `nutritionist_profiles`: `user_id` unique FK, profile fields, certifications TEXT[], specialization, registration unique, availability JSONB, notification_preferences JSONB, verification fields.
- `nutritionist_documents`, `nutritionist_status_history`.
- `nutritionist_patients`: nutritionist_id, patient_user_id, reference_id, assigned_date, access_level, authorized_fields TEXT[], plan_status, progress_status, primary_goal, restrictions TEXT[], next_consultation_at, unique `(nutritionist_id, patient_user_id)`.
- `dietary_profiles`: patient_user_id unique, nutritionist_id, height_cm, weight_kg, activity_level, allergies/intolerances/dislikes/restrictions/preferred_cuisines TEXT[], meal_timings JSONB, water_intake_litres, goals/health_conditions/clinician_restrictions TEXT[], notes.
- `nutritionist_diet_plans`: nutritionist_id, patient_id, code, goal/name, status, preferences TEXT[], daily_targets JSONB, meal_timings JSONB, notes, timestamps.
- `nutritionist_diet_plan_meals`: diet_plan_id FK cascade, meal_slot check, food_name, quantity, serving_size, macros numeric non-negative, micros, instructions, notes, display_order.
- `ai_generated_plan_reviews`: code, patient_id, nutritionist_id, goal, status, model, confidence, explanation, recommendations JSONB, daily_targets JSONB, meals JSONB, comments, generated_at, reviewed_at, reviewed_by.
- `foods`: name, image_url, category, serving_size, calories/macros/micros, is_custom, created_by, timestamps; index name/category.
- `recipes`: name, image_url, category, dietary_preferences TEXT[], macros, prep_time, servings, ingredients JSONB, steps JSONB, tags TEXT[], created_by, timestamps.
- `nutrition_logs`: patient_id, log_date, meals JSONB, water_litres, vitamins/minerals TEXT[], created_by, timestamps, unique `(patient_id, log_date)` optional.
- `progress_records`: patient_id, record_date, weight_kg, bmi, calories, target_calories, adherence, water_litres, goal_completion, note, recorded_by, created_at.
- `nutritionist_consultations`: nutritionist_id, patient_id, consultation_date, type, goals TEXT[], summary, recommended_plan, follow_up_date, notes, timestamps.
- Triggers `updated_at` on mutable tables; indexes on patient/date, nutritionist/status, verification status, names for search.

---

### 6.6 Member 2 Step-by-Step "How to Do"

1. **Service scaffolds** for `ai`, `medical`, `telemedicine`, `nutritionist` using shared Express bootstrap; add `/health` with DB check.
2. **Migration**: write `002_clinical_and_nutrition.sql`; test idempotent apply; seed demo doctor/nutritionist/patients/foods/recipes/AI plans.
3. **Medical crypto first**: implement `src/utils/crypto.ts` with encrypt/decrypt, key version; unit tests for tamper detection, IV uniqueness, wrong-key failure.
4. **Medical service**: implement upload/list/retrieve/delete/grants/internal provider endpoints; file validation; access logs.
5. **AI service**: implement LLM adapter interface + deterministic fallback rule engine; schema validation of model output; scan/history/diet/recipes/foods/assistant/sign-language endpoints; tests forcing LLM failure to prove fallback.
6. **Telemedicine + Doctor service**:
   - implement public directory/booking first;
   - then doctor profile/verification/availability/leaves;
   - then appointment state machine with explicit transition guard helper (allowed transitions table) and notifications;
   - patients/notes/reports/consultations/prescriptions/settings;
   - admin doctor & appointment endpoints.
7. **Nutritionist service**:
   - profile/verification/patients/dietary profiles;
   - diet plans + nested meals transaction; AI plan review/convert; foods/recipes/nutrition logs/progress/consultations; admin governance.
8. **Internal contracts**: notification creation to Member 4, audit emission to Member 4, provider report read from Medical, food/recipe reads for AI, patient onboarding hooks.
9. **Tests**:
   - crypto tamper/decryption, appointment transition/conflict/double-booking, prescription validation, consent access matrix, diet plan totals & transaction rollback, AI fallback, nutritionist AI plan convert.
10. **Handoff**: publish exact endpoint shapes/enum mappings to Member 1 gateway and Member 4 analytics/notification.

### 6.7 Member 2 Acceptance Criteria

- AI scan returns structured result with fallback flag when LLM unavailable; history lists scans; diet plan generation persists and retrieves active plan.
- Medical upload stores encrypted payload; detail decrypts only for owner or active grant; tampered tag fails; unauthorized access denied; grants work/expire/revoke.
- User can list/filter approved doctors, view details, book slot (double-booking prevented), view/cancel appointments.
- Doctor can complete every Doctor Dashboard flow in frontend: profile/verification/docs, availability/leaves, accept/reject/reschedule/cancel/complete appointments, patients/notes, authorized reports, consultations, prescriptions with validation, notifications, settings.
- Nutritionist can complete every Nutritionist Dashboard flow: profile/verification, patients/dietary profiles, diet plan CRUD/status/duplicate, AI plan review/regenerate/convert, food DB CRUD, recipe recommend, nutrition logs, progress/notes, consultations, notifications/settings.
- Admin can list/detail/appraise doctors/nutritionists, verify documents, change statuses with history/audit, manage appointments.
- All state changes emit audit events and provider/patient notifications through Member 4 services.

---

## 7. Member 3 - Yoga & Fitness (Trainer), Marketplace & Orders

**Role title**: Commerce, Logistics & Fitness Partner Systems Engineer
**Git branch**: `feat/member3-fitness-commerce`
**Owned paths**:
- `backend/services/fitness/` (serves `/api/v1/fitness` and `/api/v1/fitness-partner/*`)
- `backend/services/marketplace/`
- `backend/services/orders/`
- `database/migrations/003_fitness_and_commerce.sql`

**Ports**: `3009`, `3007`, `3008`

**Owned tables**: `fitness_logs`, `yoga_asanas`, `workouts`, `fitness_partner_profiles`, `fitness_partner_documents`, `gyms`, `gym_documents`, `fitness_partner_status_history`, `fitness_trainers`, `fitness_members`, `exercises`, `workout_plans`, `workout_plan_days`, `workout_plan_exercises`, `yoga_classes`, `fitness_sessions`, `membership_plans`, `member_memberships`, `attendance_records`, `fitness_progress_records`, `training_history`, `product_categories`, `products`, `wishlists`, `carts`, `sellers`, `seller_documents`, `orders`, `order_items`, `payments`, `tracking_events`, `delivery_partners`, `delivery_partner_documents`

> Sellers and delivery partners are included here because Admin provider governance needs their records; seller/delivery portal UIs are not part of the 5 dashboards in this phase.

---

### 7.1 Module 3A - Fitness, Yoga & Fitness Partner Dashboard (`backend/services/fitness`, port `3009`)

#### User fitness/yoga endpoints (`/api/v1/fitness/*`)

| ID | Feature / Function | Endpoint(s) | Behaviour |
|---|---|---|---|
| F1 | Workouts library | `GET /api/v1/fitness/workouts` | List curated workouts (Circadian Flow, Vata Balancing, Pitta Cooling, Kapha Energizing, Pranayama) with duration, calories, intensity, asanas, targetGoal; filter by category/goal. |
| F2 | Asana library | `GET /api/v1/fitness/asanas` | List yoga asanas with sanskrit/english names, difficulty, targetDosha, benefit, steps, contraindications; filter by dosha/difficulty. |
| F3 | Fitness profile/streak | `GET /api/v1/fitness/profile` | Compute current streak, longest streak, total workouts, weekly logs from `fitness_logs`; return FitnessProfile shape. |
| F4 | Log workout | `POST /api/v1/fitness/logs` | Body `{ workoutId/workoutTitle, durationMinutes, caloriesBurned, perceivedExertion 1-5, notes? }`; validate; insert log; recompute streak; emit activity event. |
| F5 | My logs | `GET /api/v1/fitness/logs/my` | List user's logs newest first with pagination metadata. |

#### Fitness Partner / Trainer Portal endpoints (`/api/v1/fitness-partner/*`)

Match the endpoint map in `frontend/trainer/src/services/fitnessService.ts` exactly.

| ID | Feature / Function | Endpoint(s) | Behaviour |
|---|---|---|---|
| FP1 | Partner profile & role | `GET /api/v1/fitness-partner/me?role=`, `PUT /api/v1/fitness-partner/me` | Role-aware profile for `GYM_OWNER` or `FITNESS_TRAINER`; trainer role scoped by `linkedTrainerId`; update allowed fields; validate email/mobile/languages/fees/availability/privacy. |
| FP2 | Registration | `POST /api/v1/fitness-partner/register` | Validate role/details/gym fields/docs; create/update partner profile + gym + documents; status `PENDING`; linked account via Auth internal endpoint if new; notify admin/audit. |
| FP3 | Verification | `GET /api/v1/fitness-partner/verification`, `POST /api/v1/fitness-partner/verification/documents`, `POST /api/v1/fitness-partner/verification/send-for-review` | Return status/remarks/documents/progress; add doc resets to PENDING; send-for-review moves PENDING->UNDER_REVIEW; approved/rejected/suspended terminal for resubmit except additional docs. |
| FP4 | Gym profile | `GET /api/v1/fitness-partner/gym`, `PUT /api/v1/fitness-partner/gym` | Owner-only; edit gym details, facilities, equipment, photos, programs, hours; read verification docs; audit changes. |
| FP5 | Trainers roster | `GET /api/v1/fitness-partner/trainers`, `POST`, `PUT /:id`, `PATCH /:id/status`, `POST /:id/assign-member` | Owner-only CRUD/status; trainer filter by specialization; assigning member updates member.assignedTrainerId/Name and notifies; prevent cross-gym access. |
| FP6 | Members | `GET /api/v1/fitness-partner/members?search=&filter=&sort=`, `GET /:id`, `POST`, `PUT /:id`, `PATCH /:id/status`, `PATCH /:id/assign-trainer` | Owner sees all gym members; trainer sees only members assigned to own `linkedTrainerId`; auto-generate referenceId `NV-FM-xxxx` sequence per gym; add member emits Assignment notification; validate goal/level/status enums; medical notes/restrictions. |
| FP7 | Exercise library | `GET /api/v1/fitness-partner/exercises`, `POST`, `PUT /:id`, `DELETE /:id` | List/filter/sort exercises; create custom (`is_custom=true`); only custom exercises editable/deletable; seeded library read-only. |
| FP8 | Workout plans | `GET /api/v1/fitness-partner/workout-plans`, `GET /:id`, `POST`, `PUT /:id`, `DELETE /:id`, `POST /:id/duplicate`, `PATCH /:id/status` | Plan with days (day, focus) and exercises (sets, reps, rest, duration, notes) saved transactionally; duplicate creates Draft copy; status transitions Draft/Active/Completed/Archived; trainer scope enforced (trainer can manage own plans; owner all). |
| FP9 | Yoga schedules | `GET /api/v1/fitness-partner/yoga-classes`, `POST`, `PUT /:id`, `PATCH /:id/status` | Weekly class grid CRUD; fields name, instructor, style, day, startTime, duration, level, capacity, enrolled, location, description, status Scheduled/Ongoing/Completed/Cancelled; enforce enrolled <= capacity; schedule conflict validation. |
| FP10 | Training calendar & sessions | `GET /api/v1/fitness-partner/sessions?from=&to=&type=&trainerId=&status=`, `POST`, `PUT /:id`, `DELETE /:id` | Sessions with type Workout/Yoga/Assessment/Consultation/Group Class, member/trainer, date/time, duration, location, status; validate member/trainer belong to gym; trainer sees own sessions; week grid queries by date range; create/update notifications. |
| FP11 | Attendance | `GET /api/v1/fitness-partner/attendance?date=&memberId=&status=`, `POST`, `PUT /:id` | Record attendance (default today/07:00/Workout if omitted), status Present/Late/Absent/Excused, checkIn/checkOut; unique constraint avoids duplicates per member/date/session; auto notification "Attendance recorded"; compute daily stats/attendance percent. |
| FP12 | Fitness progress | `GET /api/v1/fitness-partner/progress?memberId=&range=30|90|365|all`, `POST` | Record weight, bodyFat%, BMI (computed server-side from member height/weight if available or payload), measurements, attendancePercent, strengthScore, note; list history; compute deltas/latest for dashboard; trainer scope. |
| FP13 | Training history | `GET /api/v1/fitness-partner/training-history?memberId=&trainerId=`, `POST`, `PUT /:id` | Log completed session with exercisesCompleted/total, calories, rating, status, notes; edit; aggregate stats (calories, completion %, avg rating). |
| FP14 | Membership plans | `GET /api/v1/fitness-partner/membership-plans`, `POST`, `PUT /:id`, `PATCH /:id/status` | Owner-only CRUD; price/duration/benefits; toggle Active/Archived; validate price >=0, duration >0. |
| FP15 | Member memberships | `GET /api/v1/fitness-partner/memberships`, `POST`, `PUT /:id`, `DELETE /:id`, `POST /:id/renew` | Owner-only; create membership updates member plan; renew endDate = max(current end, today) + plan months, status Active, paymentStatus Pending, emits Membership notification; list dues/active/outstanding/expiring soon; payment status enums. |
| FP16 | Notifications | `GET /api/v1/fitness-partner/notifications`, `PATCH /:id/read`, `PATCH /read-all` | Routed to Notification service with recipient_type `FITNESS_PARTNER`; filter by type/search. |
| FP17 | Settings | `GET /api/v1/fitness-partner/settings`, `PUT /api/v1/fitness-partner/settings` | Notification preferences, training preferences, privacy toggles (`publicProfile`, `showProgress`, `allowDirectContact`); password change delegates to Auth; reset-demo-data is frontend-only and not a backend endpoint. |
| FP18 | Dashboard aggregation | `GET /api/v1/fitness-partner/dashboard?role=` | Role-aware KPIs: owner total/active members, active trainers, active plans, pending payments; trainer assigned members, sessions today, my active plans, needs-attention count; weekly attendance by day `{day,present,late}`; upcoming sessions; members with attendance <70; today's schedule; dues (owner); recent notifications. Uses SQL aggregates + role scope. |

#### Admin Fitness Partner Governance (raw JSON)

| ID | Feature / Function | Endpoint(s) | Behaviour |
|---|---|---|---|
| AF1 | List/detail fitness partners | `GET /api/v1/admin/fitness-partners`, `GET /:id` | Raw JSON paginated `ServiceProvider` with kind FITNESS_PARTNER, gym/business name, specialty, verification documents, status history, notes. |
| AF2 | Status & documents | `PATCH /api/v1/admin/fitness-partners/:id/status`, `PATCH /:id/documents/:documentId/verify`, `PATCH /:id/notes` | Same transitions as doctor/nutritionist: approve/reject/suspend/reinstate with reason, document verify toggle, internal notes, status history, audit, notification. |

**Role scoping rule**:
- `GYM_OWNER`: all gym data, owner-only endpoints (gym profile, trainers, membership plans, memberships).
- `FITNESS_TRAINER`: scoped to members/sessions/plans/progress where `linkedTrainerId` matches; cannot access owner-only endpoints (403).
- All queries include `gym_id`/trainer scope from authenticated context; never accept client `gymId` without verifying membership.

---

### 7.2 Module 3B - Marketplace Service (`backend/services/marketplace`, port `3007`)

| ID | Feature / Function | Endpoint(s) | Behaviour |
|---|---|---|---|
| MK1 | Categories (public) | `GET /api/v1/marketplace/categories` | List active categories with id/name/slug/description/icon/product count; public. |
| MK2 | Product catalog | `GET /api/v1/marketplace/products?categoryId=&search=&sort=&page=&limit=` | Public; only active products; filters category/search; sort price/rating/newest; pagination; return Product shape incl. stockQuantity, isAvailable, doshaRecommendation, ingredients, origin, price. |
| MK3 | Product detail | `GET /api/v1/marketplace/products/:id` | Public; active product detail with stock, rating, farmer, harvest date, dosha tags. |
| MK4 | Wishlist | `GET /api/v1/marketplace/wishlist`, `POST /api/v1/marketplace/wishlist/:productId`, `DELETE /api/v1/marketplace/wishlist/:productId` | Auth user; add/remove/list with unique `(user_id, product_id)`; verify product exists/active. |
| MK5 | Cart | `GET /api/v1/marketplace/cart`, `PUT /api/v1/marketplace/cart` | Auth user; upsert single cart row per user with items JSONB; validate each item product id/quantity >=1 against products and stock; return cart items with product snapshots; used by checkout. |
| MK6 | Admin product list/detail | `GET /api/v1/admin/marketplace/products?search=&category=&status=&page=&limit=`, `GET /:id` | Raw JSON paginated `AdminProduct`; include stock status derived (`IN_STOCK`, `LOW_STOCK`, `OUT_OF_STOCK`, `DRAFT` based on stock/is_active). |
| MK7 | Admin product CRUD | `POST /api/v1/admin/marketplace/products`, `PUT /:id`, `DELETE /:id` | Create/update/soft-delete product; validate SKU uniqueness, price >=0, stock >=0, category exists; audit `PRODUCT_CREATE|UPDATE|DELETE`; deleting product with order items should soft-delete/deactivate, not break FKs. |
| MK8 | Admin categories | `GET/POST /api/v1/admin/categories`, `PUT/DELETE /:id`, `PATCH /:id/status` | Add/edit category, toggle ACTIVE/HIDDEN, display order, icon, parent; prevent deleting category with products (or archive). |
| MK9 | Seller provider governance | `GET /api/v1/admin/sellers`, `GET /:id`, `PATCH /:id/status`, `PATCH /:id/documents/:docId/verify`, `PATCH /:id/notes` | Raw JSON paginated `ServiceProvider` kind SELLER; documents/status history/notes; transitions/audit/notification same governance rules. |
| MK10 | Internal stock APIs | `GET /internal/marketplace/products/:id/stock`, `POST /internal/marketplace/products/reserve` | Service-token endpoints consumed by Orders service for stock validation/decrement within checkout transaction context (or Orders directly locks products table in shared DB transaction; document chosen approach). |

---

### 7.3 Module 3C - Orders Service (`backend/services/orders`, port `3008`)

| ID | Feature / Function | Endpoint(s) | Behaviour |
|---|---|---|---|
| OR1 | Checkout | `POST /api/v1/orders/checkout` | Auth user. Body `{ items, deliveryAddressId, paymentMethod, idempotencyKey? }`. Transaction: `BEGIN`; lock product rows `SELECT ... FOR UPDATE`; validate all items active and stock >= quantity; compute subtotal, discount (₹50 rule matching frontend if applicable), delivery fee (₹0 if subtotal > ₹1000 else ₹40), tax if defined, final amount; decrement stock; insert `orders` with generated unique order number `NV-<year>-<sequence>`; insert `order_items` snapshots; insert `payments`; insert initial `tracking_events` milestone `CONFIRMED`; clear user cart; `COMMIT`. On any failure `ROLLBACK` and return 409/400. Return Order shape mapped to user frontend strings. |
| OR2 | My orders | `GET /api/v1/orders/my-orders` | List user's orders newest first; include items, delivery address, totals, payment method/status, order status, trackingTimeline, estimatedDeliveryDate. |
| OR3 | Order detail | `GET /api/v1/orders/:id` | Owner (or admin via admin route); return full order with items/payment/tracking. |
| OR4 | Tracking timeline | `GET /api/v1/orders/:id/tracking` | Owner; return ordered tracking events mapped to user milestones (`Order Placed`, `Quality Verified`, `Dispatched from Farm Hub`, `Out for Delivery`, `Delivered`) with completed flags. |
| OR5 | User cancel order | `POST /api/v1/orders/:id/cancel` | Allowed only before DISPATCHED; set CANCELLED, restore stock in transaction, refund payment status if paid (mock/refund record), add tracking event, notify user; audit. |
| OA1 | Admin orders list/detail | `GET /api/v1/admin/orders?limit=&status=&paymentStatus=&search=&page=`, `GET /:id` | Raw JSON paginated `AdminOrder` with customer snapshot, items, totals, status/payment, shipping address, tracking number/carrier, timeline. |
| OA2 | Admin order status update | `PATCH /api/v1/admin/orders/:id/status` | Body `{ status, carrier?, trackingNumber?, note? }`; enforce transition graph; update order fields; append tracking event at matching milestone with timestamp/location/notes; notify user; audit `ORDER_STATUS_UPDATE`; on DELIVERED/CANCELLED update downstream stats. |
| OA3 | Admin refund | `POST /api/v1/admin/orders/:id/refund` | Mark payment REFUNDED, order status CANCELLED or REFUNDED per policy, restore stock if not delivered, audit `ORDER_REFUND_PROCESSED`, notify user. |
| OA4 | Delivery partner governance | `GET /api/v1/admin/delivery-partners`, `GET /:id`, `PATCH /:id/status`, `PATCH /:id/documents/:docId/verify`, `PATCH /:id/notes` | Raw JSON paginated `ServiceProvider` kind DELIVERY_PARTNER with vehicleType/serviceZones/rating/status/history/docs; transitions/audit/notification. |
| OA5 | Order number generator | Internal function / DB sequence | `order_number_seq` sequence or counter per year; build `NV-YYYY-#####`; unique constraint ensures no duplicate under concurrency. |

**Concurrency & idempotency**:
- Use PostgreSQL transaction with row locks for stock and cart.
- Unique index on `(user_id, idempotency_key)` for checkout replay protection if key supplied.
- Payment gateway is an adapter interface; in dev use `MockPaymentAdapter`; production adapter uses provider HTTP API (software only). Do not pretend payment is captured without provider confirmation in production; mark statuses accordingly.
- Stock decrement and restore must be atomic with order status changes.

---

### 7.4 Member 3 Database Tasks (production detail)

Create `database/migrations/003_fitness_and_commerce.sql`:

**Fitness**
- `fitness_logs`: `id`, `user_id` FK, `routine_name`, `routine_type`, `duration_minutes` check >0, `calories_burned`, `perceived_exertion` check 1-5, `notes`, `completed_at`, `created_at`.
- `yoga_asanas`, `workouts`: seeded reference tables with JSONB steps/asanas; indexes on category/difficulty.
- `fitness_partner_profiles`: `user_id` unique FK, role, profile fields, linked_trainer_id, JSON availability/privacy, verification fields, timestamps; status check.
- `fitness_partner_documents`, `fitness_partner_status_history`.
- `gyms`: owner_profile_id FK, details, JSONB/TEXT[] arrays, verification fields, timestamps; unique gym per owner if required.
- `gym_documents`.
- `fitness_trainers`: FK gym, details, status; index gym+status.
- `fitness_members`: FK gym, reference_id unique per gym (or globally unique), member details, assigned_trainer FK, membership_plan FK nullable, status; indexes gym+status, assigned_trainer.
- `exercises`: FK gym nullable (null = global seeded), `is_custom`, `created_by`; index gym/category.
- `workout_plans`, `workout_plan_days`, `workout_plan_exercises`: FKs cascade, display_order, status check, indexes member/trainer/status.
- `yoga_classes`: FK gym, schedule fields, check `enrolled <= capacity`, status; index gym+day.
- `fitness_sessions`: FK gym, member/trainer nullable, session fields, status; indexes gym+date, trainer+date, member+date.
- `membership_plans`, `member_memberships`: FKs, payment_status, status checks; indexes gym/status, member, end_date.
- `attendance_records`: FK gym/member, date/check-in/out/session_type/status; unique `(member_id, attendance_date, session_type)`; indexes gym+date, member+date.
- `fitness_progress_records`: FK gym/member, metrics numeric checks, recorded_at; index member+record_date.
- `training_history`: FK gym/member/trainer, session metrics/rating; index member+date.

**Commerce**
- `product_categories`: `id`, name unique, slug unique, description, icon, parent_category_id nullable, status CHECK ACTIVE/HIDDEN, display_order, created_at, updated_at.
- `products`: `id`, category_id FK, name/title, sanskrit_name, sku unique, description, price numeric check >=0, discount_price check, stock int check >=0, unit, origin_region, farmer_name, is_organic_certified, dosha_tags TEXT[], ingredients TEXT[], rating numeric, review_count, sales_count, image_url, harvest_date, is_active, created_at, updated_at; index category+is_active, name ILIKE/trigram, price.
- `wishlists`: unique `(user_id, product_id)`.
- `carts`: `user_id` unique, items JSONB default `[]`, updated_at.
- `sellers`, `seller_documents`: provider fields, commission_pct check 0-100, documents, status, timestamps.
- `orders`: `id`, order_number unique, user_id FK, delivery_address_id FK, subtotal, tax_amount, delivery_fee, total_amount, discount_amount, final_amount, payment_method, payment_status, order_status, tracking_number, carrier, estimated_delivery_date, notes, idempotency_key, created_at, updated_at; index user+created_at, status+created_at, order_number; unique `(user_id, idempotency_key)` where not null.
- `order_items`: order_id FK cascade, product_id FK restrict, product_title snapshot, product_image snapshot, unit, quantity check >0, unit_price, subtotal; index order_id, product_id.
- `payments`: order_id unique FK, transaction_reference unique, payment_gateway, payment_method, amount, currency, status, paid_at, refund fields, created_at.
- `tracking_events`: order_id FK cascade, milestone canonical, location, notes, event_time, completed; index order_id+event_time.
- `delivery_partners`, `delivery_partner_documents`.

**Checkout transaction implementation**:
```typescript
const client = await pool.connect();
try {
  await client.query('BEGIN');
  // 1. Lock products: SELECT id, price, stock_quantity FROM products WHERE id = ANY($1) FOR UPDATE
  // 2. Validate stock for every item; return 409 if insufficient
  // 3. Compute totals server-side (never trust client prices)
  // 4. UPDATE products SET stock_quantity = stock_quantity - $qty
  // 5. INSERT orders ... RETURNING id
  // 6. INSERT order_items snapshots
  // 7. INSERT payments
  // 8. INSERT tracking_events initial milestone
  // 9. Clear cart items
  await client.query('COMMIT');
} catch (e) {
  await client.query('ROLLBACK');
  throw e;
} finally {
  client.release();
}
```

---

### 7.5 Member 3 Step-by-Step "How to Do"

1. Scaffold `fitness`, `marketplace`, `orders` services with shared bootstrap/middleware; `/health`.
2. Write `003_fitness_and_commerce.sql`; apply/test; seed reference data (asanas, workouts, exercises, categories, products, demo gym/members/plans/products/orders).
3. **Marketplace first (no cross-service dependency for user browsing)**:
   - category/product public read + admin CRUD;
   - cart/wishlist with validation;
   - seller governance.
4. **Orders**:
   - implement checkout transaction + stock locking + idempotency + order number sequence;
   - my orders/detail/tracking/cancel;
   - admin order list/status/refund/delivery governance;
   - implement status/timeline mapping serializers for user vs admin.
5. **Fitness partner**:
   - partner profile/registration/verification/gym;
   - role guards (owner vs trainer) and data scope helpers;
   - trainers/members/exercises/workout plans/yoga classes/sessions;
   - attendance/progress/training history/memberships;
   - dashboard aggregation queries;
   - user fitness APIs; admin fitness partner governance.
6. **Cross-service integration**:
   - call Auth internal endpoint on partner registration if creating login;
   - emit audit events to Analytics; create notifications via Notification internal API for assignment, attendance, membership renew, session changes, etc.;
   - expose read views or direct read-only SQL for Analytics (Member 4 owns views).
7. **Tests**:
   - checkout concurrency test (two simultaneous checkouts for last stock -> one succeeds, one 409);
   - stock restore on cancel/refund;
   - role-scoped trainer cannot see other trainer's members;
   - membership renewal date math;
   - attendance uniqueness;
   - product/admin CRUD + audit.
8. **Handoff**: publish endpoint map, canonical status mapping, dashboard aggregation SQL outputs to Member 1/4.

### 7.6 Member 3 Acceptance Criteria

- User can browse workouts/asanas, log workouts, view streak; marketplace categories/products, wishlist, persistent cart; checkout atomically creates order/items/payment/tracking event, prevents overselling, appears in my orders/tracking.
- Yoga & Fitness dashboard fully functional for owner and trainer roles: registration/verification, gym profile, trainers, members, exercises, workout plans, yoga classes, sessions/calendar, attendance, progress, training history, membership plans/memberships/renewals, notifications/settings, role-scoped dashboard KPIs/charts.
- Admin can manage fitness partners, sellers, delivery partners, products, categories, orders, refunds, tracking/status transitions with audit and notifications.
- All raw Admin responses match admin frontend types; user responses match user envelope shapes.
- Migration and seeds succeed; concurrency and role-scope tests pass.

---

## 8. Member 4 - Notifications, Content, Analytics, Audit, Monitoring & Platform Settings

**Role title**: Platform Operations & Observability Engineer
**Git branch**: `feat/member4-admin-ops`
**Owned paths**:
- `backend/services/notification/` (port `3010`)
- `backend/services/analytics/` (port `3011`; also serves audit, monitoring, settings, content, admin auth/dashboard governance endpoints if not routed to Member 1)
- `database/migrations/004_platform_ops.sql`

**Ports**: `3010`, `3011`

**Owned tables**: `notifications`, `notification_preferences`, `notification_campaigns`, `announcements`, `faqs`, `banners`, `fluid_themes`, `audit_logs`, `audit_retention_policy`, `system_settings`, `maintenance_settings`, `service_health_checks`, `activity_events`, `security_policies`

> Admin auth endpoints (`/admin/auth/*`), administrators/roles, users, analytics, audit, monitoring, content, notifications, settings are owned by Member 4 for the Admin Dashboard backend (gateway routes for `/api/v1/admin` go to Member 4 unless delegated to Member 1). Member 1 owns the shared DB/auth primitives and Admin auth middleware; Member 4 owns the admin-facing operational endpoints and settings/content tables.

---

### 8.1 Module 4A - Notification & Content Service (`backend/services/notification`, port `3010`)

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| NT1 | Service health | `GET /health` | Checks DB and provider config; returns status/uptime/version. | — |
| NT2 | Internal notification creation | `POST /internal/notifications` | Service-token protected; body `{ recipientType: USER|DOCTOR|NUTRITIONIST|FITNESS_PARTNER|ADMIN, recipientId, type, title, message, link?, category?, priority?, metadata? }`; validate recipient exists via DB; insert notification; honor user notification_preferences (except critical/security types); emit activity event; return id. Used by all other services. | `notifications`, `notification_preferences` |
| NT3 | User notifications | `GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`, `PATCH /api/v1/notifications/read-all`, `DELETE /api/v1/notifications/:id` | Authenticated user; list newest first with unread count/pagination; mark read/all read/delete (soft_delete flag or delete) verify ownership. | `notifications` |
| NT4 | Provider notifications | `GET /api/v1/{doctor|nutritionist|fitness-partner}/notifications`, `PATCH /:id/read`, `PATCH /read-all` | Delegate to notification service via gateway/internal middleware using recipient type from path; verify ownership. (Implemented as shared router here; gateway maps path or Member 2/3 forward via internal call.) | `notifications` |
| NT5 | Notification preferences | `GET/PUT /api/v1/notifications/preferences` | Per-user/provider boolean flags per category and channel; upsert. | `notification_preferences` |
| NT6 | Admin notifications list | `GET /api/v1/admin/notifications?type=&channel=&page=&limit=` | Raw JSON paginated broadcast/push/email/sms records with stats (sent, delivered, failed, readRate), status; filters. | `notification_campaigns`, `notifications` |
| NT7 | Admin send/broadcast | `POST /api/v1/admin/notifications/broadcast` | Body `{ title, message, type/audience (All Users, Doctors, Nutritionists, Trainers, Farmers, Delivery, Selected Users), channels: Push|Email|SMS (mock/sandbox adapters in dev), link?, scheduleAt? }`; create campaign + per-recipient rows in transaction/batch; if scheduled, status SCHEDULED; else SENT; dispatch through adapter interface; audit `NOTIFICATION_BROADCAST`. | `notification_campaigns`, `notifications` |
| NT8 | Broadcast detail/delete | `GET /api/v1/admin/notifications/:id`, `DELETE /api/v1/admin/notifications/:id` | Detail with stats/recipients sample; delete/cancel scheduled. | `notification_campaigns` |
| CN1 | Banner public read | `GET /api/v1/content/banners` | Active banners ordered by display order for user app. | `banners` |
| CN2 | FAQ public read | `GET /api/v1/content/faqs?audience=` | Active FAQs filtered by audience/category ordered. | `faqs` |
| CN3 | Announcement public read | `GET /api/v1/content/announcements` | Active, in date range, published. | `announcements` |
| CN4 | Admin banners CRUD | `GET/POST /api/v1/admin/content/banners`, `PUT/PATCH/DELETE /:id` | Raw JSON list/pagination; create/update/activate/deactivate/delete; validate title/image/url/position/date range; audit `CONTENT_PUBLISH` on publish. | `banners` |
| CN5 | Admin FAQs CRUD | `GET/POST /api/v1/admin/content/faqs`, `PUT/DELETE /:id` | Categories, question/answer, audience, order, publish flag; audit on publish. | `faqs` |
| CN6 | Admin announcements CRUD | `GET/POST /api/v1/admin/content/announcements`, `PUT/DELETE /:id` | Title, body, audience, priority, startsAt/endsAt, publish flag; audit. | `announcements` |

**Notification adapter design**:
- Define `NotificationChannel` interface (`send(recipient, payload)`); dev uses in-app + logger adapters; email/SMS/push adapters selected via env and disabled/no-op when credentials absent; never throw when optional channels unconfigured (log + mark skipped).
- Notification types: `APPOINTMENT`, `PRESCRIPTION`, `DIET_PLAN`, `ORDER`, `MEMBERSHIP`, `SESSION`, `ASSIGNMENT`, `ATTENDANCE`, `SYSTEM`, `BROADCAST`, `PAYMENT`.

---

### 8.2 Module 4B - Analytics, Audit, Monitoring, Settings & Admin Governance (`backend/services/analytics`, port `3011`)

#### Admin auth & governance (raw JSON responses; exact admin frontend contract)

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| AA1 | Admin login | `POST /api/v1/admin/auth/login` | Validate email/password (bcrypt/argon2) against `users` where role ADMIN or `administrators`; reject inactive/suspended; issue JWT with admin id/role/permissions, jti; insert `sessions`; return RAW `{ token, admin }` (includes `issueDate`? match type). Rate-limit failures; audit login. Demo admin seeded from `seed.sql` (`Admin@Nutri2026`). | `users`, `administrators`, `sessions`, `admin_sessions`, `login_attempts` |
| AA2 | Current admin | `GET /api/v1/admin/auth/me` | Verify token; return RAW admin profile with permissions. | `administrators` |
| AA3 | Logout | `POST /api/v1/admin/auth/logout` | Revoke session/jti; return `{ success:true }`. | `sessions` |
| AA4 | Sessions list / change password | `GET /api/v1/admin/auth/sessions`, `POST /api/v1/admin/auth/change-password` | List active admin sessions (device/IP/lastActive, current flag); revoke others optional; change password verifying current, validate strength, update hash, revoke other sessions, audit `ADMIN_PASSWORD_CHANGE`. | `admin_sessions`, `administrators` |
| AA5 | Administrators | `GET /api/v1/admin/administrators`, `POST /api/v1/admin/administrators/invite`, `PATCH /:id/status`, `DELETE /:id` | List admins with role/status/lastLogin; invite creates user/administrator with temp credential/invite token, role, send email via Notification adapter, audit `ADMIN_INVITE`; cannot delete/demote last active super admin or self; status ACTIVE/SUSPENDED/INVITED. | `administrators`, `users` |
| AA6 | Roles & permissions | `GET /api/v1/admin/roles`, `POST/PUT /api/v1/admin/roles/:id`, `PATCH /:id/permissions` | Role definitions `{ id, name, label, permissions: string[], userCount, isSystem }`; system roles immutable name; update permissions, propagate to active admin tokens via permission check reading DB/role cache, audit `ROLE_PERMISSIONS_UPDATE`. | `roles`, `role_permissions` |
| AA7 | Users management | `GET /api/v1/admin/users?search=&role=&status=&page=&limit=`, `GET /api/v1/admin/users/:id`, `PATCH /api/v1/admin/users/:id/status`, `DELETE /api/v1/admin/users/:id` | Raw JSON paginated users with role/status/joined/lastActive; status ACTIVE/SUSPENDED; deletion review (soft delete/anonymize if orders/medical records exist, never hard delete PHI without policy); block self-suspend/last admin; audit `USER_STATUS_CHANGE`, `USER_DELETION_REVIEW`; revoke sessions on suspend. | `users`, `audit_logs` |
| AA8 | Dashboard metrics | `GET /api/v1/admin/dashboard/metrics` | Raw JSON object matching admin dashboard store: totalPatients, activePatients, totalDoctors, pendingDoctorApprovals, totalOrders, pendingOrders, totalRevenue, monthlyGrowth, activePartners, totalNutritionists, etc. Compute via SQL `COUNT/SUM` over Operational tables; cache 60s optional. | Aggregates |
| AA9 | Registration trends | `GET /api/v1/admin/dashboard/registration-trends?period=7d|30d|6m` | Time-series array `{ label/date, users, doctors, nutritionists, partners }`; date_trunc grouping; no gaps (zero-fill buckets). | `users` |
| AA10 | Revenue trends | `GET /api/v1/admin/dashboard/revenue-trends?period=` | Time-series revenue from orders/payments and memberships; `{ label/date, revenue, orders }`; zero-fill. | `orders`, `payments`, `member_memberships` |
| AA11 | Analytics summary & export | `GET /api/v1/admin/analytics/summary?range=`, `GET /api/v1/admin/analytics/export?format=csv|xlsx&range=` | Summary KPIs with comparisons; export streams CSV/JSON-safe or XLSX (library existing or CSV) with filename/content-type; audit export. | Aggregates |

#### Audit logs

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| AU1 | Internal audit write | `POST /internal/analytics/audit-logs` | Service-token endpoint; body `{ actorId, actorRole, action, targetType, targetId, description, metadata, ip, userAgent }`; append-only insert; used by all services for admin/mutation events. | `audit_logs` |
| AU2 | Admin audit list | `GET /api/v1/admin/audit-logs?search=&action=&actor=&dateFrom=&dateTo=&page=&limit=` | Raw JSON paginated audit entries newest first; search across actor/action/target/description; return `{ id, timestamp, actorId, actorName, actorRole, action, targetType, targetId, description, ipAddress, metadata }`. | `audit_logs` |
| AU3 | Activity events internal | `POST /internal/analytics/activity-events` | Service-token lightweight activity event ingestion (logins, page-level analytics hooks generated by backend actions, order placed, appointment booked, etc.) for dashboard trend widgets; validate event type; no raw PHI payload. | `activity_events` |

**Audit action names required**:
`USER_STATUS_CHANGE`, `USER_DELETION_REVIEW`, `ADMIN_INVITE`, `ROLE_PERMISSIONS_UPDATE`, `PRODUCT_CREATE`, `PRODUCT_UPDATE`, `PRODUCT_DELETE`, `ORDER_STATUS_UPDATE`, `ORDER_REFUND_PROCESSED`, `NOTIFICATION_BROADCAST`, `CONTENT_PUBLISH`, `MAINTENANCE_TOGGLE`, `SECURITY_POLICY_UPDATE`, `ADMIN_PASSWORD_CHANGE`, `PROVIDER_STATUS_CHANGE`, `PROVIDER_DOCUMENT_VERIFY`.

#### Monitoring

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| MO1 | Service statuses | `GET /api/v1/admin/monitoring/services` | Raw JSON list `{ serviceId, name, port, status: HEALTHY|DEGRADED|DOWN, responseTimeMs, uptime, version, lastChecked }`; poll each service `/health` on interval (30s) with short timeout, persist snapshots in `service_health_checks` (retention trim), status DEGRADED if latency > threshold or DB check failing. | `service_health_checks` |
| MO2 | Database monitoring | `GET /api/v1/admin/monitoring/database` | Query `pg_stat_activity` (connections active/idle), `pg_database_size`, slow query metrics if `pg_stat_statements` available; return connections used/max, size, avg latency, status. | Postgres stats |
| MO3 | Ping service | `POST /api/v1/admin/monitoring/ping/:serviceId` | Trigger immediate health check for serviceId; validate known service map from env/gateway config; return result; audit optional. | `service_health_checks` |
| MO4 | Internal health ping registry | internal `/health` on all services | Each service exposes `{ status, service, version, uptime, database }`; standardize response contract in Section 9. | — |

#### Settings, maintenance, personalization

| ID | Feature / Function | Endpoint(s) | Behaviour | Tables |
|---|---|---|---|---|
| ST1 | General settings | `GET/PUT /api/v1/admin/settings` | Site name, logo, contact email/phone/address, support email, default language, timezone, currency, maintenanceMode snapshot, feature flags JSONB; partial update support; audit toggle actions. | `system_settings` |
| ST2 | Maintenance mode | `GET/PATCH /api/v1/admin/settings/maintenance` | Toggle `enabled`, message, scheduled start/end, allowed roles (admin bypass); persist maintenance_settings; gateway reads cached maintenance state or middleware checks; audit `MAINTENANCE_TOGGLE`. | `maintenance_settings` |
| ST3 | Fluid themes | `GET /api/v1/admin/settings/fluid-themes`, `PUT/PATCH /:id` or bulk | Manage theme presets (name, colors, fluid config, isDefault/active); return list matching admin theme UI; validate hex colors; audit optional. | `fluid_themes` |
| ST4 | Security policies | `GET/PUT /api/v1/admin/settings/security` | Password min length/complexity, max login attempts, lockout duration, session timeout, JWT/cookie flags, MFA toggle (stored policy; enforce where implemented); audit `SECURITY_POLICY_UPDATE`. | `security_policies` |
| ST5 | Notification settings | `GET/PUT /api/v1/admin/settings/notifications` | Default admin alert channel toggles, broadcast sender identity, quiet hours; persisted in system_settings JSONB or dedicated columns. | `system_settings` |

**Maintenance gateway enforcement**:
- Middleware checks maintenance mode for non-admin routes; returns 503 `{ success:false, error:{ code:'MAINTENANCE_MODE', message } }`; admin auth always bypasses; keep check cached (e.g., 10s) to avoid DB hit per request.

---

### 8.3 Member 4 Database Tasks (production detail)

Create `database/migrations/004_platform_ops.sql`:

- `notifications`: `id`, `recipient_type` CHECK (...), `recipient_id`, `type`, `title`, `message`, `link`, `category`, `priority`, `is_read`, `read_at`, `deleted_at`, `metadata JSONB`, `created_at`; indexes `(recipient_type, recipient_id, created_at DESC)`, `(recipient_type, recipient_id, is_read)`.
- `notification_preferences`: `user_id` PK (or recipient_type+id), JSONB/flags per category; default row created on first read.
- `notification_campaigns`: `id`, `title`, `message`, `audience`, `channels TEXT[]`, `status` SCHEDULED/SENDING/SENT/FAILED/CANCELLED, `scheduled_at`, `sent_at`, `created_by`, `stats JSONB` (sent, delivered, failed, readRate), `created_at`.
- `announcements`: title, body, audience TEXT[], priority, starts_at, ends_at, is_published, created_by, timestamps.
- `faqs`: category, question, answer, audience TEXT[], display_order, is_published, created_at, updated_at.
- `banners`: title, image_url, link_url, position, display_order, is_active, starts_at, ends_at, created_by, timestamps.
- `fluid_themes`: name unique, description, colors JSONB, fluid_config JSONB, is_active, is_default, created_by, timestamps.
- `audit_logs`: `id`, `timestamp` default now(), `actor_id`, `actor_role`, `action`, `target_type`, `target_id`, `description`, `metadata JSONB`, `ip_address`, `user_agent`; append-only: revoke UPDATE/DELETE or trigger raising exception on update/delete; indexes `(timestamp DESC)`, `(action)`, `(actor_id)`, GIN/trigram on description optional.
- `audit_retention_policy`: `id`, `retention_days`, `archive_before_days`, `updated_by`, `updated_at`; optional scheduled archival.
- `activity_events`: `event_type`, `actor_id`, `actor_role`, `entity_type`, `entity_id`, `metadata JSONB`, `created_at`; index `(event_type, created_at)`, `(actor_id, created_at)`.
- `system_settings`: `key` unique, `value JSONB`, `updated_by`, `updated_at`; seed defaults.
- `maintenance_settings`: singleton row with `enabled`, `message`, `starts_at`, `ends_at`, `allowed_roles TEXT[]`, `updated_by`, `updated_at`.
- `service_health_checks`: `service_id`, `status`, `response_time_ms`, `details JSONB`, `checked_at`; index `(service_id, checked_at DESC)`; retention cleanup (e.g., delete older than 7 days in poller).
- `security_policies`: singleton/default row with password policy, lockout, session settings, mfa_enabled, updated_by, updated_at.
- `roles` + `role_permissions` only if not already in membership `001`; coordinate with Member 1 - if `001` already creates `roles`/`administrators`, add only missing columns/tables here and document ownership in migration comments.
- Seed: default roles/permissions, system settings, fluid themes matching frontend presets, sample content/banners/faqs, maintenance disabled, default security policy.

**Optional older auth tables** (if already in `001`, do not duplicate): `admin_sessions`, `login_attempts`, `refresh_tokens`, `password_resets` are owned by Member 1's auth migration.

---

### 8.4 Member 4 Step-by-Step "How to Do"

1. Scaffold notification (`3010`) and analytics (`3011`) services with shared bootstrap/middleware; `/health`; internal service-token guard.
2. Write `004_platform_ops.sql`; coordinate with Member 1 on any admin/auth table overlap; apply/test idempotently; seed data.
3. **Notification service**:
   - internal create endpoint + preference filter;
   - user/provider list/read/read-all/delete endpoints;
   - channel adapter interface + dev adapters;
   - admin broadcast (audience resolution, batching/transactions, stats) and list/detail;
   - content public/admin CRUD.
4. **Analytics service**:
   - admin auth login/me/logout/sessions/change-password with exact raw JSON shape; rate limiting; session/jti revocation; seeded admin account;
   - administrators/roles/users governance with last-admin protections and audit events;
   - audit internal ingest + append-only enforcement + admin query;
   - activity events ingest + query/aggregation if needed;
   - dashboard metrics/registration trends/revenue trends/analytics summary/export using SQL over operational tables;
   - monitoring poller (node-cron/interval) + endpoints + ping;
   - settings/maintenance/fluid themes/security policies with validation, caching of maintenance mode, audit.
5. **Integration**:
   - ensure all services call notification internal endpoint and audit internal endpoint;
   - provide gateway config for `/api/v1/admin/*` and `/api/v1/admin/auth/*` raw responses; maintenance middleware contract;
   - publish raw admin response shapes to Member 1 so gateway does not wrap them.
6. **Tests**:
   - audit append-only rejects update/delete;
   - last admin cannot be suspended/deleted;
   - broadcast creates campaign + notifications honoring preferences;
   - trends zero-fill and revenue math;
   - monitoring poller transitions DOWN after failed health/ping;
   - maintenance toggles enforcement and admin bypass;
   - settings validation and audit entries.
7. **Handoff**: environment variables, service registry map for monitoring, adapter config, seeded admin credentials documented in seed README/comments.

### 8.5 Member 4 Acceptance Criteria

- Admin can log in with seeded admin, view sessions, change password, manage administrators/roles/users with raw JSON shapes matching admin frontend services.
- Admin dashboard metrics/trends/analytics/export return accurate data; audit logs recorded for all listed action names and queryable with filters.
- Admin can send broadcasts and manage banners/FAQs/announcements; public content endpoints serve active items.
- Monitoring shows status/latency for every service and DB stats; ping triggers immediate check; health history persisted.
- Settings, maintenance mode, fluid themes, security policies persisted and enforced/cached appropriately.
- Notifications delivered to user/doctor/nutritionist/trainer portals; preferences respected.
- Migration `004` and seeds apply cleanly without duplicating Member 1 tables.

---

## 9. Cross-Member Contracts (must be agreed in Phase 0)

### 9.1 Response envelope rules

| Consumer | Envelope |
|---|---|
| User portal (`/api/v1/*` non-admin) | `{ "success": true, "data": <payload>, "meta"?: { "page", "limit", "total", "totalPages" } }`; errors `{ "success": false, "error": { "code", "message", "details"? } }` |
| Doctor / Nutritionist / Trainer portals | Same envelope as User portal (frontend reads via service wrappers; keep consistent `{ success, data }`). |
| Admin portal (`/api/v1/admin/*`) | **RAW JSON, no envelope**: login returns `{ "token", "admin" }`; lists return `{ "data": [...], "total", "page", "pageSize", "totalPages" }`; single resources return object directly; mutations return updated object or `{ "success": true }` as frontend expects. Gateway MUST bypass envelope middleware for `/api/v1/admin/*`. |
| Errors (admin) | `{ "message": "...", "errors"?: { field: [msg] } }` with proper HTTP status (400/401/403/404/409/422/500). |

### 9.2 Auth headers and gateway context

- Incoming: `Authorization: Bearer <JWT>` (portal-specific token audience: `user`, `provider`, `admin`), `x-request-id` optional (gateway generates if missing and returns it).
- Gateway validates JWT via Auth service/introspection, then forwards headers to downstream services:
  - `x-user-id`
  - `x-user-role` (canonical DB role: `USER`, `ADMIN`, `DOCTOR`, `NUTRITIONIST`, `FITNESS_PARTNER`, `FARMER`, `DELIVERY`)
  - `x-portal` (`user`, `doctor`, `nutritionist`, `trainer`, `admin`)
  - `x-permissions` (comma-separated or compact JSON for admins/providers)
  - `x-request-id`
- Internal-only calls: header `x-internal-service-token` (shared secret from env; constant-time compare); never expose internal endpoints through gateway (block `/internal/*` at gateway).
- Role mapping note: frontend role `Trainer` == DB/API `FITNESS_PARTNER`.

### 9.3 Standard health contract

Every service `GET /health` returns:
```json
{ "status": "ok", "service": "<name>", "version": "1.0.0", "uptimeSeconds": 123, "database": "up" }
```
HTTP 200 for `ok`/`degraded`, 503 for `down`. Monitoring poller records responseTimeMs.

### 9.4 Internal endpoints registry

| Caller | Endpoint | Purpose |
|---|---|---|
| Any service / Admin invite / Partner register | `POST http://localhost:3001/internal/auth/accounts` | Create login account/user for provider/admin invite; body `{ email, phone?, fullName, role, portal, tempPassword? }`; returns `{ userId, role }`. |
| Any service | `POST http://localhost:3010/internal/notifications` | Create in-app notification (see NT2). |
| Any service | `POST http://localhost:3011/internal/analytics/audit-logs` | Append audit log (see AU1). |
| Any service | `POST http://localhost:3011/internal/analytics/activity-events` | Append activity event. |
| Doctor / Nutritionist services | `GET http://localhost:3005/internal/medical/reports?patientId=&providerType=&providerId=` and `GET http://localhost:3005/internal/medical/reports/:id?providerType=&providerId=` | Authorized report metadata/content; checks active grants. |
| AI service / User food search | `GET http://localhost:3012/internal/nutritionist/foods`, `GET http://localhost:3012/internal/nutritionist/recipes` | Food/recipe catalog reads. |
| Doctor service (patient context) | `GET http://localhost:3009/internal/fitness/logs/recent?userId=` | Optional recent activity context (if used by Doctor dashboard). |
| Doctor / Admin dashboards | `GET http://localhost:3006/internal/telemedicine/appointments/upcoming?userId=` | Upcoming appointments summary. |
| Orders service | `GET http://localhost:3007/internal/marketplace/products/:id/stock` and/or shared transaction access | Stock validation/reservation for checkout. |
| Onboarding / Admin assignment | `POST http://localhost:3012/internal/nutritionist/patients/assign` | Assign patient to nutritionist. |
| Trainer assignment helper (optional) | `POST http://localhost:3009/internal/fitness/members/assign` | Assign member to trainer (if orchestrated externally). |
| Analytics polling | `GET http://localhost:<port>/health` on every service | Monitoring health checks. |
| Gateway (maintenance) | `GET http://localhost:3011/internal/platform/maintenance` (or shared cache/DB read) | Maintenance mode snapshot for gateway middleware. |

### 9.5 Enum mapping (canonical DB -> portal)

**Provider verification**
- Canonical: `NOT_SUBMITTED | PENDING | UNDER_REVIEW | APPROVED | REJECTED | ADDITIONAL_DOCUMENTS | SUSPENDED | INACTIVE`.
- Doctor portal: `ADDITIONAL_DOCUMENTS` displays as `ADDITIONAL_DOCUMENTS_REQUIRED`; others same.
- Nutritionist / Fitness partner: same canonical names.
- Admin: `PENDING` (incl. NOT_SUBMITTED/UNDER_REVIEW/ADDITIONAL_DOCUMENTS as queue state), `APPROVED`, `REJECTED`, `SUSPENDED`, `INACTIVE`.

**Appointments**
- Canonical: `PENDING | CONFIRMED | RESCHEDULE_REQUESTED | REJECTED | CANCELLED | COMPLETED | NO_SHOW`.
- User portal: `PENDING`, `RESCHEDULE_REQUESTED`, `REJECTED` -> display `Pending`; `CONFIRMED` -> `Confirmed`; `COMPLETED` -> `Completed`; `CANCELLED`, `NO_SHOW` -> `Cancelled`.
- Provider/Admin: return canonical uppercase (UI maps labels).

**Orders**
- Canonical: `PENDING | CONFIRMED | PROCESSING | SHIPPED | DELIVERED | CANCELLED`.
- User display mapping: `PENDING`/`CONFIRMED` -> `Order Placed`/`Quality Verified` as appropriate; `PROCESSING` -> `Quality Verified`; `SHIPPED` -> `Dispatched from Farm Hub` then `Out for Delivery` per tracking milestone; `DELIVERED` -> `Delivered`; `CANCELLED` -> `Cancelled`.
- Tracking milestones canonical: `CONFIRMED | HARVESTED | PACKED | DISPATCHED | DELIVERED` mapped to those user labels.
- Payment canonical: `PENDING | PAID | REFUNDED | FAILED` -> user display `Pending | Paid | Refunded`.

**Plans / memberships / attendance / roles**
- Nutrition plan statuses: `Draft | Active | Completed | Archived` (exact strings allowed; DB check matches).
- AI plan statuses: `AI Generated | Pending Review | Changes Required | Approved | Rejected | Shared with Patient`.
- Membership payment: `PAID | PENDING | OVERDUE`; membership status: `ACTIVE | EXPIRED | FROZEN | CANCELLED`.
- Attendance: `Present | Late | Absent | Excused`.
- Roles DB: `USER, ADMIN, DOCTOR, NUTRITIONIST, FITNESS_PARTNER, FARMER, DELIVERY`; frontend `Trainer` -> `FITNESS_PARTNER`.

### 9.6 Audit action names (exact)
`USER_STATUS_CHANGE`, `USER_DELETION_REVIEW`, `ADMIN_INVITE`, `ROLE_PERMISSIONS_UPDATE`, `PRODUCT_CREATE`, `PRODUCT_UPDATE`, `PRODUCT_DELETE`, `ORDER_STATUS_UPDATE`, `ORDER_REFUND_PROCESSED`, `NOTIFICATION_BROADCAST`, `CONTENT_PUBLISH`, `MAINTENANCE_TOGGLE`, `SECURITY_POLICY_UPDATE`, `ADMIN_PASSWORD_CHANGE`, `PROVIDER_STATUS_CHANGE`, `PROVIDER_DOCUMENT_VERIFY`.

### 9.7 Gateway routing plan (`backend/gateway/src/index.ts`)

- Keep existing routes; add env-driven or explicit proxy targets:
  - `/api/v1/auth/*`, `/api/v1/users/*` -> 3002 (user service handles user profile endpoints; auth login/register/otp via 3001 or user service as backend contract dictates - align with existing gateway).
  - `/api/v1/admin/*` -> 3011 (analytics/platform service) with envelope-disabled flag; includes `/admin/auth/*`, `/admin/analytics/*`, `/admin/audit-logs`, `/admin/dashboard/*`, `/admin/monitoring/*`, `/admin/notifications/*`, `/admin/content/*`, `/admin/administrators*`, `/admin/roles*`, `/admin/users*`, `/admin/settings*`.
  - `/api/v1/admin/doctors*`, `/api/v1/admin/appointments*` -> 3006.
  - `/api/v1/admin/nutritionists*` -> 3012.
  - `/api/v1/admin/marketplace/*`, `/api/v1/admin/categories*`, `/api/v1/admin/sellers*` -> 3007.
  - `/api/v1/admin/orders*`, `/api/v1/admin/delivery-partners*` -> 3008.
  - `/api/v1/admin/fitness-partners*` -> 3009.
  - `/api/v1/telemedicine/*`, `/api/v1/doctor/*` -> 3006.
  - `/api/v1/nutritionist/*` -> 3012.
  - `/api/v1/ai/*` -> 3003.
  - `/api/v1/medical/*` -> 3005.
  - `/api/v1/fitness/*`, `/api/v1/fitness-partner/*` -> 3009.
  - `/api/v1/marketplace/*` -> 3007.
  - `/api/v1/orders/*` -> 3008.
  - `/api/v1/notifications/*`, `/api/v1/content/*` -> 3010.
- Admin raw-response rule applies only to `/api/v1/admin/*`; all other prefixes use envelope.
- Maintenance middleware: skip `/api/v1/admin/auth/*`, `/health`, and requests with valid admin token; cache maintenance flag (TTL 10s) from DB or analytics internal endpoint.
- CORS: allow `http://localhost:5173`, `5174`, `5176`, `5177`, `5178` + production origins from env; preserve credentials/headers.
- Proxy must stream multipart uploads for medical/verification/document endpoints (do not parse body in gateway).

---

## 10. Integration & Merge Protocol

### 10.1 Branch and PR rules
- Branches: `feat/member1-identity-gateway-user`, `feat/member2-clinical-provider`, `feat/member3-fitness-commerce`, `feat/member4-admin-ops`.
- Each member works only in owned paths; shared files (`backend/shared`, `backend/gateway/src/index.ts`, `database/migrations/001_*`) are Member 1's; others request changes via PR/issue or coordinate in daily sync. Member 4 owns migration `004` and may claim admin tables in a coordination note.
- Every PR includes: migration file, endpoint list, tests, env vars added (update `backend/.env.example`), and contract notes to Section 9 if changed.
- Do not edit frontend files; if a backend response differs from frontend types, fix backend serializer to match frontend.

### 10.2 Phased schedule

| Phase | Goal | Owner(s) | Exit criteria |
|---|---|---|---|
| Phase 0 (1-2 days) | Finalize contracts, env, shared bootstrap/middleware, health contract, internal token, seed/admin account conventions, migration ordering | All (M1 leads) | Section 9 signed off; `001` skeleton + shared package ready; each service scaffold starts with `/health`. |
| Phase 1 (M1 focus) | Gateway, Auth, User dashboard backend, `001` schema/seeds | M1 | User auth/profile + admin gateway routing skeleton works; other members can register placeholder routes in gateway via PR or env table. |
| Phase 2 (parallel) | Clinical (M2), Fitness/Commerce (M3), Platform Ops (M4) migrations + core endpoints | M2, M3, M4 in parallel | Each service passes own acceptance tests against shared DB; internal endpoints available. |
| Phase 3 | Cross-service integration | All | User doctor/nutritionist booking & diet flows; provider dashboards; admin dashboards; notifications/audit working end-to-end; maintenance mode; gateway routes complete. |
| Phase 4 | Hardening & release | All | Section 11 checklist passes; seeds idempotent; no lint/type errors; production env documented. |

Merge order: M1 migration `001` and shared/gateway foundation merge first; M2 `002`, M3 `003`, M4 `004` merge after in numeric order; each subsequent migration rebased on prior migrations. Seed data coordinated by M1 (single `seed.sql` ordering) with member-owned seed sections or per-member seed scripts invoked by main seed.

### 10.3 Shared conventions
- Module format: follow existing backend service style (check `backend/services/ai/src` for tsconfig/package conventions; replicate scaffold style).
- Validation: use existing stack patterns; validate all request bodies/queries with clear 400/422 messages; never trust client prices/statuses/ids/roles.
- Logging: structured logger with request id; no PHI/secrets/passwords/tokens in logs.
- Transactions for multi-table writes; parameterized SQL only.
- Env vars: centralize in `.env.example`: `DATABASE_URL`, `JWT_SECRET`, service ports, `INTERNAL_SERVICE_TOKEN`, `MEDICAL_ENCRYPTION_KEY`, `AI_PROVIDER_*`, SMTP/SMS adapters, CORS origins, frontends URLs.
- Security headers/authz tests on every route: authentication, resource ownership, role scope, admin permission checks.

---

## 11. Production Readiness & End-to-End Verification Checklist

### 11.1 Per-service quality gates
- [ ] TypeScript compiles; lint passes; unit/integration tests pass.
- [ ] `/health` implemented; structured logs; graceful shutdown.
- [ ] All routes validate input; consistent error format; authz enforced.
- [ ] SQL parameterized; indexes for FKs/list filters; migrations applied cleanly from empty DB.
- [ ] No secrets in repo; env documented.
- [ ] Rate limiting on auth/OTP/AI endpoints; upload size/type limits; sanitized filenames.
- [ ] No raw PHI/secrets in logs; medical files encrypted at rest/tamper-evident.

### 11.2 End-to-end user journeys
- [ ] Register/login as User -> view/edit profile, bookmarks/addresses, notifications preferences.
- [ ] User medical report upload -> encrypted stored -> doctor/nutritionist sees metadata; grant -> contents decrypt; revoke -> denied.
- [ ] User AI symptom scan (live + forced fallback), history, sign-language result save/list, AI diet plan generate/current, recipe recommend/save, food search.
- [ ] User doctor directory -> book appointment -> appears in doctor requests -> doctor accept/reschedule/reject/cancel/complete -> consultation + prescription; user sees mapped statuses.
- [ ] User nutritionist directory/plan flow (plans assigned/visible), nutrition logs/progress read as designed.
- [ ] User fitness workouts/asanas/logs/profile streak.
- [ ] User marketplace browse/filter/detail -> wishlist -> cart -> checkout -> my orders/tracking -> cancel before dispatch restores stock.
- [ ] Doctor dashboard complete flow (profile, verification + docs + resubmit, availability, leaves, requests, calendar, patients, authorized reports, consultations, prescriptions, notifications, settings).
- [ ] Nutritionist dashboard complete flow (profile/verification, patients/dietary, diet plans, AI plans review/regenerate/convert, foods/recipes recommend, nutrition logs, progress, consultations, notifications, settings).
- [ ] Trainer/Gym owner dashboard complete flow for both roles incl. role scoping, verification, gym/trainers/members/exercises/plans/yoga/sessions/attendance/progress/history/memberships/notifications/settings/dashboard.
- [ ] Admin login via seeded admin; sessions/change password; administrators/roles/users; dashboard metrics/trends; analytics/export; audit logs filters; monitoring services/db/ping; providers (doctor/nutritionist/fitness partner/seller/delivery) list/detail/status/docs/notes; appointments; marketplace products/categories; orders status/refund; banners/faqs/announcements; notifications/broadcast; settings/maintenance/fluid themes; maintenance enforced on non-admin routes, admin bypass.

### 11.3 Operational
- [ ] Seed script idempotent; demo accounts documented (admin `Admin@Nutri2026`, doctor `ananya.sharma@nutrivedha.demo` / `Doctor@Nutri2026`, plus nutritionist/trainer demo logins).
- [ ] Migrations runnable in order 001-004 on fresh Postgres; rollback/backup notes.
- [ ] Production env template and deployment notes per service (Render URLs for user/admin backends noted in frontend config; backend service ports internal).
- [ ] Monitoring poller service registry covers all services; alerting/handoff documented.
- [ ] Frontend smoke test: user/admin/doctor/nutritionist/trainer apps connect to local gateway without changing frontend code; admin raw responses accepted; user/provider envelopes accepted.

### 11.4 Final handoff
- [ ] Each member posts endpoint summary + env vars + migration notes in shared doc/PR.
- [ ] Member 1 updates gateway routes/config to final service map.
- [ ] All 4 migrations + seeds merged in order.
- [ ] Definition of done: all checklist items above verified with tests or manual smoke evidence.
