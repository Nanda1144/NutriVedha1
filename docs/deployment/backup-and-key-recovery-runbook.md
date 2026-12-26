# Backup, Restore, PITR, and Medical Key Recovery Runbook

**Date:** 26 December 2026  
**Scope:** Member 2 medical data protection and shared PostgreSQL recovery procedures.  
**Status:** Local encrypted backup/restore and medical-key rotation rehearsals passed on 26 December 2026. Production PITR, secret-manager escrow, and off-site storage still require deployment-owner configuration before go-live.

## 1. Protection model

| Asset | Protection | Recovery requirement |
|---|---|---|
| Application database | Encrypted `pg_dump` custom-format backups (`db:backup`) plus provider/self-managed PITR | Keep `BACKUP_ENCRYPTION_KEY` and versioned `MEDICAL_ENCRYPTION_KEY_V<n>` values separately from the database and backup files. |
| Backup archive | AES-256-GCM encrypted in transit to disk with a random 96-bit IV and 128-bit authentication tag; SHA-256 manifest records plaintext and ciphertext checksums | A backup without its matching `BACKUP_ENCRYPTION_KEY` is unrecoverable. `BACKUP_ENCRYPTION_KEY_ID` is a non-secret label recorded in the manifest. |
| Medical report bytes | Per-report random AES-256 data key wrapped by versioned master key | Old master-key versions remain available for decrypting legacy rows until rotation completes and backup retention expires. |
| Restore validation | Decrypts to a pipe only, verifies manifest/ciphertext/plaintext hashes, blocks accidental same-database restore and non-empty target overwrite | Restore into a dedicated database first, run smoke checks, then switch the application with change approval. |

**Never** store encryption keys only on the database host, in the same backup bucket, or in tracked repository files. Use a production secret manager and at least two documented recovery custodians.

## 2. Configuration

Generate a backup key (32 random bytes):

```powershell
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"
```

Required for backup: `DATABASE_URL` (or `PGHOST`/`PGDATABASE`/`PGUSER`/`PGPASSWORD`) and `BACKUP_ENCRYPTION_KEY`. Optional: `BACKUP_ENCRYPTION_KEY_ID`, `BACKUP_OUTPUT_DIR`, `BACKUP_TIMEOUT_MINUTES`, and `PG_BIN_DIR`.

Required for restore: `TARGET_DATABASE_URL`, `BACKUP_ENCRYPTION_KEY`, and the `.manifest.json` sidecar next to the `.dump.enc` file. `TARGET_DATABASE_URL` must point to a dedicated restore database and is intentionally distinct from `DATABASE_URL`.

The scripts auto-detect PostgreSQL client tools on Linux/macOS via `PATH` and on Windows via `C:\Program Files\PostgreSQL`, preferring the server's major version and then the highest installed major. Set `PG_BIN_DIR` to pin a specific client tool directory. Use a `pg_dump`/`pg_restore` version equal to or newer than the server major version.

## 3. Encrypted logical backup

```powershell
cd backend
npm run db:backup -- --label predeploy
```

This runs `pg_dump --format=custom --compress=6 --no-owner --no-privileges`, encrypts the dump to `<output-dir>/nutrivedha-<label>-<timestamp>-<suffix>.dump.enc`, writes a `.manifest.json`, decrypt-verifies the archive before publishing it, and removes temporary plaintext files in `finally`.

Manifest fields include `format`, `createdAt`, `backupFile`, `sourceDatabase`, `plaintextSha256`, `plaintextBytes`, `encryptedSha256`, `encryptedBytes`, `encryption.algorithm`, `pgDumpVersion`, and optional `keyId`.

Operational controls:

1. Schedule at least daily backups outside peak hours; take an additional backup before migrations, key rotation, or risky releases.
2. Copy `.dump.enc` and `.manifest.json` together to encrypted off-site storage with access logging and retention (baseline 30 days; extend to satisfy policy).
3. Test restore at least monthly and before releases. A backup is not proven until a restore succeeds.
4. Protect `BACKUP_ENCRYPTION_KEY` with secret-manager access policy and offline escrow. If the key is replaced, retain old keys for all unexpired archives; each archive must be matched to its key via the manifest/key ID.
5. Never edit the encrypted file or manifest. Any mismatch intentionally causes restore refusal.

## 4. Restore procedure

Create an empty target database separate from the source (for example `nutrivedha_restore`) and use a database owner account that can create schemas/objects. Do not point `TARGET_DATABASE_URL` at the live database.

```powershell
cd backend
$env:TARGET_DATABASE_URL = 'postgresql://postgres:<password>@localhost:5432/nutrivedha_restore'
$env:BACKUP_ENCRYPTION_KEY = '<escrow key>'

# Empty target: guard refuses non-empty databases
npm run db:restore -- --file '<path>\nutrivedha-....dump.enc' --confirm-database nutrivedha_restore
```

Restore behavior:

- Reads `<backup>.manifest.json`; verifies the encrypted file byte count and SHA-256 against the manifest before touching the database.
- Decrypts and verifies plaintext size and SHA-256; the decrypted stream is piped directly to `pg_restore` stdin and is never written to a plaintext file by `db:restore`.
- Refuses restore when `TARGET_DATABASE_URL` matches `DATABASE_URL` unless `--allow-same-database` is explicitly supplied.
- Requires `--confirm-database <name>` to exactly match the target database name from `TARGET_DATABASE_URL`.
- Refuses a non-empty target unless `--clean` is passed.
- Runs `pg_restore --no-owner --no-privileges --exit-on-error --single-transaction --dbname <target>`.
- Verifies at least one application table exists after restore and prints only counts/paths, never credentials.

### `--clean` warning

`--clean` resets the target database by dropping **all non-system schemas** (including `public`) with `CASCADE`, recreating `public`, and then restoring. It is intended only for a dedicated recovery database after a fresh independent backup. It does not drop roles, databases, tablespaces, or objects in system schemas. Do not use it on the live application database without an approved maintenance window.

After restore:

1. Apply any required pending migrations with `npm run --prefix backend db:migrate` using the target database environment only after confirming migration compatibility.
2. Run application health checks, login with a non-production test account, verify medical report access/decryption, and compare key table counts/audit samples.
3. Reapply grants/ownership if production runs with a different application role because `--no-owner --no-privileges` is used.
4. Promote the restored database through the normal provider/change-management process and keep the original untouched until validation completes.

## 5. Point-in-time recovery (PITR)

The repository's `db:backup` script is a logical backup and does **not** provide PITR by itself. Before production go-live the deployment owner must enable one of:

- Managed PostgreSQL continuous backup/PITR with WAL archiving, documented retention, and a tested restore-to-timestamp procedure; or
- Self-managed base backups plus WAL archiving to encrypted off-site storage, with tested restore to a new instance.

Document the target RPO/RTO, verify a PITR restore to a separate instance, and record the result in the release evidence. Logical backups remain the portable recovery path and the required pre-rotation/pre-migration safety net.

## 6. Medical report key rotation and recovery

### Key generation and configuration

Medical Service uses the canonical variables `MEDICAL_ENCRYPTION_KEY`, `MEDICAL_ENCRYPTION_KEY_VERSION`, and `MEDICAL_STORAGE_PROVIDER=database`. Only encrypted PostgreSQL envelope storage is implemented; unsupported provider values fail fast at startup.

Generate a medical master key (standard base64, decoding to 32 bytes):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Never commit the generated key. Store the active key and every historical `MEDICAL_ENCRYPTION_KEY_V<n>` key in a production secret manager with offline break-glass escrow and documented custodians. Losing all copies of a key version makes rows encrypted with that version unrecoverable.

### Key version deployment order

1. Take and verify a fresh encrypted backup.
2. Put Medical Service into maintenance or scale down old instances so no process keeps writing with the old key version.
3. Install the new 32-byte key as `MEDICAL_ENCRYPTION_KEY`, set `MEDICAL_ENCRYPTION_KEY_VERSION=<new>`, and keep every old key needed under `MEDICAL_ENCRYPTION_KEY_V1`, `MEDICAL_ENCRYPTION_KEY_V2`, etc. `MEDICAL_ENCRYPTION_KEY` must hold the new key for the active version.
4. Deploy/restart all Medical Service instances with the new primary key/version plus retained old keys. New uploads now use the new version and old reports remain readable.
5. Run the rotation script against the application database, dry-run first:

```powershell
cd backend
npm run medical:rotate-keys
npm run medical:rotate-keys -- --apply --batch-size 100
```

The dry run decrypts every row below the target version and re-encrypts in memory to validate both old and target keys without modifying rows. `--apply` takes a PostgreSQL advisory lock, updates rows in short transactions (`FOR UPDATE` batches), and verifies up to three rotated rows after commit. It refuses downgrade when rows already exist at a version above the target. Re-running `--apply` is safe and reports zero rows when rotation is complete.

6. Confirm `keyVersionsAfter` has no version below the target and the command reports verified samples. Retain old key versions until all backups containing old-version rows have expired; only then remove them from the secret manager and update `.env.example`/deployment secrets.
7. Take a post-rotation backup, verify restore/decryption on a separate database, and end maintenance.

If a rotation batch fails, committed batches remain on the target version and failed batches roll back. Restore the previous config if needed, investigate the failing report ID without logging plaintext, and re-run dry-run before applying again.

### Medical key loss/recovery

- Losing all copies of a master key version makes rows encrypted with that version unrecoverable; ciphertext alone is insufficient.
- Store each versioned key in the secret manager with version history and offline break-glass escrow. Record a non-secret key-version inventory separate from key material.
- Recover by restoring the versioned key into `MEDICAL_ENCRYPTION_KEY_V<n>`, restoring the database/backup if required, and running the dry-run rotation before any apply.
- The encrypted backup key (`BACKUP_ENCRYPTION_KEY`) and medical keys are separate trust domains; compromise of one should not expose the other.

## 7. Local rehearsal evidence — 26 December 2026

Commands were run against local PostgreSQL using temporary rehearsal databases and ephemeral test keys (not production keys). No key material or database credentials are recorded here.

| Rehearsal | Result |
|---|---|
| `db:backup` from local `nutrivedha` | `status=ok`; plaintext `561,557` bytes, encrypted `561,593` bytes; manifest written; decrypt-verify passed. |
| Restore into new empty `nutrivedha_restore_rehearsal` | `status=ok`; `verifiedPlaintextBytes=561557`, `restoredTables=111`, `encryptionVerified=true`. |
| Restore to non-empty target without `--clean` | Refused with exit `1` (`not empty` guard). |
| Restore with wrong `--confirm-database` | Refused with exit `1` (`Confirmation mismatch`). |
| Restore targeting same DB as `DATABASE_URL` | Refused with exit `1` (`matches DATABASE_URL`). |
| `--clean` restore over drifted/non-empty rehearsal target | Passed after resetting all non-system schemas; `restoredTables=111`, `encryptionVerified=true`. |
| Medical key rotation on restored rehearsal DB | Dry run planned `1` row; `--apply --batch-size 1` rotated `1` row, verified `1` sample, versions `{1:1}` → `{2:1}`; repeat apply rotated `0`. |
| Legacy migration compatibility | Applying pending migrations `004`–`010` to the restored legacy rehearsal database initially exposed missing legacy columns/tables (`notifications`, `audit_logs`, `activity_events`, `system_settings`); migration `004` and `initial_schema.sql` were hardened and the full pending migration chain then applied successfully. |

## 8. Production go-live checklist

- [ ] Off-site encrypted backup schedule, retention, monitoring, and failure alerts configured.
- [ ] `BACKUP_ENCRYPTION_KEY` stored in secret manager and offline escrow; restore custodians documented.
- [ ] PITR/WAL archiving enabled and restore-to-timestamp rehearsed.
- [ ] Medical key versions escrowed separately; rotation dry-run/apply rehearsed on a restored copy.
- [ ] Canonical `MEDICAL_ENCRYPTION_KEY`, `MEDICAL_ENCRYPTION_KEY_VERSION`, and `MEDICAL_STORAGE_PROVIDER=database` configured in the production secret manager; no generated keys committed.
- [ ] Canonical `AI_PROVIDER*` credentials stored in the secret manager and legacy `FREELLM_*` aliases removed from production configuration.
- [ ] Restore grants/ownership and application configuration verified for the production role.
- [ ] Production restore and key-recovery evidence attached to the release record.
