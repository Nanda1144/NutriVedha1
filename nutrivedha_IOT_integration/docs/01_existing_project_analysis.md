# Existing NutriVedha Project Analysis

Summary of the existing platform as inspected in the repository, and how the IoT module integrates with it.

## Existing service topology

| Service | Port | Role | IoT interaction |
|---|---|---|---|
| Auth | 3001 | Registration/login/JWT | IoT verifies existing JWTs |
| User | 3002 | Profiles/roles/admin | Device owner reference |
| AI | 3003 | AI diet engine | Future: daily summaries context |
| Medical records | 3005 | Medical history/documents | No automatic write from wearable |
| Telemedicine | 3006 | Consultations | Future sharing |
| Marketplace | 3007 | Products | Unaffected |
| Orders | 3008 | Order management | Unaffected |
| Fitness | 3009 | Manual fitness logs | Future: movement index |
| Notification | 3010 | Email/push | Future alert forwarding |
| Analytics | 3011 | Analytics | IoT aggregates |
| Nutritionist | 3012 | Nutritionist workflows (allocated) | Not reused; this is why IoT uses 3013 |
| **IoT (new)** | 3013 | Pairing/ingest/readings/alerts/summaries/admin | New service |
| Gateway | 8080 | Public entry `/api/v1/*` | Proxy `/api/v1/iot` -> 3013 |
| PostgreSQL | 5432 | Shared DB via Prisma | Six additive IoT models |

## Repository areas touched

- `backend/gateway/src/index.ts` and `.env.example` — add IoT proxy route.
- `database/schema/schema.prisma` — add six models (additive only).
- `docs/iot-integration/` — prior design docs and firmware sketch; superseded where the main package is newer.
- `docs/iot-integration/reference/` — reference skeletons for backend/prisma/frontend/gateway.
- `frontend/` — future web dashboard; mobile-first prototype does not depend on it.

## Integration principles

- Additive only: new service, new tables, new gateway route.
- Reuse NutriVedha auth JWTs; no second identity system.
- Wearable wellness data never auto-writes into the medical records service.
- Gateway stays the public entry point; direct port 3013 access is local-dev only.

## Known inconsistencies in prior docs

Prior documents state MPU6050 address 0x68 and HTTP-only firmware. This package supersedes that: **MPU6050 AD0 must be tied to 3V3 so address = 0x69** (DS3231 occupies 0x68), and the firmware is **offline-first** with SD/RTC logging and batch sync.
