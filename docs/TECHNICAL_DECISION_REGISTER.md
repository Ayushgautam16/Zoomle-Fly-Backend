# Zoomle Fly — Technical Decision Register (TDR-001 to TDR-012)

> **Document Status**: Phase 1 Engineering Decision Baseline  
> **Scope**: Formal technical trade-off records (`TDR-001` through `TDR-012`) governing `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`, and production infrastructure under the ₹3,80,000 Revised Quotation (80–110 day delivery schedule).

---

## Summary Index

| ID | Decision Title | Chosen Option | Status |
| :--- | :--- | :--- | :--- |
| **TDR-001** | Backend Architecture Style | Modular Monolith (`NestJS v12` + Isolated Workers) | Accepted |
| **TDR-002** | Video Storage & Transcoding Pipeline | Option A: Cloudflare R2 + Self-Managed FFmpeg `media-worker` (Adapter-Ready for CF Stream) | Accepted |
| **TDR-003** | Mobile Build & Development Workflow | Expo SDK 58 Custom Dev Builds (`expo-dev-client` + EAS) | Accepted |
| **TDR-004** | Managed PostgreSQL Provider | Neon Serverless Postgres (Launch/Scale) with RDS `ap-south-1` Portability | Accepted (Pending Client Infra Sign-off) |
| **TDR-005** | Redis Hosting & Queue Isolation | Upstash Redis (Cache/Rate-Limit) + Dedicated `noeviction` Redis for BullMQ | Accepted |
| **TDR-006** | India (`INR`) Payment Gateway | Razorpay (Primary) + Cashfree (Failover Adapter) | Accepted (Pending Client KYC) |
| **TDR-007** | Nepal (`NPR`) Payment Gateways | Dual Support: eSewa (ePay v2) + Khalti (ePayment v2) | Accepted (Pending Client KYC) |
| **TDR-008** | Dalle Text AI Upstream LLM | Gemini Flash-Lite (Primary) + OpenAI Economy (Fallback) | Accepted |
| **TDR-009** | Rewarded Ad-Free Reels Accounting | Cryptographic SSV Verified Ad Counts (`2/3/5` -> `10/20/30 min`) | Accepted |
| **TDR-010** | Web Surface Boundary Isolation | 3 Separate Origins & Host-Only Cookies (`zoomlefly.com`, `admin.*`, `ads.*`) | Accepted |
| **TDR-011** | Database Access & Integrity Layer | Prisma ORM + Parameterized Raw SQL & Deferred SQL Constraints | Accepted |
| **TDR-012** | UI Design System Architecture | Dual Light + Dark Semantic Token Architecture (Stitch Parity Day One) | Accepted |

---

## TDR-001: Modular Monolith (`NestJS v12`) vs. Microservices

- **Status**: Accepted
- **Context**: Zoomle Fly covers ~187 requirement points across 18 database domains (Social, 1:1 Chat, LMS, Events, Challenges 14A, Dalle AI, Payments, IAP, Custom Ads, AdMob SSV) within an 80–110 day delivery timeline.
- **Options Considered**:
  1. **Modular Monolith (`apps/api` NestJS v12 + `apps/worker` + `apps/media-worker`)**: Single unified codebase and ACID PostgreSQL database with strict NestJS module boundaries and transactional outbox decoupling.
  2. **Distributed Microservices**: Separate services and databases per domain (Auth, Social, Payments, Ads, Chat) communicating via gRPC/Kafka.
- **Decision**: Choose **Modular Monolith** with two physically separate worker executables (`apps/worker` for I/O jobs and `apps/media-worker` for CPU-bound FFmpeg).
- **Rationale**: Cross-domain invariants (atomic event capacity + registration, payment verification + ledger posting + subscription activation, user block + follow cleanup) execute inside single PostgreSQL ACID transactions without distributed Saga complexity or network-hop latency.
- **Trade-offs & Mitigations**: Requires discipline so modules do not reach directly into another module's internal tables; enforce ESLint boundary rules and cross-module communication through exported NestJS services or `outbox_events`.
- **Reversibility**: High. Any hot module (e.g., `MessagingModule` or `FeedModule`) can be extracted into a standalone deployment unit later because module interfaces are already encapsulated.

---

## TDR-002: Media Pipeline — Option A (R2 + Self-Managed FFmpeg) vs. Option B (Cloudflare Stream)

- **Status**: Accepted (Option A default; Option B behind `IVideoTranscoderProvider`)
- **Context**: Zoomle Fly supports 24h Stories, Reels (<= 90s), Long Videos (up to 60 min), and LMS Course Videos. At 50,000–100,000 users, video storage and delivery dominate monthly infrastructure spend.
- **Options Considered**:
  1. **Option A — Cloudflare R2 + Self-Managed FFmpeg (`apps/media-worker`) + CDN**: Store HLS segments on R2 (`$0.015/GB-mo`, `$0` egress); transcode inside isolated Docker workers.
  2. **Option B — Cloudflare Stream**: Managed transcode (`$0`), storage (`$5.00 / 1,000 min/mo`), and delivery (`$1.00 / 1,000 min delivered`).
- **Decision**: Default to **Option A (R2 + FFmpeg `media-worker`)** behind `IVideoTranscoderProvider`, keeping **Option B (CF Stream)** as a clean config swap.
- **Rationale**: At 10k users, Option A saves `~$165/mo` (`$298` vs `$463` total stack); at 100k users, Option A saves `~$1,980/mo` (`$2,082` vs `$4,062` total stack) because R2 charges `$0` egress and `$0.015/GB-mo` vs Stream's per-minute delivery billing.
- **Trade-offs & Mitigations**: Self-hosted FFmpeg introduces CVE patching and worker CPU management. Mitigate via isolated non-root `media-worker` container (`--cap-drop=ALL`, read-only rootfs, `-protocol_whitelist file,pipe`, `ffprobe` dimension/duration caps) and BullMQ concurrency limits.
- **Reversibility**: High. Both providers sit behind `IVideoTranscoderProvider` and `IStorageProvider` without changing mobile/web API contracts.

---

## TDR-003: Mobile Build Workflow — Expo SDK 58 Custom Dev Builds vs. Expo Go vs. Bare RN

- **Status**: Accepted
- **Context**: `Zoomle-Fly-Mobile` requires `react-native-google-mobile-ads` (Native, Interstitial, Banner, Rewarded + UMP + ATT), `expo-iap` (Play Billing `v9.1+` & Apple StoreKit 2), `expo-video`, and `expo-secure-store` under React Native `0.88.x` New Architecture.
- **Options Considered**:
  1. **Expo SDK 58 + Custom Dev Builds (`expo-dev-client` + EAS Build + CNG)**: Automated native project generation (`app.config.ts`) with full custom native SDK support.
  2. **Expo Go**: Pre-built sandbox app lacking custom C++/Kotlin/Swift monetization SDKs.
  3. **Bare React Native CLI**: Hand-maintained `android/` and `ios/` directories.
- **Decision**: Mandate **Expo SDK 58 Custom Dev Builds (`expo-dev-client` + EAS)** and **explicitly prohibit Expo Go**.
- **Rationale**: Expo Go physically cannot link AdMob or Play Billing/StoreKit 2 native binaries. Expo CNG (`app.config.ts` + config plugins) eliminates brittle manual `Info.plist`/`AndroidManifest.xml`/`build.gradle` drift compared to Bare RN while retaining full native capability.
- **Trade-offs & Mitigations**: Developers must rebuild the dev client binary whenever native packages change (and install local JDK 17, Xcode, CocoaPods). Mitigate with EAS Build caching and a pre-Phase 2 compatibility spike.
- **Reversibility**: Medium. Running `npx expo prebuild` ejects cleanly to standard Android/iOS projects at any point if bespoke native code requires it.

---

## TDR-004: Managed PostgreSQL — Neon Serverless Postgres vs. AWS RDS

- **Status**: Accepted (Pending Client Infra Sign-off)
- **Context**: PostgreSQL 16+ is the transactional source of truth for 86 tables across social, chat, financial ledgers, and entitlements.
- **Options Considered**:
  1. **Neon Serverless Postgres**: Usage-based compute (`$0.106/CU-hr`), storage (`$0.35/GB-mo`), built-in branching for staging/PR tests, and continuous WAL PITR.
  2. **AWS RDS for PostgreSQL (`ap-south-1` Mumbai)**: Fixed provisioned EC2-backed instance (`db.t4g.medium` ~$50–$80/mo + Multi-AZ ~$140+/mo + EBS/IOPS), lowest raw network RTT to Mumbai compute.
- **Decision**: Baseline on **Neon Postgres** for launch and staging agility (`~$19.80/mo` at 1k users, `~$81.60/mo` at 10k users), while keeping pure standard PostgreSQL 16 SQL/Prisma so **AWS RDS (`ap-south-1`)** is a drop-in swap at 50k+ steady-state scale.
- **Rationale**: At 1k–10k users, Neon eliminates idle Multi-AZ overhead and provides instant database branches for CI migration verification. At sustained 24/7 high load (50k–100k users where compute exceeds 3–6 CU 24/7 = `$252–$507/mo`), migrating via `pg_dump`/logical replication to reserved RDS `ap-south-1` reduces steady-state compute cost and keeps sub-2ms VPC RTT to Mumbai API pods.
- **Trade-offs & Mitigations**: Serverless cold starts and connection limits. Mitigate with pooled Neon endpoints (`PgBouncer`), minimum active compute > 0 in production, and explicit Prisma connection pool sizing.
- **Reversibility**: Very high (standard PostgreSQL 16 protocol; zero proprietary Neon SQL extensions used).

---

## TDR-005: Redis Hosting — Upstash Redis vs. Self-Hosted Redis 7+

- **Status**: Accepted
- **Context**: Redis powers four workloads: (1) feed/config caching, (2) sliding-window rate limits & idempotency, (3) `@socket.io/redis-adapter` Pub/Sub, and (4) BullMQ job queues.
- **Options Considered**:
  1. **Upstash Redis**: Managed serverless/fixed Pro (`$10–$75/mo`), TLS-ready, zero ops.
  2. **Self-Hosted Redis 7+ (`Docker` / Managed ElastiCache)**: Fixed VPS/container memory, explicit `AOF` + `maxmemory-policy` tuning, lower per-command cost for chatty BullMQ polling.
- **Decision**: Use **Upstash Fixed Pro** (`$10–$25/mo`) for launch cache/rate-limits, and isolate **BullMQ** onto a `noeviction` Redis instance (either Upstash Fixed/Dedicated with `noeviction` or a co-located managed Redis 7+ container in Mumbai) so BullMQ polling commands (`BRPOPLPUSH`/`BZPOPMIN`) do not inflate pay-per-command billing.
- **Rationale**: BullMQ workers generate millions of background polling commands per month even when queues are idle; pay-as-you-go per-command pricing (`$0.20 / 100k`) becomes expensive unless capped by a Fixed plan or self-hosted/ElastiCache instance. Moreover, cache eviction (`allkeys-lru`) conflicts with BullMQ's mandatory `noeviction` policy.
- **Trade-offs & Mitigations**: Two logical Redis connection URLs (`REDIS_CACHE_URL` and `REDIS_QUEUE_URL`) that can point to one Redis cluster in small environments and split cleanly at scale.
- **Reversibility**: Very high (standard `ioredis` TCP/TLS protocol).

---

## TDR-006: India (`INR`) Payment Gateway — Razorpay vs. Cashfree

- **Status**: Accepted (Pending Client Indian Entity KYC)
- **Context**: Zoomle Fly needs `INR` checkout on `apps/customer-web` (subscriptions) and `apps/advertiser-dashboard` (campaign invoices) supporting UPI Intent/QR, Cards, Netbanking, and Indian Wallets.
- **Options Considered**:
  1. **Razorpay**: Market-leading India developer experience, integer paise API matching Zoomle Fly's `BIGINT` minor units natively, strong UPI conversion, `$0` setup/AMC, `2.0% + 18% GST` (`2.36%` effective).
  2. **Cashfree**: Competitive `~1.95%–2.0% + GST` MDR, fast settlement cycles, decimal-rupee API (`order_amount`), `PAYMENT_SUCCESS_WEBHOOK` with timestamped HMAC.
- **Decision**: Implement **Razorpay as primary** and **Cashfree as built-in failover adapter** behind `PaymentGatewayAdapter`, switchable via Super Admin feature flag (`india_primary_gateway`).
- **Rationale**: Having both adapters behind one interface protects against single-gateway downtime or merchant onboarding delays while keeping `INR` minor-unit ledger logic identical (`paise`).
- **Trade-offs & Mitigations**: Cashfree requires decimal rupee serialization; isolate conversion (`BigInt` integer division/modulo) strictly at the Cashfree adapter boundary so IEEE-754 float drift never enters the ledger. Note: Both require an Indian legal entity/bank account (see `PAYMENT_PROVIDER_COMPARISON.md`).
- **Reversibility**: Instantaneous via Super Admin feature flag for new orders (existing pending orders continue settling on their originating gateway).

---

## TDR-007: Nepal (`NPR`) Payment Gateways — eSewa vs. Khalti

- **Status**: Accepted (Pending Client Merchant KYC)
- **Context**: Nepal-based consumers and Mr. Lokesh Rawal's domestic Nepal advertisers require native `NPR` payments without international card FX friction.
- **Options Considered**:
  1. **Dual Integration (eSewa ePay v2 + Khalti ePayment v2 / KPG-2)**
  2. **Single Gateway Only (eSewa OR Khalti)**
- **Decision**: Support **both eSewa (ePay v2) and Khalti (ePayment v2)** side-by-side at launch behind the unified `NepalPaymentProvider` abstraction.
- **Rationale**: eSewa holds the largest legacy wallet user base across Nepal (`NPR 20k–25k` setup + AMC), while Khalti offers modern S2S JSON APIs (`/epayment/initiate/` + `/epayment/lookup/` in `paisa`) and strong bank/ConnectIPS/mobile-banking coverage (`NPR 0–15k` setup). Supporting both maximizes checkout conversion and gives immediate resilience if one gateway undergoes maintenance.
- **Trade-offs & Mitigations**: Nepal mobile-data users frequently drop off before returning to `return_url`/`success_url`. Mitigate with mandatory S2S status verification (`eSewa status API` / `Khalti /lookup/`), a 5-minute BullMQ pending-order sweeper, and a rate-limited user "Check Payment Status" button.
- **Reversibility**: High (either gateway can be toggled off via Super Admin config without code changes).

---

## TDR-008: Dalle Text AI Upstream LLM — Gemini Flash-Lite vs. OpenAI Economy

- **Status**: Accepted
- **Context**: Dalle (`AI01`) is a text-only multilingual (`en`, `hi`, `ne`) assistant with strict daily quotas and no image/voice/DB-tool access. Cost predictability at 50k–100k users is critical.
- **Options Considered**:
  1. **Gemini Flash-Lite** (`~$0.25–$0.30` in / `$1.50–$2.50` out per 1M tokens): Strong native Devanagari (`hi`/`ne`) handling, fast TTFT streaming, `$3.80/mo` at 1k users and `$42.75/mo` at 10k users.
  2. **OpenAI Economy** (`~$0.10` in / `$0.50` out per 1M tokens): Ultra-low token cost (`~$11.70/mo` at 10k users, `~$130/mo` at 100k users), solid structured adherence.
  3. **Gemini Flash** (`~$0.75–$1.50` in / `$3.75–$7.50` out): Higher reasoning quality at `3x–4x` cost (`~$88–$175/mo` at 10k users).
- **Decision**: Default Dalle AI to **Gemini Flash-Lite** behind `IAiTextProvider`, with **OpenAI Economy** wired as circuit-breaker fallback (and optional cost-saving toggle), bounded by `max_output_tokens <= 600`, last-10-turn context cap, and strict daily quotas (`15–20` Free / `100–200` Premium).
- **Rationale**: Gemini Flash-Lite delivers excellent English/Hindi/Nepali fluency at sub-second SSE streaming latency while keeping 10k-user AI spend under `~$45/mo`.
- **Trade-offs & Mitigations**: Upstream rate limits or regional latency spikes; mitigated via 15s first-token timeout, circuit-breaker failover to OpenAI Economy, and non-charging of user quota on failed streams.
- **Reversibility**: Instantaneous via environment variable / `IAiTextProvider` config.

---

## TDR-009: Rewarded Ad-Free Reels Accounting — Verified Ad Counts vs. Raw Cumulative Seconds

- **Status**: Accepted
- **Context**: Non-Premium users can watch Google AdMob Rewarded Ads to unlock temporary Ad-Free Reels (`10 / 20 / 30 min` for `2 / 3 / 5` ads).
- **Options Considered**:
  1. **SSV Verified Ad Counts (`2 / 3 / 5` completed views -> fixed `10 / 20 / 30 min` server pass)**
  2. **Client-Reported `EARNED_REWARD` or Raw Cumulative Watch Seconds**
- **Decision**: Mandate **cryptographic Google AdMob SSV Verified Ad Counts** (`admob_ssv_events` deduplicated by `transaction_id`, ECDSA P-256 verified against `gstatic.com` keys), paired with a fixed-duration server-authoritative `ad_free_reels_entitlements` window (`10/20/30 min`, extendable up to configurable `60–120 min` cap).
- **Rationale**: Client-side `EARNED_REWARD` callbacks and client-counted cumulative ad seconds can be spoofed in seconds via modified APKs or clock manipulation. AdMob SSV does not report arbitrary fractional seconds of partial ad views — it issues a signed callback per completed rewarded view with a unique `transaction_id`. Counting verified SSV completions makes reward farming mathematically verifiable.
- **Trade-offs & Mitigations**: 1–3s propagation lag between ad close and Google SSV arrival. Mitigate via a brief Socket.IO (`ads:ssv_progress`) + 1.5s fallback poll spinner so UX feels responsive without trusting the client.
- **Reversibility**: Low-risk parameter tuning (Super Admin can adjust `requiredAds` and `durationMinutes` dynamically without app updates).

---

## TDR-010: Web Surface Isolation — Separate Domains & Host-Only Cookies vs. Single App

- **Status**: Accepted
- **Context**: `Zoomle-Fly-Web` serves three radically different privilege levels: public consumers (`customer-web`), internal operations/finance (`super-admin`), and external advertisers (`advertiser-dashboard`).
- **Options Considered**:
  1. **Three Isolated Next.js v16 Deployments on Dedicated Subdomains** (`zoomlefly.com`, `admin.zoomlefly.com`, `ads.zoomlefly.com`) with distinct host-only `HttpOnly` cookie names (`zf_cust_*`, `zf_adm_*`, `zf_adv_*`) and distinct JWT `aud` claims.
  2. **Single Next.js App with `/admin` and `/ads` Routes + Shared `.zoomlefly.com` Wildcard Cookie**.
- **Decision**: Deploy **three separate Next.js v16 apps on separate origins** with host-only cookies and zero cross-links from `customer-web` to `admin.zoomlefly.com`.
- **Rationale**: Any XSS vulnerability in UGC-heavy `customer-web` cannot leak or hijack Super Admin or Advertiser cookies/sessions, Super Admin JS bundles are completely invisible to public users, and WAF/IP allowlisting can be applied exclusively to `admin.zoomlefly.com`.
- **Trade-offs & Mitigations**: Three Vercel/container deployment targets instead of one; mitigated via Turborepo + `pnpm` workspace caching sharing `packages/ui`, `packages/api-client`, and `packages/localization`.
- **Reversibility**: Moderate (routes could be merged later if desired, though separation is a strict OWASP security best practice).

---

## TDR-011: Persistence Layer — Prisma ORM + Parameterized Raw SQL Constraints vs. Pure ORM

- **Status**: Accepted
- **Context**: Zoomle Fly combines standard CRUD domains (profiles, posts, communities, LMS) with strict concurrency and financial invariants (`SELECT ... FOR UPDATE` on event seats and payment orders, keyset cursor pagination, deferred double-entry zero-sum ledger triggers, partial unique indexes).
- **Options Considered**:
  1. **Hybrid: Prisma ORM + Raw SQL Migrations + `$queryRaw` / `$executeRaw`**
  2. **Pure Prisma ORM Only** (no raw SQL constraints/locks)
  3. **Pure Raw SQL / Knex Only**
- **Decision**: Adopt **Prisma ORM + Parameterized Raw SQL** (`$transaction` + `$queryRaw` for `SELECT ... FOR UPDATE`, plus SQL-authored deferred `CONSTRAINT TRIGGER`s and partial unique indexes inside Prisma migrations).
- **Rationale**: Prisma delivers high velocity and full TypeScript safety for 86 tables, while raw SQL inside `migrations/` and `$queryRaw` guarantees rock-solid concurrency safety (zero event overbooking, zero double-settled payments, mathematically balanced `ledger_entries`).
- **Trade-offs & Mitigations**: Raw SQL queries bypass Prisma type generation; isolate all `$queryRaw` calls inside dedicated repository methods with integration tests against real PostgreSQL 16 (never mocked DBs for concurrency/ledger tests).
- **Reversibility**: High (all queries remain standard PostgreSQL SQL).

---

## TDR-012: UI Design System — Dual Light + Dark Semantic Token Architecture vs. Light-Only Launch

- **Status**: Accepted
- **Context**: The Revised Quotation and Stitch project (`7090709111570468803`) require parity across both Light (`#F6F8FB` / `#FFFFFF` / `#1756D1`) and Dark (`#0F1419` / `#161D26` / `#3B82F6`) themes across Web and Mobile, plus Devanagari (`Noto Sans Devanagari`) support for Hindi/Nepali.
- **Options Considered**:
  1. **Dual-Theme Semantic Tokens from Phase 2 Day One** (`packages/ui` CSS variables + `Zoomle-Fly-Mobile` NativeWind theme tokens).
  2. **Hardcoded Light Hex Colors First, Dark Mode Retrofitted Later**.
- **Decision**: Mandate **Dual Light + Dark Semantic Tokens (`bg.canvas`, `bg.surface`, `bg.elevated`, `text.primary`, `border.hairline`, `accent.primary`) from Phase 2 Day One** across all 3 Web apps and Mobile, enforcing `0px` media corners, `48px` touch targets, and zero gradients/glassmorphism.
- **Rationale**: Retrofitting Dark Mode onto 60+ screens after feature completion creates massive QA regressions, unreadable text contrast bugs, and duplicated effort. Semantic tokens let every component support `System | Light | Dark` automatically at zero extra feature cost.
- **Trade-offs & Mitigations**: Requires generating/verifying Dark Mode Stitch parity for the ~39 flow screens currently only drafted in Light Mode; handled cleanly via shared CI visual lint/checklists and token-only ESLint rules forbidding raw hex literals in feature components.
- **Reversibility**: N/A — foundational design-system architecture.
