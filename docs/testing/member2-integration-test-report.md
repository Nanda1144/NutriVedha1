# Member 2 — Internal Integration Test Report

**Scope:** AI (3003), Medical (3005), Telemedicine / Doctor (3006), Nutritionist (3012), integrated with the shared Gateway, Member 4's Notification (3010) and Analytics/Audit (3011) services.
**Report version:** 1.3 — 26 December 2026
**Verdict:** PASS — all 25 verification points satisfied, full suite **51 / 51 tests pass**, backend build passes, all seven frontend builds pass, `npm audit` reports 0 vulnerabilities, local encrypted backup/restore and medical key rotation rehearsals pass, canonical Member 2 environment variables are aligned with `.env.example`, and security/concurrency remediation is applied to Member 2 scope; production deployment controls remain tracked in section 9 and the audit report.

---

## 1. Environment and commands

| Item | Value |
|---|---|
| OS / runtime | Windows, Node.js v22.23.1, npm 10.9.8 |
| Database | PostgreSQL 17 (local service, `localhost:5432`), one throwaway schema per test run (`m2_full_test_*`, `member2_test_*`) |
| Schema bootstrap | `database/schema/initial_schema.sql` + `backend/scripts/apply-migrations.mjs` + `database/seed/seed.sql` |
| Build | `npm run build:backend` → exit 0; all seven frontend builds via `npm run build:frontend` → exit 0 (26 December 2026) |
| Full suite | `npm test --prefix backend` → **51 tests, 51 pass, 0 fail** (`288,214.1742 ms` wrapper; Node reported `287,235.4899 ms`; final log at `%TEMP%\opencode\member2-tests-env-contract-20261226.log`) |
| Dependency audit | `npm audit` → `found 0 vulnerabilities`; `npm ls zod --all` → single aligned `zod@4.6.7` |
| Operational rehearsals | Local `db:backup`/`db:restore` and `medical:rotate-keys` passed (details in audit report and `docs/deployment/backup-and-key-recovery-runbook.md`) |
| Targeted security/concurrency rerun | `tests/auth-require-permission.test.mjs`, `telemedicine-doctor-profile-verification.test.mjs`, `telemedicine-doctor-patients-consultations.test.mjs`, `nutritionist-plans-ai.test.mjs` → 5/5 pass; final targeted reruns after document-storage and regular plan locking also pass |

Test ports (isolated from the default dev ports so local services are never disturbed):

| Process | Default port | Test ports used |
|---|---|---|
| AI | 3003 | 32303, 32603 |
| Medical | 3005 | 32305, 32605 |
| Telemedicine / Doctor | 3006 | 32306, 32606, 32416 |
| Nutritionist | 3012 | 32312, 32612, 32417 |
| Notification (Member 4) | 3010 | 32610 |
| Analytics / Audit (Member 4) | 3011 | 32611 |
| Gateway | 8080 | 32680 |

### Integration fixes made while verifying

1. **Nutritionist unknown route returned 500 instead of 404** — the "approved profile" guard was attached with `router.use(guard)` after the profile routes, so it also ran for unmatched paths and queried/created a nutritionist row for a non-existent user. The guard is now scoped to the business prefixes (`/patients`, `/diet-plans`, `/ai-plans`, `/foods`, `/recipes`, `/nutrition-logs`, `/progress`, `/consultations`, `/notifications`), so unknown routes fall through to the shared 404 middleware. File: `backend/services/nutritionist/src/routes/index.ts`.
2. **Doctor download of an authorised report was missing from the Doctor (Telemedicine) service** — metadata and gated preview existed, but retrieval of decrypted bytes was only reachable by calling the Medical internal route directly. Added `GET /api/v1/doctor/patient-reports/:id/download` (gateway → `GET /doctor/patient-reports/:id/download`), which resolves the doctor profile and calls `GET /internal/medical/reports/:id?providerType=DOCTOR&providerId=<doctorProfileId>` with the internal service token, then streams the decrypted file. No frontend file was changed. Files: `backend/services/telemedicine/src/services/patient.service.ts`, `backend/services/telemedicine/src/routes/index.ts`.
3. **Canonical Member 2 environment variables were not yet aligned with Member 1 `.env.example`** — AI only read legacy `FREELLM_*` variables and Medical had no `MEDICAL_STORAGE_PROVIDER`; the template used a hex medical-key placeholder. `.env.example` now exposes canonical `AI_PROVIDER`, `AI_PROVIDER_API_KEY`, `AI_PROVIDER_MODEL`, `AI_PROVIDER_TIMEOUT_MS`, `MEDICAL_ENCRYPTION_KEY`, `MEDICAL_ENCRYPTION_KEY_VERSION`, `MEDICAL_STORAGE_PROVIDER`, and the coordinated port/token/database/URL names. AI config prefers canonical provider values and accepts comma-separated or encrypted `AI_PROVIDER_API_KEY` values while retaining legacy fallback only when canonical values are unset. Medical config validates `MEDICAL_STORAGE_PROVIDER=database` and fails fast for unsupported providers; key generation uses standard base64 with historical-key escrow guidance and no committed key. Regression coverage is in `backend/tests/member2-service-start.test.mjs`.

---

## 2. Service-to-service call matrix

All internal calls (service → service) use the `x-internal-service-token` header; all external calls go through the Gateway with a JWT `Authorization: Bearer` header.

| Caller | Callee | Endpoint | Auth | Purpose | Result |
|---|---|---|---|---|---|
| Browser / mobile | Gateway | `/api/v1/ai/*` | JWT (Gateway) | AI routes | PASS |
| Browser / mobile | Gateway | `/api/v1/medical/*` | JWT (Gateway) | Medical vault routes | PASS |
| Browser / mobile | Gateway | `/api/v1/telemedicine/*`, `/api/v1/doctor/*` | JWT (Gateway) | Public doctor directory, doctor portal | PASS |
| Browser / mobile | Gateway | `/api/v1/nutritionist/*` | JWT (Gateway) | Nutritionist portal | PASS |
| Browser / mobile | Gateway | `/api/v1/admin/doctors`, `/api/v1/admin/appointments`, `/api/v1/admin/nutritionists` | JWT + ADMIN role | Admin governance | PASS |
| Gateway | AI | rewrite to service root | internal proxy | Proxy `/api/v1/ai` | PASS |
| Gateway | Medical | rewrite to service root | internal proxy | Proxy `/api/v1/medical` | PASS |
| Gateway | Telemedicine | rewrite `/api/v1/doctor` → `/doctor`; `/api/v1/telemedicine` unchanged | internal proxy | Doctor portal / public | PASS |
| Gateway | Nutritionist | rewrite `/api/v1/nutritionist` → `/nutritionist` | internal proxy | Nutritionist portal | PASS |
| Gateway | Notification | `/doctor/notifications` | internal proxy | Doctor notifications | PASS |
| Gateway | Analytics | `/api/v1/admin/audit-logs` (section of admin routes) | internal proxy | Audit views | PASS |
| AI | Nutritionist | `GET /internal/nutritionist/foods?limit=500` | internal token | Public food catalog read | PASS |
| AI | Nutritionist | `GET /internal/nutritionist/recipes?limit=500` | internal token | Public recipe catalog read | PASS |
| AI | Medical | `POST /internal/medical/reports/ai-screening` | internal token | Save screening image to encrypted vault when `saveToVault=true` | PASS |
| AI | Analytics | `POST /internal/analytics/audit-logs`, `/internal/analytics/activity-events` | internal token | Audit + `AI_SCREENING_COMPLETED` activity | PASS |
| Nutritionist | AI | AI internal regeneration endpoint (via `callInternal` from `plan.service.ts`) | internal token | Regenerate AI diet plan | PASS |
| Nutritionist | Notification | `POST /internal/notifications` (via shared `notify()`) | internal token | Patient/provider notifications | PASS |
| Nutritionist | Analytics | `POST /internal/analytics/audit-logs`, `/activity-events` (via shared `audit()`/`activity()`) | internal token | Audit trail | PASS |
| Telemedicine (Doctor) | Medical | `GET /internal/medical/reports?patientId=…&providerType=DOCTOR&providerId=…` | internal token | Gated report metadata + preview | PASS |
| Telemedicine (Doctor) | Medical | `GET /internal/medical/reports/:id?providerType=DOCTOR&providerId=…` | internal token | Authorised decrypted report download (new proxy route) | PASS |
| Telemedicine | Notification | `POST /internal/notifications` (via shared `notify()`) | internal token | Appointment / consent notifications | PASS |
| Telemedicine | Analytics | `POST /internal/analytics/audit-logs`, `/activity-events` (via shared `audit()`/`activity()`) | internal token | Audit trail | PASS |
| Medical | Notification | `POST /internal/notifications` | internal token | Consent-granted notifications to DOCTOR / NUTRITIONIST | PASS |
| Medical | Analytics | `POST /internal/analytics/audit-logs`, `/activity-events` | internal token | Upload, grant, provider-view audits; denied access log | PASS |
| Telemedicine | Medical | (no direct Telemedicine→Medical retrieval of report bytes; only internal `callInternal` list + new proxy detail) | internal token | See above | PASS |

**Architecture rule verified:** member 2 services contain **no** direct `INSERT/UPDATE` on `notifications`, `audit_logs`, or `activity_events`, and no runtime DDL (`CREATE/ALTER/DROP TABLE` is absent from all four service sources). All notification and audit writes are owned by Member 4's Notification and Analytics services.

---

## 3. Verification of the 25 required points

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 11 | All four services start independently | PASS | `member2-service-start.test.mjs` starts AI, Medical, Telemedicine, Nutritionist simultaneously on 32303/32305/32306/32312; all `/health` return 200 `status=UP`, `db=UP`, correct `service` and `port`, and exit cleanly. Full integration adds Notification, Analytics and Gateway (7 processes). |
| 12 | Database connectivity | PASS | `/health` `db=UP` for all services; each suite applies `initial_schema.sql` + migrations + seed to a fresh schema and queries it. |
| 13 | Shared authentication and trusted Gateway identity context | PASS | Gateway rejects missing JWT (401), invalid JWT (401) and spoofed `x-user-id/x-user-role/x-permissions` without a token (401). With `TRUST_GATEWAY_HEADERS=false`, direct service spoofed headers are rejected (401). `TRUST_GATEWAY_HEADERS=true` is only used behind the Gateway which strips/replaces identity headers. |
| 14 | Internal service-token authentication | PASS | `/internal/nutritionist/foods` & `/recipes`: no token → 401, wrong token → 403, valid token → 200. Same for `/internal/medical/*`, `/internal/notifications`, `/internal/analytics/*` (shared `requireInternal`). |
| 15 | AI reads foods and recipes from Nutritionist | PASS | `GET /api/v1/ai/foods?limit=50` → 9 public foods (includes Amla, excludes private integration food); recipe recommendations → 4 public recipes; internal list returns only non-private rows. |
| 16 | Nutritionist calls AI for plan regeneration | PASS | `POST /api/v1/nutritionist/ai-plans/:id/regenerate` → 200, plan row status `AI Generated`, model `deterministic-nutrition-engine`, confidence 92, `reviewed_at/by` cleared, `AI_PLAN_REGENERATED` audit persisted. |
| 17 | Doctor service calls Medical for metadata and authorised retrieval | PASS | `GET /api/v1/doctor/patient-reports?patientId=…` → metadata with `accessStatus=DENIED` before consent, `GRANTED` + `previewSnippet` after consent; new `GET /api/v1/doctor/patient-reports/:id/download` → 200 `application/pdf` with exact uploaded bytes after consent, 403 before consent and after revocation. |
| 18 | User image screening can use Medical when the user explicitly saves a report | PASS | `POST /api/v1/ai/screenings` without `saveToVault` → 201, `savedToVault=false`, no `medical_reports` row. With `saveToVault=true` → `savedToVault=true`, `reportId` set, row in `medical_reports` (AES-256-GCM, `AI_IMAGE_SCREENING`, non-plaintext bytes), owner can download original PNG via `/api/v1/medical/reports/:id`. |
| 19 | Doctor and nutritionist consent checks | PASS | Grant creation (DOCTOR and NUTRITIONIST), metadata visibility gated on active grant, preview only when granted, revocation → `DENIED`, unconsented provider detail → 403 and `DENIED` access log. |
| 20 | All notification calls use Member 4's service | PASS | Shared `notify()` posts to `NOTIFICATION_URL/internal/notifications`; verified real rows in `notifications` (`MEDICAL_REPORT_CONSENT_GRANTED` for DOCTOR and NUTRITIONIST recipients, with metadata `reportId`/`grantId`); no direct notification writes in Member 2 services. |
| 21 | Audit events use Member 4's service | PASS | Shared `audit()`/`activity()` post to `ANALYTICS_URL/internal/analytics/audit-logs` / `activity-events`; verified rows for `MEDICAL_REPORT_UPLOAD`, `MEDICAL_REPORT_GRANT` (≥2), `MEDICAL_REPORT_PROVIDER_VIEW`, `AI_PLAN_REGENERATED`, `AI_SCREENING_COMPLETED` (activity). |
| 22 | No duplicate tables or overlapping ownership | PASS | Migrations create tables with `IF NOT EXISTS`, are idempotent (second run reports "Skipping 002…, Skipping 004…"), and produce exactly 60 tables in a fresh schema (`member2-remediation.test.mjs`). No runtime DDL in services. Migration ownership split: `002_clinical_and_nutrition.sql` = Member 2 (AI/Medical/Telemedicine/Nutritionist), `004_platform_ops.sql` = Member 4 (notifications, campaigns, banners, FAQs, announcements, audit_logs, maintenance), `005–010` = Member 2/AI/Medical extensions. |
| 23 | Route prefixes ready for Gateway | PASS | Gateway routing verified for `/api/v1/ai`, `/api/v1/medical`, `/api/v1/doctor` (rewrite `/doctor`), `/api/v1/telemedicine`, `/api/v1/nutritionist` (rewrite `/nutritionist`), direct `/api/v1/nutritionist/notifications` → Notification `3010` (`/nutritionist/notifications`), `/api/v1/doctor/notifications` (rewrite `/doctor/notifications`), and admin routes. `/internal/*` is not proxied (404 via Gateway). |
| 24 | User, Doctor, Nutritionist and Admin response contracts | PASS | Contracts asserted by the 51-test suite and the full integration test (see section 4): User (upload/list/grant/revoke/download, screening), Doctor (profile/register/verification/patients/notes/reports/prescriptions/dashboard), Nutritionist (profile/verification/patients/plans/AI plans/foods/recipes/logs/notifications), Admin (doctor & nutritionist governance, appointments, document verification, notes). |
| 25 | Do not change frontend files | PASS | `git status --short frontend` is empty; no file under `frontend/` was touched. |

---

## 4. Successful requests (selected, from the full integration test)

| # | Request | Role (token) | Status | Key assertions |
|---|---|---|---|---|
| 1 | `GET /health` on AI, Medical, Telemedicine, Nutritionist, Notification, Analytics, Gateway | none | 200 | `status=UP`, `db=UP`, correct `port` |
| 2 | `POST /api/v1/ai/screenings` (multipart image, no `saveToVault`) | USER (patient A) | 201 | fallback deterministic; `savedToVault=false`; no vault row |
| 3 | `POST /api/v1/ai/screenings` (multipart image, `saveToVault=true`) | USER (patient A) | 201 | `reportId` UUID; `reportReference=vault://reports/<id>`; vault row AES-256-GCM; tags include `AI Screening` |
| 4 | `GET /api/v1/medical/reports/:id` (AI-screening report) | USER (owner) | 200 | exact original PNG bytes returned |
| 5 | `GET /api/v1/ai/foods?limit=50` | USER | 200 | 9 public foods; private food excluded |
| 6 | `GET /api/v1/ai/foods/:id` | USER | 200 | Amla detail |
| 7 | `GET /api/v1/ai/recipes/recommend?limit=50` | USER | 200 | 4 public recipes; private recipe excluded |
| 8 | `POST /api/v1/ai/recipes/recommend` `{ingredients:["moong"]}` | USER | 200 | 1 match: "Sattvic Moong Dal Khichdi" |
| 9 | `POST /api/v1/nutritionist/ai-plans/:id/regenerate` | NUTRITIONIST | 200 | plan regenerated + audit |
| 10 | `POST /api/v1/medical/reports` (multipart PDF) | USER | 201 | `encryptionAlgorithm=AES-256-GCM`, safe preview snippet |
| 11 | `GET /api/v1/doctor/patient-reports?patientId=…` | DOCTOR | 200 | metadata present, `accessStatus=DENIED` before grant |
| 12 | `GET /internal/medical/reports?patientId=…&providerType=NUTRITIONIST&providerId=…` | internal token | 200 | metadata for consented-capable nutritionist, `DENIED` before grant |
| 13 | `POST /api/v1/medical/reports/:id/grants` `{granteeType:"DOCTOR"}` | USER | 201 | `status=GRANTED`, expiresAt honoured |
| 14 | `POST /api/v1/medical/reports/:id/grants` `{granteeType:"NUTRITIONIST"}` | USER | 201 | `status=GRANTED` |
| 15 | `GET /api/v1/doctor/patient-reports?patientId=…` | DOCTOR | 200 | `accessStatus=GRANTED`, preview snippet present |
| 16 | `GET /api/v1/doctor/patient-reports/:id/download` | DOCTOR | 200 | `application/pdf`, exact PDF bytes |
| 17 | `GET /internal/medical/reports/:id?providerType=DOCTOR&providerId=…` | internal token | 200 | `application/pdf`, exact PDF bytes, `PROVIDER_VIEW` access log + audit |
| 18 | Notifications created by Medical for DOCTOR and NUTRITIONIST after grant | — | — | rows in `notifications`, type `MEDICAL_REPORT_CONSENT_GRANTED`, metadata `reportId`/`grantId` |
| 19 | `PATCH /api/v1/medical/reports/:id/grants/:grantId` `{status:"REVOKED"}` | USER | 200 | grant revoked |
| 20 | `GET /api/v1/doctor/patient-reports?patientId=…` after revoke | DOCTOR | 200 | `accessStatus=DENIED`, preview hidden |
| 21 | `GET /api/v1/admin/doctors`, `/api/v1/admin/nutritionists`, `/api/v1/admin/appointments` | ADMIN | 200 | contracts verified in admin test suites |
| 22 | Doctor/Nutritionist profile, verification, patients, notes, consultations, prescriptions, notifications, settings, dashboard | DOCTOR / NUTRITIONIST | 200/201 | contracts verified in feature suites |

---

## 5. Failed / negative requests (expected behaviour)

| # | Request | Condition | Expected | Actual |
|---|---|---|---|---|
| 1 | `GET /api/v1/ai/foods` | no token | 401 | 401 |
| 2 | `GET /api/v1/ai/foods` | invalid JWT | 401 | 401 |
| 3 | `GET /api/v1/ai/foods` | `x-user-id/x-user-role/x-permissions` spoof headers, no token | 401 | 401 |
| 4 | `GET /api/v1/nutritionist/ai-plans` | USER token | 403 | 403 |
| 5 | `GET /api/v1/doctor/patient-reports` | NUTRITIONIST token | 403 | 403 |
| 6 | `GET /api/v1/doctor/patient-reports` | USER token | 403 | 403 |
| 7 | `GET /internal/nutritionist/foods` via Gateway | any token | 404 | 404 |
| 8 | `GET /internal/nutritionist/foods` | no internal token | 401 | 401 |
| 9 | `GET /internal/nutritionist/foods` / `recipes` | wrong internal token | 403 | 403 |
| 10 | `GET /internal/medical/reports` for unassigned patient (DOCTOR and NUTRITIONIST) | internal token | 403 | 403 |
| 11 | `GET /api/v1/doctor/patient-reports?patientId=PATIENT_C` for doctor not linked to PATIENT_C | DOCTOR | 403 | 403 |
| 12 | `GET /api/v1/doctor/patient-reports/:id/download` | DOCTOR, no consent yet | 403 | 403 |
| 13 | `GET /api/v1/doctor/patient-reports/:id/download` | no token | 401 | 401 |
| 14 | `GET /api/v1/doctor/patient-reports/:id/download` | DOCTOR, after grant revoked | 403 | 403 |
| 15 | `GET /internal/medical/reports/:id` unconsented | internal token, DOCTOR | 403 | 403 + `DENIED` access log |
| 16 | `GET /internal/medical/reports/:id` after revoke | internal token, DOCTOR | 403 | 403 |
| 17 | Gateway forwards spoofed `x-user-id` on `?patientId=PATIENT_C` request | DOCTOR token + spoof headers | 403 | 403 |
| 18 | Unknown route on each service `/__member2_missing_route__` | valid JWT | 404 `NOT_FOUND` | 404 (**fixed**; nutritionist previously 500) |
| 19 | `GET /keys/status` and `POST /chat` on AI | no token / spoof headers | 401 | 401 |
| 19a | `POST /api/v1/nutritionist/ai-plans/:id/regenerate` after Zod 4 upgrade | NUTRITIONIST, seed-compatible 8-4-4-4-12 patient id | 200 | 200 after switching internal patient id check to `guid` (non-RFC demo IDs) |
| 20 | Misaligned appointment slot | USER | 400 | 400 |
| 21 | Duplicate active appointment slot | USER | 409 | 409 |
| 22 | Invalid doctor / nutritionist profile payload, invalid admin notes | DOCTOR / NUTRITIONIST / ADMIN | 400 | 400 |
| 23 | Invalid `MEDICAL_ENCRYPTION_KEY` at startup | — | fail-fast exit ≠ 0, no secret echoed | starts fail with clear message; invalid value not printed |

---

## 6. Authentication results

- **User/Provider JWTs** are signed with `JWT_SECRET` and verified by the Gateway for every `/api/v1/*` call; invalid or missing tokens → 401.
- **Gateway identity trust**: `TRUST_GATEWAY_HEADERS=false` on services by default, so client-supplied `x-user-*` headers are ignored/rejected; when enabled behind the Gateway, identity headers are populated from the verified token, not from client input (spoofing attempts returned 401/403).
- **Role enforcement** at the service routers: `requireRole('USER')` / `('DOCTOR')` / `('NUTRITIONIST')` / `('ADMIN','SUPER_ADMIN')`; wrong-role requests consistently return 403.
- **Internal service token**: every `/internal/*` route uses `requireInternal`; missing token → 401, wrong token → 403, matching token → 200/201. Token is sent only as `x-internal-service-token` from shared `callInternal` / `notify` / `audit`.
- **Gateway does not forward `/internal/*`** (404), so internal APIs are not reachable from outside.

## 7. Authorization results

- **Medical vault access** is owner-or-active-grant only: owner can always download own report; providers need an active `GRANTED` grant (DOCTOR or NUTRITIONIST) matching either provider profile id or provider user id; `EXPIRED`/`REVOKED` are treated as `DENIED`; every allowed provider view is logged as `PROVIDER_VIEW` and every denied attempt as `DENIED`.
- **Doctor ↔ patient relationship** is enforced by Telemedicine (`doctor_patients` / appointments); unrelated patient queries return 403 and are excluded from metadata listings.
- **Nutritionist approval gate**: patients/business resources require `verification_status = APPROVED`; profile/verification/settings remain available to pending nutritionists; admin governance actions require ADMIN/SUPER_ADMIN and appropriate permission.
- **AI screening vault write** requires explicit `saveToVault=true`; default is no vault write and no `reportId`/`imageUrl` leakage.

## 8. Database transaction results

| Area | Result |
|---|---|
| Schema/migrations/seed | Fresh schema created; `initial_schema.sql` + migrations applied; migrations are idempotent; canonical table count = **60**; seed re-run is idempotent (same row counts). |
| Constraints | `uniq_active_appointment_slot` active-slot unique index present; FKs `fk_consultations_prescription`, `fk_saved_recipes_recipe` present; `nutritionist_profiles.availability` is `jsonb`. |
| AI screening save | Vault row + AES-256-GCM envelope + `ai_requests.metadata.savedToVault=true` + activity event persisted; encryption verified (stored bytes ≠ original PNG). |
| Plan regeneration | Update of `ai_generated_plan_reviews` (status/model/confidence/comments/reviewed_at/reviewed_by) committed atomically; audit log row persisted. |
| Medical report upload/consent | `medical_reports` row inserted; grants inserted; statuses reflected in metadata; revocation persists; provider view + audit records persisted asynchronously through Member 4 services. |
| Notifications | Rows inserted by Member 4 Notification service through `/internal/notifications`; verified for DOCTOR and NUTRITIONIST recipients with correct category/priority/metadata. |
| Audit/logs | Rows inserted by Member 4 Analytics service through `/internal/analytics/*`; verified for upload, grant (2), provider view, regeneration and screening activity. |
| Isolation | Temporary schema scoped via `search_path`; each test uses its own schema and drops it afterwards; no shared data pollution. |

---

## 9. Outstanding dependencies / limitations

| Dependency | Impact | Status / mitigation |
|---|---|---|
| Live LLM provider (FreeLLMAPI keys) | Automated tests point `FREELLM_BASE_URL` at an unreachable local port and verify deterministic fallback; real key-pool failover/outbound inference is not exercised in CI. | Not required for integration correctness; configure real canonical `AI_PROVIDER`/`AI_PROVIDER_API_KEY`/`AI_PROVIDER_MODEL` values (or secret-manager equivalents) in `.env` for live testing. Deterministic fallback path verified. |
| External delivery channels (SMTP, Twilio, FCM) | Notification service persists in-app notifications, but real e-mail/SMS/push delivery is out of scope for local tests. | In-app notification rows verified; external providers are optional and disabled in dev. |
| Docker / Testcontainers | Docker CLI is not installed on the verification machine. | Tests run against the locally installed PostgreSQL 17 service using isolated schemas. |
| Deployed (Render) URLs | Tests target localhost ports, not production URLs. | Gateway proxy targets are env-driven and unchanged; local routing verified. |
| Doctor frontend download button | The Doctor UI still shows "Download unavailable in demo" (mock handler); backend download route now exists (`GET /api/v1/doctor/patient-reports/:id/download`) but wiring it is a frontend change intentionally left out per requirement 25. | Backend route is tested and ready for future frontend use. |
| Member 1 Gateway changes | Direct `/api/v1/nutritionist/notifications` → Notification `3010` route implemented and regression-tested; query strings preserved upstream and stripped from Gateway logs; production CORS/internal-token validation added. | Deployed smoke tests through the real Gateway with live provider JWTs remain a release gate; changes are uncommitted pending review/merge. |
| Production backup/PITR/key recovery | Encrypted `db:backup`/`db:restore`, `medical:rotate-keys`, and runbook completed and locally rehearsed with ephemeral keys. | Production PITR/WAL archiving, off-site encrypted retention, and secret-manager/offline key escrow must be configured and restore-tested before go-live. |
| Member 3 services | Not part of Member 2 internal integration; covered by their own test suites. | Out of scope. |

---

## 10. Test artefact map

- `backend/tests/member2-service-start.test.mjs` — start/health/DB/logging/404/shutdown + invalid-env fail-fast + canonical `AI_PROVIDER_*` precedence/secret-redaction + `MEDICAL_STORAGE_PROVIDER` validation (4 tests).
- `backend/tests/member2-full-integration.test.mjs` — 7-process end-to-end flow with matrix output `M2_FULL_INTEGRATION_MATRIX` (8 checks).
- `backend/tests/member2-remediation.test.mjs` — migration/seed idempotency, 60-table count, constraints, strict appointment/profile contracts.
- `backend/tests/ai-*.test.mjs`, `medical-*.test.mjs`, `telemedicine-*.test.mjs`, `nutritionist-*.test.mjs`, `gateway-security.test.mjs`, `logger-redaction.test.mjs`, `medical-crypto.test.mjs` (including rotation), `backup-crypto.test.mjs` — per-service, security, logging redaction, medical key rotation, and backup crypto/guard coverage.
- `backend/tests/auth-require-permission.test.mjs` — shared `requirePermission` fail-closed regression tests (2 tests; total suite = 51).
- Security/concurrency regressions added to existing suites: doctor document type/size/unsafe-URL validation and private storage, doctor availability race, telemedicine dashboard `DENIED` exclusion, nutritionist concurrent conversion/review-vs-regenerate and concurrent active-plan activation.

---

## 11. Security audit and remediation (26 December 2026)

### Findings fixed

| # | Severity | Area / file | Finding | Fix | Regression evidence |
|---|---|---|---|---|---|
| 1 | High (latent authz bypass) | `backend/shared/src/auth.ts` — `requirePermission` | Empty permission claims matched vacuously, allowing any authenticated non-admin role to pass permission checks with `permissions: []`. | Empty-permission tokens now pass only for `ADMIN`, `SUPER_ADMIN`, `SUPERADMIN`; all other roles receive 403. Explicit permissions/wildcards still work. | `auth-require-permission.test.mjs` (1/1 pass). |
| 2 | Medium | `backend/services/telemedicine/src/services/doctor.service.ts` — availability/leaves/dashboard | Availability overlap check, creation/update/toggle ran outside one serialized transaction, allowing concurrent overlapping active slots. Dashboard patient count included `DENIED` patients through the appointment union. | Availability create/update/toggle now transact under doctor-profile `FOR UPDATE` plus row locks; overlap check uses the transaction client. Dashboard appointment-union branch excludes patients with a `DENIED` `doctor_patients` row. | D1/D2 availability concurrency (`[201, 409]`, exactly one active slot) and D13-D18 dashboard count regression pass. |
| 3 | Medium | `backend/services/telemedicine/src/services/doctor.service.ts`, `routes/index.ts`, `services/document-storage.ts`, `config/env.ts` | Doctor document upload accepted arbitrary `fileUrl` schemes (`javascript:`, `data:`), did not persist uploaded bytes, and did not enforce MIME/type or map oversize uploads to 400. | Added private storage (`DOCTOR_DOC_UPLOAD_DIR`) with PDF/JPEG/PNG allow-list, magic-byte validation, size limit, sanitized filename, random stored name, and cleanup on DB failure; non-file URLs must be valid `http(s)` URLs. Oversize `MulterError` maps to 400. | D1/D2 valid PDF upload stored privately, HTML/fake-PDF uploads rejected 400 with no DB rows/files, unsafe URL rejected 400. |
| 4 | Medium | `backend/services/nutritionist/src/services/plan.service.ts` — AI plan workflows | Review, regenerate and convert were vulnerable to TOCTOU races: concurrent conversions could create duplicate diet plans, regeneration could overwrite a plan after sharing, and review/update could interleave. | AI plan row is locked (`FOR UPDATE OF r`) inside transactions for review/regenerate/convert; conversion rejects non-`Approved`, rechecks status after lock, and creates plan/meals/status atomically. | N4/N5 concurrent conversion (`[201, 409]`, exactly one new plan), concurrent share-vs-regenerate (share 200, regenerate 409, final state `Shared with Patient`). |
| 5 | Medium | `backend/services/nutritionist/src/services/plan.service.ts` — regular diet plans | `updateDietPlan`, `setDietPlanStatus`, `deleteDietPlan`, `duplicateDietPlan` and active-plan creation/convert read/locked state inconsistently; concurrent activation could leave multiple active plans, and delete/activate could race. | Assignment row and diet-plan row locks now serialize mutations per patient; transition validation, active-plan archiving, delete guard and patient status update happen in the locked transaction; duplicate reads plan/meals under lock. | N4/N5 concurrent activation of two drafts leaves exactly one `Active` plan; full N4/N5 suite passes. |

### Verified controls with no finding

- Medical provider metadata/detail authorization, active consent matching, `DENIED` audit logging, AES-256-GCM envelope handling, upload magic-byte checks and internal-token enforcement were reviewed and remain covered by passing M1–M8 tests.
- AI key-pool/secret redaction, deterministic fallback, internal route authentication, and nutritionist private document storage/type validation were reviewed and remain covered by passing AI/N1 tests.
- Role gates, gateway identity spoofing protections, `/internal/*` non-proxy behavior and shared internal-token checks remain covered by `gateway-security.test.mjs`, `member2-full-integration.test.mjs`, and service tests.

### Production readiness and residual risks

| Item | Status | Mitigation / note |
|---|---|---|
| Member 2 backend build + automated suite | **Ready for tested scope** | Backend build and all seven frontend builds pass; 51/51 tests pass against PostgreSQL with isolated schemas; `npm audit` reports 0 vulnerabilities; canonical Member 2 env names are aligned and regression-tested. |
| Backup/restore, PITR, and medical key escrow | **Local scripts tested; production controls external** | Local encrypted backup/restore and rotation rehearsals passed; production PITR/WAL archiving, off-site encrypted storage, and separate key escrow must be verified before go-live. |
| Persistent private document storage (doctor + nutritionist) | **Operational requirement** | Configure `DOCTOR_DOC_UPLOAD_DIR` / `NUTRITIONIST_DOC_UPLOAD_DIR` (or shared `UPLOAD_DIR`) to a persistent, access-controlled volume; default is service-local `storage/` and is not suitable for ephemeral containers. |
| Malware scanning of uploaded documents | **Residual low risk** | Files are restricted to PDF/JPEG/PNG by MIME + magic bytes, stored privately with random names and not served directly; add AV scanning at the storage edge before exposing downloads in production. |
| Live AI provider / FreeLLM keys | **External dependency** | Tests verify deterministic fallback with provider unreachable; configure and monitor production keys/timeouts before launch. |
| External email/SMS/push delivery | **External dependency** | In-app notifications persist and are verified; configure real SMTP/Twilio/FCM providers for production delivery. |
| Retained legacy `avatarUrl` / document URL validation | **Covered** | Avatar accepts only http(s)/image data URL; doctor documents accept only http(s) URL metadata or privately stored files. Continue rendering URLs through safe frontend link/image handling (no `javascript:`/HTML injection). |
| Docker/Testcontainers, deployed Render URLs | **Out of local scope** | Verification used locally installed PostgreSQL 17 service; deployment env vars and TLS/rate-limit/WAF controls belong to deployment hardening.
