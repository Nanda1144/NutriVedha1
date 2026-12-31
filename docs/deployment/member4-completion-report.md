# Member 4: integration, testing and production readiness

Prompts 40 to 42 of the Member 4 guide. Checked on 30 December 2026 on Linux with PostgreSQL 16.
**Verdict: not ready for production.** See "Blockers".

## Integration (Prompt 40)

Run with auth, user, notification, analytics and the gateway, including Member 1's work.

| Endpoint or check | Caller | Authentication | Result |
|---|---|---|---|
| POST /internal/notifications | shared `notify()` | internal service token | Pass |
| POST /internal/analytics/audit-logs | shared `audit()` | internal service token | Pass |
| POST /internal/analytics/activity-events | shared `activity()` | internal service token | Pass |
| /internal/* through the gateway | outside client | none | Blocked (401 or 404) |
| Forged x-user-role headers | outside client | none | Rejected (401) |
| 22 admin GET routes | admin | login token | 200 |
| Public banners, FAQs, announcements | anyone | none | 200 |
| Maintenance: user route, then admin route | gateway | token | 503, then 200 |

Not verified: calls made from the running Member 2 and Member 3 services, and the Admin frontend in a browser.

## Testing (Prompt 41)

Automated tests with Member 1 merged: auth 10, user 6, notification 11, analytics 15.

| Features | What was tested | Status |
|---|---|---|
| NT1 to NT8 | health, create, filter, read, provider ownership, preferences, broadcast, schedule, cancel | Pass |
| CN1 to CN6 | public reads, audience, dates, unsafe URL, search and paging | Pass, partial coverage |
| AA1 to AA7 | login, lockout, sessions, invite, last-admin rules, roles, users, permissions | Pass |
| AA8 to AA11 | totals, trends, summary, CSV export | Pass |
| AU1 to AU3 | writes, redaction, list | Pass, partial coverage |
| MO1 to MO4 | health classes, database figures, ping | Pass |
| ST1 to ST5 | settings, maintenance, themes, security, notification settings | Pass |

Existing repository tests: 48 pass, 3 fail (tests 5, 32 and 50; they also failed before Member 4's work).
Lint was not run (ESLint is not installed). No load test was run.

## Production readiness (Prompt 42)

### Environment variables
Required: `DATABASE_URL`, `JWT_SECRET`, `INTERNAL_SERVICE_TOKEN` (services refuse to start in production without the last two),
`CORS_ALLOWED_ORIGINS`, and the service URL settings in `.env.example`.
Optional: `MONITOR_TIMEOUT_MS`, `MONITOR_SLOW_MS`, `MONITOR_RETENTION_DAYS`, `DB_STORAGE_LIMIT_MB`.

### Database
1. Back up the database.
2. Apply the files in the order listed in `backend/docker-compose.yml`.
3. `004_platform_ops.sql` can be run again. Apply it to every existing database after this change.
4. Rollback: restore the backup. Do not drop added columns on a database with live data.

### Deployment
`npm install`, `npm run build:backend`, then start auth, user, notification, analytics and the gateway. Deploy only with approval.

### Notification adapters
Only in-app messages are delivered. Email, SMS and push are recorded as `MOCKED` (`NOT_CONFIGURED` in production).

### Monitoring
Analytics polls each service's `/health` every 30 seconds and keeps 7 days by default.

### Security checklist
- [x] Internal routes need the service token and are blocked at the gateway
- [x] Admin sessions can be revoked on auth, user, notification and analytics routes
- [x] Role permissions enforced; sensitive audit metadata hidden
- [x] `npm audit` reports no known vulnerabilities
- [ ] Change the seeded demo admin password
- [ ] Member 2 and 3 admin routes should also reject logged-out sessions

### Blockers
- The four service Dockerfiles do not include the shared package, so images will not build correctly.
- No email, SMS or push providers, so invitations are not emailed.
- MFA is not implemented.
- A repeated broadcast request creates a second campaign (no idempotency key).

### Open items
XLSX export (optional in the guide), pagination totals in the response body for content lists, and cached dashboard figures.

### Team notes
- Content Manager gets `content:write` and `notifications:broadcast`, as in the Admin frontend. Other admin roles need permissions assigned in Roles.
- `content:write` is added for banners, FAQs and announcements.
- The gateway caches maintenance state for 30 seconds; the guide suggests about 10.
