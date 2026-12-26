# NutriVedha — As-Built Audit & Remediation Report

> Generated from a read-only code audit of `v0.0.1_User_Admin_module`.
> This file also records the remediation applied afterwards (backend syntax fixes,
> scripts/seed, and duplicate-code removal).
>
> **Current status addendum — 26 December 2026:** The as-built snapshot below is
> historical and its Member 2 backend/frontend-wiring conclusions are superseded by
> the delivered User/Admin backend module and regression suite. Current evidence:
> `backend/` builds across gateway + shared + all services; all seven frontend
> production builds pass; `npm audit` reports **0 vulnerabilities**; **51 / 51
> backend tests pass** against real PostgreSQL with isolated schemas; Member 2
> checklist is **80 / 80 (100%)**; direct
> `/api/v1/nutritionist/notifications` Gateway routing, query-safe logging, encrypted
> backup/restore, medical key rotation, and canonical Member 2 environment-variable
> alignment (`AI_PROVIDER_*`, `MEDICAL_*`, ports/tokens/URLs) are implemented and
> tested; local backup/restore and rotation rehearsals passed. Security audit
> remediations cover `requirePermission` fail-closed behavior, doctor
> availability/patient boundaries/private document validation, AI-plan concurrency,
> and regular diet-plan locking. See
> `docs/testing/member2-integration-test-report.md` (v1.3) for the full matrix and
> `docs/deployment/production-readiness-audit-2026-12-26.md` for production
> readiness (**NO-GO pending deployment-level verification** of production
> PITR/off-site backup, key escrow, live provider/Gateway smoke tests, deployment
> configuration, and review/merge). Live provider delivery, Docker fresh-init, and
> deployed URLs remain outside the locally verified scope.

---

## 0. Remediation applied (post-audit)

| Item | Status |
|---|---|
| Backend syntax errors (gateway + 9 services) | **Fixed** — all 11 TS projects typecheck and `npm run --prefix backend build` succeeds |
| Root `dev:all` / `dev:full` scripts | **Added** |
| Backend `db:seed` / `db:reset` scripts + seed data | **Added** (`database/seed/seed.sql`, mounted into Postgres init) |
| Duplicate application code | **Removed** and consolidated into `frontend/shared` |
| Frontend typechecks (7 portals) | **All pass** |

Remaining duplicate files are **per-workspace scaffolding only** (`tsconfig*.json`,
`postcss.config.js`, `vite-env.d.ts`, `main.tsx`) plus three 1-line barrel
`index.ts` files that coincidentally export same-named local modules. These must
remain per project and are not duplicated application logic.

---

## 1. Bottom line

- **Frontend: real UI, 100% fake data.** All 7 portals + `shared` render, but every
  service is mock/localStorage. `user`/`admin` set `VITE_USE_MOCK=true`;
  `doctor`, `nutritionist`, `trainer` are interface contracts + mock stores;
  `farmer`, `delivery` are single demo workspaces (now shared).
- **Backend: compiles, but mostly stubs.** Only `services/ai/**` is real code
  (FreeLLM proxy, key pool, AES-256-GCM key storage) — not the documented Gemini
  `/scan`, `/diet`, `/recipes`.
- **Database: schema + seed exist; migrations do not.** `initial_schema.sql` and
  `schema.prisma` are complete and consistent. `migrations/`, `diagrams/`,
  `documentation/` remain empty.
- **End-to-end wiring:** none. Frontends never reach the backend in mock mode.

---

## 2. Documented-vs-actual feature matrix

### User — 16 Phase-1 features

| # | Feature | Route | UI | Backend | Verdict |
|---|---|---|---|---|---|
| 1 | Home / Landing | `/` | `Home.tsx` | none | Static |
| 2 | Auth & Register | `/login`, `/signup` | `Login`, `Signup` | mock `authService` | Semi (token-presence guard) |
| – | Forgot/Reset password | `/forgot-password`, `/reset-password` | `ForgotPassword`, `ResetPassword` | `setTimeout` only | Fake |
| 3 | Wellness Dashboard | `/dashboard` | `Dashboard.tsx` | mock `userService` | Mock |
| 4 | AI Disease/Symptom Scan | `/ai-health/screening`, `/ai-health/symptoms` | `HealthScan`, `SymptomAssessment` | `aiService` mock; no `/scan` | Missing backend |
| 5 | Diet Planner | `/nutrition/planner` | `DietPlanner.tsx` | mock; no `/diet` | Missing backend |
| 6 | Recipe Discovery | `/nutrition/recipes` | `RecipeGenerator`, `NutritionHub` | mock; no `/recipes` | Missing backend |
| 7 | Encrypted Medical Vault | `/health/reports` | `HealthReports`, `HealthHistory` | `medicalService` mock; no AES in UI | Mock (no encryption) |
| 8 | Doctor Discovery | `/doctors`, `/telemedicine` | `Doctors`, `DoctorProfile`, `Telemedicine` | mock | Mock |
| 9 | Appointment Booking | `/appointments` | `Appointments`, `Telemedicine` | mock | Mock |
| 10 | Yoga & Fitness | `/fitness` | `FitnessYoga.tsx` | mock | Mock |
| 11 | Herb Marketplace | `/marketplace` | `Marketplace.tsx` | mock | Mock |
| 12 | Cart & Checkout | `/cart`, `/checkout` | `Cart`, `Checkout` | mock `ordersService` | Mock |
| 13 | Order/Delivery Tracking | `/orders`, `/orders/:id/track` | `Orders`, `DeliveryTracking` | mock | Mock |
| 14 | Profile & Addresses | `/profile` | `Profile`, `ProfileSetup`, `HealthProfileSetup` | mock `userService` | Mock |
| 15 | Notifications Inbox | `/notifications` | `Notifications.tsx` | mock, no realtime | Mock |
| 16 | Global Search | `/search` | `GlobalSearch.tsx` | filters `MOCK_*` client-side | Fake |

Fully simulated (no service at all): `SignLanguageAi` (fake camera +
`speechSynthesis`), `AiAssistant` (hardcoded replies), `FoodIntelligence`
(static `MOCK_FOODS`), `NutritionTracker` (component state), `Settings`
(localStorage `nv_settings`).

### Admin — 10 Phase-1 features

| # | Feature | Route | Page | Backend | Verdict |
|---|---|---|---|---|---|
| 1 | Admin Login Gate | `/admin/login` | `Login.tsx` | mock (`Admin@Nutri2026`) | Mock |
| 2 | Executive Dashboard | `/admin` | `Dashboard.tsx` | mock/hardcoded | Mock |
| 3 | User Governance | `/admin/users` | `UserManagement` | mock | Mock |
| 4 | Global Audit Telemetry | `/admin/audit-logs` | `AuditLogs` | mock | Mock |
| 5 | System Broadcast Center | `/admin/broadcasts` | `NotificationManagement` | mock | Mock |
| 6 | Marketplace Product Control | `/admin/marketplace` | `ProductManagement`, `CategoryManagement`, `SellerManagement` | mock | Mock |
| 7 | Order Oversight | `/admin/orders` | `OrderManagement` | mock | Mock |
| 8 | Infrastructure Health Monitor | `/admin/system-health` | `SystemMonitoring` | random latency pings | Fake |
| 9 | Doctor Verification Oversight | `/admin/doctors` | `DoctorManagement` + provider pages | mock; "demo placeholder" strings | Mock |
| 10 | Platform Settings | `/admin/settings` | `SystemSettings`, `AppearanceSettings` | localStorage/mock | Mock |

> **Admin routing note:** `apiClient` base is `http://localhost:8080/api/v1`, so
> admin calls become `/api/v1/admin/...`, but the gateway has **no `/api/v1/admin`
> proxy**. Non-mock admin calls would 404.

---

## 3. Backend status

- Gateway (`backend/gateway/src/index.ts`) and all 9 services previously contained
  literal syntax errors (`[NutriVedha ...] Listening on port \3001`, etc.).
  **All fixed** using template literals; see Remediation.
- All services are health-only stubs (no controllers/services/repositories,
  no Prisma usage, no documented routes).
- Gateway is partial: helmet + CORS + proxy table are present; JWT verification,
  `X-User-ID`/`X-User-Role`/`X-Request-ID` injection, and rate limiting
  (`express-rate-limit` dependency) are **not** implemented.
- `backend/tests/` is empty; no `jest.config`.
- `backend/shared` and `backend/packages/*` are empty but referenced by
  `tsconfig.base.json` paths.
- `services/ai/**` is the only real implementation: FreeLLM chat proxy with a key
  pool and AES-256-GCM secret handling.

Build command now used:
```
npm run --prefix backend build   # tsc -b gateway services/<each>
```

---

## 4. Database

- `database/schema/initial_schema.sql` (32 tables) and `schema.prisma` are complete
  and mutually consistent (UUID/pgcrypto/uuid-ossp, PK/FK/indexes, encrypted
  medical columns, JSONB, arrays).
- **Seed added:** `database/seed/seed.sql` (idempotent, fixed UUIDs) covering roles,
  permissions, admin account, demo user + profile/preferences/address, product
  categories/products, doctor profiles, and platform settings.
- `database/migrations/`, `diagrams/`, `documentation/` are still empty.
- Postgres init now mounts both `01_init.sql` and `02_seed.sql`; `db:seed` re-runs
  the seed against a running container.

Demo credentials created by seed:
- Admin: `admin` / `Admin@Nutri2026`
- User: `user@nutrivedha.local` / `User@Nutri2026`

---

## 5. Portal matrix

| Portal | Files (ts/tsx) | Port | State |
|---|---|---|---|
| user | ~120 | 5173 | mock-driven UI; local components now consume `@shared` |
| admin | ~68 | 5174 | mock-driven UI; motion components now consume `@shared` |
| doctor | 45 | 5176 | contract + mock store; correct `@shared` usage |
| nutritionist | 46 | 5175 | contract + endpoint map; mock store |
| trainer | 53 | 5177 | contract + endpoint map; mock store |
| farmer | 5 | 5178 | static demo workspace |
| delivery | 4 | 5179 | static demo workspace (now from `@shared`) |
| shared | 14 | — | single source of generic UI + delivery workspace |

---

## 6. Duplicate-code cleanup (applied)

Before: **43** exact-duplicate groups.
After: **11** groups — all scaffolding or 1-line barrels.

Consolidated into `frontend/shared`:
- `Badge`, `Button`, `Card`, `EmptyState`, `Input`, `LoadingSpinner`, `Modal`,
  `Select`, `ToastContainer`, `PageTransition`, `AnimatedNumber`, `ScrollReveal`,
  `useToastStore`, and `DeliveryWorkspace`.
- Added `@shared` alias + tsconfig paths to `user` and `admin`.
- Deleted the duplicated `frontend/user/src/features/doctor` tree (a full copy of
  the dedicated doctor portal) and removed the now-dead `/doctor/*` and
  `/doctor/register` routes from the user app. The standalone `frontend/doctor`
  portal owns that experience; the user app retains `/portal/doctor` preview.
- Deleted the duplicated local component copies in `user` and the duplicated
  motion components in `admin`; all imports now point to `@shared`.
- Deleted the duplicated `delivery` workspace page and served it from `@shared`.

Deleted files were backed up outside the repo at
`%TEMP%\opencode\nutrivedha-dedupe-backup`.

---

## 7. How to run

### Prerequisites
```powershell
npm install            # from repo root (hoists all workspace deps)
```

### Frontend — each portal
```powershell
npm run dev:user          # http://localhost:5173
npm run dev:admin         # http://localhost:5174
npm run dev:doctor        # http://localhost:5176
npm run dev:nutritionist  # http://localhost:5175
npm run dev:trainer       # http://localhost:5177
npm run dev:farmer        # http://localhost:5178
npm run dev:delivery      # http://localhost:5179
```

### Frontend — all portals in one command
```powershell
npm run dev:all
```
(`dev:all` = all 7 frontends; `dev:full` = backend + all 7 frontends.)

### Backend
```powershell
npm run dev:backend       # starts gateway + 9 services concurrently
npm run build:backend     # tsc build, verified passing
```

### Database
```powershell
npm run db:up             # start Postgres (runs schema + seed on fresh volume)
npm run db:seed           # (re)apply seed to a running container
npm run db:reset          # drop volume and recreate (schema + seed)
```

> These DB commands require Docker. The frontends do not need the backend while
> `VITE_USE_MOCK=true`.

---

## 8. Known gaps (unchanged by remediation)

- No real auth/JWT, payments, video, or AI Ayurvedic endpoints.
- Backend services beyond `ai` are health-only stubs.
- Gateway lacks JWT/header injection/rate limiting and an `/api/v1/admin` proxy.
- No automated tests, migrations, ER diagrams, or data dictionaries.
- Demo credentials and mock data remain hardcoded in the frontends.
