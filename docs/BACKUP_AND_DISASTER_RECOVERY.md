# Backup & Disaster Recovery Plan

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Recovery Objectives (RPO/RTO), PostgreSQL PITR, Object Storage Versioning, Redis & Restore Drills  
> **Applies To**: `Zoomle-Fly-Backend` Infrastructure, PostgreSQL 16, Redis 7, S3/R2

---

## 1. Recovery Objectives (RPO & RTO)

| Data Tier | Components | RPO (Max Data Loss) | RTO (Max Recovery Time) | Strategy |
|---|---|---|---|---|
| **Tier 0 — Financial & Identity DB** | PostgreSQL 16 (`users`, `ledger_*`, `payment_*`, `subscriptions`, `custom_ads`) | **<= 5 minutes** | **<= 60 minutes** | Continuous WAL archiving + Point-in-Time Recovery (PITR) + Daily automated base backups |
| **Tier 1 — Media & Uploads** | S3 / Cloudflare R2 (`public-media`, `private-media`) | **<= 15 minutes** (cross-region/versioned) | **<= 2 hours** | Bucket versioning + delete-marker protection + cross-region replication (for AWS S3) or R2 durable multi-AZ storage |
| **Tier 2 — Ephemeral Cache & Queues** | Redis 7 (rate limits, sessions cache, BullMQ active queues) | **<= 15 minutes** (AOF `appendfsync everysec`) | **<= 15 minutes** | AOF + RDB snapshots; critical entitlements & outbox jobs reconstructible from PostgreSQL |
| **Tier 3 — Stateless Compute** | NestJS API, Worker, Media-Worker, Next.js Web Apps | **0 (Git + Docker Registry)** | **<= 15 minutes** | Immutable Docker images + IaC redeploy |

---

## 2. PostgreSQL 16 Backup & PITR Architecture

1. **Continuous WAL Archiving (`pgBackRest` or Managed Cloud Postgres PITR)**:
   - Base full physical backup daily at `02:00 UTC` (off-peak for India `07:30 IST` / Nepal `07:45 NPT`).
   - Incremental/Differential backups every `6 hours` + continuous WAL segment shipping every `<= 60s` or `16 MB`.
   - Retention: `35 days` PITR online, plus monthly encrypted logical/snapshot archive retained `1 year` (financial compliance).
2. **Encryption & Immutability**:
   - All backups encrypted at rest (AES-256) with keys stored in Secret Manager **separate** from the database host.
   - Backup bucket enforces **Object Lock / WORM retention** so even a compromised production server cannot delete or overwrite historical backups.

---

## 3. Transactional Outbox & Queue Recovery

Because Redis is an in-memory store, a total Redis crash must never lose financial settlements or payment notifications:
- Critical async side effects (ledger posting confirmation emails, Ad entitlement push events, reconciliation triggers) use a PostgreSQL **`outbox_events`** table updated inside the same ACID transaction as the business state mutation.
- If Redis is rebuilt empty, a startup recovery sweep replays pending `outbox_events` into BullMQ queues and lets the payment/IAP reconciliation workers re-sync active orders.

---

## 4. Disaster Recovery Runbook (Full DB Restore)

1. **Provision Clean Target Instance**: Spin up replacement PostgreSQL 16 node from IaC template; block app traffic (`503 Maintenance`) to prevent split-brain writes.
2. **Restore Base + WAL**: Restore latest clean base backup and replay WAL up to the exact pre-incident timestamp (`recovery_target_time`).
3. **Post-Restore Financial Integrity Verification (Mandatory Before Reopening Traffic)**:
   - Run ledger invariant verification SQL: confirm `SUM(debits) == SUM(credits)` per `currency` (`INR`, `NPR`, `USD`) for every `ledger_journal`.
   - Run payment gap check: query Razorpay/Cashfree/eSewa/Khalti/Play/Apple APIs for any transactions occurring during the <= 5-minute RPO gap and settle them idempotently before lifting maintenance mode.
4. **Rotate Ephemeral Connections & Resume**: Flush/re-warm Redis entitlement cache (`subscription_entitlements`, `ad_free_reels_entitlements`), deploy API/Workers, and verify `/health/ready`.

---

## 5. Mandatory Restore Testing Schedule

- **Automated Monthly Restore Drill**: CI/Ops scheduled job restores latest production backup into an isolated staging sandbox, executes `ANALYZE`, runs the Ledger Zero-Sum check and schema parity test, measures actual RTO, and posts verification proof to Ops log. *(An untested backup is assumed broken.)*
