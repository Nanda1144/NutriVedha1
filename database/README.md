# NutriVedha — Database Specification & Operations Manual

## 1. Overview
This directory contains the database blueprints, migration files, seed assets, and schema documentation for NutriVedha.

NutriVedha uses a **single PostgreSQL 16 server** where each microservice owns specific tables.

---

## 2. Directory Layout
- `schema/`: Declarative SQL schema and a reference Prisma snapshot.
  - `schema.prisma`: Documentation/IDE reference only; the SQL migration runner is authoritative.
  - `initial_schema.sql`: Raw DDL script initializing all Phase 1 tables, UUID extensions, and indexes.
- `migrations/`: Forward-only SQL migration files applied in filename order.
- `seed/`: Initial baseline data (default roles, permissions, administrative seed, verified doctors, herb products).
- `diagrams/`: Visual ER diagram definitions.
- `documentation/`: Data dictionaries and column-level descriptions.

---

## 3. Quickstart & Migrations

### Local Provisioning with Docker
```bash
# Start PostgreSQL 16 container (initializes the full schema, all migrations and seed)
docker compose -f backend/docker-compose.yml up -d postgres

# Verify PostgreSQL is accepting connections
docker compose -f backend/docker-compose.yml exec postgres pg_isready -U postgres
```

### Applying Migrations to Any Environment
```bash
cd backend
npm run db:migrate
```
`db:migrate` applies `database/migrations/*.sql` in filename order inside transactions, uses an advisory lock, and records filename/checksum pairs in `nutrivedha_schema_migrations`. It is the production migration path; Prisma is not required at runtime.

### Seeding Baseline Data
```bash
cd backend
npm run db:seed
```

### Backup, Restore, and Key Recovery
See `docs/deployment/backup-and-key-recovery-runbook.md` for encrypted logical backup, restore rehearsal, PITR, and medical encryption-key rotation procedures.
