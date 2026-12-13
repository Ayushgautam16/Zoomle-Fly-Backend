# Zoomle Fly — Scalability Plan

## 1. Growth Horizons & Target Load Profiles

| Stage | Monthly Active Users (MAU) | Peak Concurrent Sockets | Target Infra Footprint |
| :--- | :--- | :--- | :--- |
| **Launch (Phase 7)** | 5,000 – 25,000 | ~1,500 | 1–2 API pods, 1 Worker pod, 1 Media-Worker pod, Managed PG16 (2–4 vCPU), Redis 7, Cloudflare R2 + CDN |
| **Growth** | 25,000 – 250,000 | ~15,000 | Autoscale API pods (3–8 behind LB), dedicated Socket.IO cluster if needed, PG Read Replica, 2–4 Media-Worker pods |
| **Scale** | 250,000 – 1,000,000+ | 50,000+ | PG connection pooling (PgBouncer), partitioned hot tables (`messages`, `notifications`, `custom_ad_events`), optional feed fan-out or Cloudflare Stream migration |

---

## 2. Horizontal Scaling by Layer

### 2.1 Stateless API & Socket.IO (`apps/api`)
- All REST endpoints are 100% stateless (JWT + Redis cache + PostgreSQL). Adding API containers behind Nginx/ALB scales REST throughput linearly.
- Socket.IO scales horizontally via `@socket.io/redis-adapter` using sticky sessions (`ip_hash` or cookie affinity at the load balancer for handshake upgrade). If chat traffic grows disproportionately, `RealtimeGateway` can be booted as a standalone NestJS entry point from the same codebase without rewriting modules.

### 2.2 Media & Video Delivery (`apps/media-worker` + R2/CDN)
- Video streaming bandwidth bypasses origin servers entirely: HLS `.m3u8` manifests and `.ts`/`.m4s` segments are served directly from **Cloudflare R2 + CDN** (zero egress fee on R2).
- `media-worker` scales independently on CPU-optimized nodes driven by BullMQ `media.transcode` queue depth. Should video volume exceed self-hosted FFmpeg capacity, the `VideoPipelineAdapter` interface allows swapping to **Cloudflare Stream** (`$5/1000 min stored + $1/1000 min delivered`) with zero client changes.

### 2.3 PostgreSQL Scaling Path
1. **Phase 1 (Immediate)**: Keyset cursor pagination, partial indexes (`DATABASE_INDEXING_STRATEGY.md`), and `PgBouncer` transaction-mode pooling before connection counts exceed 200.
2. **Phase 2 (Growth)**: Route read-heavy queries (`GET /feed/explore`, `GET /videos`, `GET /courses`, `GET /admin/payments/ledgers`, analytics) to a **PostgreSQL Read Replica** while keeping writes, `FOR UPDATE` transactions, and auth on Primary.
3. **Phase 3 (High Volume)**: Range-partition `messages`, `notifications`, `custom_ad_events`, and `admob_reward_events` monthly by `created_at`.

### 2.4 Redis Scaling Path
- Separate Redis usage logically or physically between **ephemeral cache** (`allkeys-lru`) and **BullMQ/rate-limit persistence** (`noeviction` + AOF `appendfsync everysec`) so cache growth can never evict queued background jobs or payment outbox triggers.

### 2.5 Web Apps (`Zoomle-Fly-Web`)
- `customer-web` uses Next.js v16 SSR + edge/CDN caching for public SEO pages (`/p/:id`, `/courses/:slug`, `/events/:id`) and client-side TanStack Query caching for authenticated feeds.
- `super-admin` and `advertiser-dashboard` run on isolated lightweight containers/serverless targets with independent autoscaling.

---

## 3. Bottleneck Monitoring & Early Warning Thresholds
- **API P95 Latency > 300ms** → Inspect `pg_stat_statements` + OpenTelemetry traces.
- **BullMQ `media.transcode` wait > 120s** → Scale `media-worker` replicas.
- **PostgreSQL CPU > 70% sustained** → Offload Explore/Search/Admin reporting reads to Read Replica.
- **Outbox Lag (`NOW() - MIN(created_at)` for `pending`) > 10s** → Scale `apps/worker` or inspect downstream push/LLM throttling.
