# Zoomle Fly — Performance Testing Plan

**Document Status**: Phase 1 Engineering Specification  
**Purpose**: Define Service Level Objectives (SLOs), profiling methodology, database/cache tuning targets, and client rendering budgets for Web and Mobile.

---

## 1. Backend API & Realtime SLO Targets

| Endpoint / Operation | p50 Target | p95 Target | p99 Target | Error Rate Budget |
| :--- | :---: | :---: | :---: | :---: |
| **Auth / Token Refresh** | `< 45 ms` | `< 120 ms` | `< 250 ms` | `< 0.1%` |
| **Home Feed (Cursor Page, Cached)** | `< 35 ms` | `< 110 ms` | `< 220 ms` | `< 0.1%` |
| **Home Feed (Cold DB Query)** | `< 90 ms` | `< 220 ms` | `< 400 ms` | `< 0.1%` |
| **Reels Feed & Metadata** | `< 40 ms` | `< 130 ms` | `< 250 ms` | `< 0.1%` |
| **Post / Comment Write** | `< 60 ms` | `< 180 ms` | `< 350 ms` | `< 0.1%` |
| **1-to-1 Chat Socket Delivery** | `< 35 ms` | `< 90 ms` | `< 180 ms` | `< 0.05%` |
| **Event Atomic Registration** | `< 70 ms` | `< 200 ms` | `< 380 ms` | `< 0.1%` *(excl. 409 full)* |
| **AdMob SSV Verification** | `< 50 ms` | `< 150 ms` | `< 300 ms` | `< 0.05%` |
| **Payment Order Creation** | `< 150 ms` | `< 450 ms` | `< 800 ms` | `< 0.1%` |
| **Dalle AI Text Query (TTFB)** | `< 400 ms` | `< 1,200 ms` | `< 2,500 ms` | `< 0.5%` |

---

## 2. Database & Cache Performance Standards

1. **Zero Unindexed Sequential Scans**: Every cursor-paginated list (`posts`, `reels`, `messages`, `notifications`, `audit_logs`) MUST have composite `(scope_id, created_at DESC, id DESC)` indexes verified via `EXPLAIN (ANALYZE, BUFFERS)`.
2. **N+1 Query Elimination**: Use Prisma `include` batching or explicit `IN (...)` loaders; enable Prisma query logging in staging to flag requests issuing `> 12` SQL queries.
3. **Connection Pooling**: PgBouncer / Neon pooler configured with transaction pooling for API pods and direct connection for migrations.
4. **Redis Cache Hit Ratio**: Target `>= 85%` hit rate on `admob_config`, `user_entitlements`, `feed_hot_cache`, and `verifier_keys`.
5. **BullMQ Backpressure**: Media transcode queue isolated in `apps/media-worker` so CPU-intensive FFmpeg jobs never starve API event loop (`event_loop_lag_p99 < 20 ms`).

---

## 3. Media & Video Streaming Targets

| Metric | Target | Verification Method |
| :--- | :---: | :--- |
| **Thumbnail / Image CDN TTFB** | `< 100 ms` | R2/CDN edge cache hit ratio `>= 90%` |
| **Reels Video First Frame (TTFF)** | `< 800 ms` (4G/Wi-Fi) | Preload next 2 HLS manifests in mobile Reels pager |
| **Rebuffering Ratio** | `< 1.0%` of watch time | Adaptive HLS ladder (`360p`, `720p`, `1080p`) |
| **FFmpeg Transcode Throughput** | `<= 1.5x` video duration | 60s Reel transcoded in `<= 90s` on `media-worker` |

---

## 4. Web Core Web Vitals (`Zoomle-Fly-Web`)

Measured via Lighthouse CI and Playwright Web Vitals hooks on `customer-web`, `super-admin`, and `advertiser-dashboard` in both Light and Dark themes:

- **LCP (Largest Contentful Paint)**: `<= 2.2s` (mobile throttled), `<= 1.2s` (desktop)
- **INP (Interaction to Next Paint)**: `<= 150 ms`
- **CLS (Cumulative Layout Shift)**: `<= 0.05` (reserve explicit aspect-ratio boxes for images, videos, and native ads)
- **JS Bundle Budget**: Initial route gzipped JS `<= 220 KB` for `customer-web`

---

## 5. Mobile Rendering & Resource Budgets (`Zoomle-Fly-Mobile`)

Profiled using React Native DevTools / Flipper / Android Systrace / Xcode Instruments on mid-tier hardware (e.g., Android Snapdragon 6xx/7xx 4GB RAM & iPhone 12/13):

| Metric | Target | Enforcement |
| :--- | :---: | :--- |
| **Cold App Start to Interactive Feed** | `<= 2.2s` | Lazy screen imports, cached auth + feed hydration |
| **Feed & Reels Scroll Frame Rate** | `>= 58 fps` (60fps target) | `FlashList` / virtualized `FlatList`, Reanimated worklets on UI thread |
| **Reels Memory Footprint (30 min scroll)** | `< 320 MB` RSS | Release offscreen video decoders (`windowSize=3`), max 1 active decoder |
| **Memory Leak Tolerance** | `0` monotonic heap growth | Profile 50-cycle Feed ↔ Reels ↔ Chat navigation loop |
| **APK / AAB / IPA Download Size** | `< 45 MB` compressed install | Hermes bytecode, WebP/AVIF assets, ProGuard/R8 shrinking |

---

## 6. Profiling Cadence

1. **Continuous (Phase 4–19)**: Query counts, bundle sizes, and API p95 logged in staging CI.
2. **Pre-Audit (Phase 20)**: Full backend profiling + k6 stress suite + Android/iOS memory & FPS trace captured and signed off prior to Phase 21 QA.
