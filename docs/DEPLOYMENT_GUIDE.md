# Zoomle Fly — Production Deployment & Infrastructure Guide

**Document Status**: Phase 1 Engineering Specification  
**Scope**: End-to-end deployment architecture for `Zoomle-Fly-Backend` (API, Worker, Media-Worker), `Zoomle-Fly-Web` (3 isolated Next.js apps), Database, Redis, Object Storage/CDN, DNS/TLS, and Observability.

---

## 1. Environment Topology

| Environment | Branch | Domains | Purpose |
| :--- | :--- | :--- | :--- |
| **Local Dev** | feature/* | `localhost:3000/3001/3002/4000` | Docker Compose (Postgres, Redis, MinIO, Mailpit) |
| **Staging** | `staging` | `staging.zoomlefly.com`, `staging-admin.*`, `staging-ads.*`, `staging-api.*` | Pre-release QA, k6 load testing, sandbox gateways/AdMob |
| **Production** | `main` (tagged) | `zoomlefly.com`, `admin.zoomlefly.com`, `ads.zoomlefly.com`, `api.zoomlefly.com`, `media.zoomlefly.com` | Live user, advertiser & admin traffic |

---

## 2. Component Deployment Architecture

### 2.1 `Zoomle-Fly-Backend` (Docker Multi-Stage Containers)
Three independently scalable processes built from `Zoomle-Fly-Backend`:
1. **`apps/api` (HTTP + Socket.IO)**:
   - Stateless replicas (`>= 2` in production) behind HTTPS Load Balancer / Reverse Proxy with WebSocket upgrade support (`Upgrade: websocket`).
   - Uses `@socket.io/redis-adapter` so WebSocket rooms fan out seamlessly across replicas.
   - Health probes: `GET /api/v1/health/live` (liveness) and `GET /api/v1/health/ready` (checks Postgres + Redis).
2. **`apps/worker` (BullMQ Background Jobs)**:
   - Processes Outbox events, FCM/APNs push notifications, email/SMS delivery, Story 24h expiry cleanup, AdMob Reporting API sync, and IAP renewal checks.
3. **`apps/media-worker` (Isolated FFmpeg Processor)**:
   - Runs in dedicated CPU-bound container(s) with concurrency limit (`MEDIA_CONCURRENCY=2`) so video transcoding never degrades API latency.

### 2.2 `Zoomle-Fly-Web` (3 Isolated Next.js v16 Deployments)
Deployed as **three separate Vercel projects** (or isolated Docker containers) from `Zoomle-Fly-Web` using Turborepo/pnpm filtering:
- `apps/customer-web` → `zoomlefly.com`
- `apps/super-admin` → `admin.zoomlefly.com` (optional IP allowlist / Cloudflare Access extra layer)
- `apps/advertiser-dashboard` → `ads.zoomlefly.com`

> **Cookie Isolation Rule**: Set `COOKIE_DOMAIN` strictly per app origin (host-only cookies preferred; never share `.zoomlefly.com` wildcard across `customer-web` and `super-admin`).

### 2.3 Managed Data & Edge Services
- **PostgreSQL 16+ (Neon / Managed RDS)**: Automated daily snapshots + Point-in-Time Recovery (PITR >= 7 days), TLS enforced (`sslmode=require`).
- **Redis 7+ (Upstash / Managed Redis)**: `noeviction` policy for BullMQ instance; separate key prefix or instance for rate-limit/feed cache.
- **Cloudflare R2 + CDN**: Private bucket for raw uploads/invoices; public CDN custom domain `media.zoomlefly.com` with immutable cache headers for content-addressed media & HLS segments.
- **Cloudflare DNS & WAF**: TLS 1.3 Strict, DDoS protection, rate limiting at edge, and static `https://zoomlefly.com/app-ads.txt` served with HTTP `200`.

---

## 3. Database Migration & Zero-Downtime Rollout

1. **Expand-and-Contract Migrations**: Never drop/rename live columns in the same deploy as code removal. Add nullable columns → deploy code → backfill → enforce `NOT NULL`.
2. **Pre-Deploy Migration Step**: Run `pnpm --filter @zoomlefly/database prisma migrate deploy` as a single one-off CI/CD job *before* rolling API/Worker containers.
3. **Rollback Plan**: Retain previous immutable Docker image tag + rollback migration SQL script tested in Staging.

---

## 4. CI/CD Pipeline (GitHub Actions)

Every merge to `staging` or tagged release on `main`:
1. `gitleaks` secret scan + `pnpm audit --audit-level=high`
2. Typecheck + ESLint + Unit & Integration tests (Postgres/Redis service containers)
3. Build multi-stage Docker images (`api`, `worker`, `media-worker`) → push to GHCR/Registry with commit SHA tag
4. Run Prisma migrations against target DB
5. Deploy updated containers + wait for `/health/ready` `200 OK`
6. Trigger Vercel production hooks for the 3 Web apps
7. Execute automated post-deploy smoke suite (`GET /health/ready`, auth check, feed read, SSV endpoint ping)

---

## 5. Observability, Alerting & Backups

- **Logs**: Structured JSON via Pino with `correlationId`, `userId` (hashed/masked), `route`, `latencyMs`. Never log raw passwords, OTPs, JWTs, or payment signatures.
- **Telemetry**: OpenTelemetry traces exported for slow DB queries (`> 200ms`) and external provider latencies (Razorpay, Khalti, eSewa, Gemini, AdMob).
- **Critical Alerts (Pager/Slack/Email)**:
  - `5xx` error rate `> 1%` for 3 min
  - `/health/ready` failure
  - BullMQ dead-letter queue (`DLQ`) depth `> 10`
  - AdMob SSV verification signature spike (`> 20` invalid/min)
  - Postgres connections `> 80%` max pool
- **Backup Verification**: Monthly automated restore test of production Postgres snapshot into an ephemeral staging instance.
