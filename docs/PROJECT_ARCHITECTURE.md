# Zoomle Fly — Project Architecture

## 1. Architectural Overview

Zoomle Fly employs a **Three-Repository Modular Monolith + Isolated Worker Plane** architecture designed for high velocity within an 80–110 day delivery schedule, strict domain isolation, horizontal scalability, and clean operational boundaries across 5 client surfaces.

```text
  [Android RN]   [iOS RN]   [Customer Web]   [Super Admin]   [Advertiser Dashboard]
       \            |             |                 |                 /
        +-----------+-------------+-----------------+----------------+
                                  |
                      Edge: TLS 1.3 · WAF · Rate Limit · CORS
                                  |
                +-----------------+-----------------+
                |                                   |
     [NestJS API (`apps/api`)]         [Socket.IO Realtime Gateway]
       REST /api/v1/* + Webhooks        @socket.io/redis-adapter
                |                                   |
                +-----------------+-----------------+
                                  |
          +-----------------------+-----------------------+
          |                       |                       |
   [PostgreSQL 16+]          [Redis 7+]            [S3 / R2 + CDN]
  Source of Truth         Cache · PubSub · Queues   Media & HLS Assets
                                  |
                +-----------------+-----------------+
                |                                   |
     [BullMQ Worker (`apps/worker`)]     [FFmpeg Worker (`apps/media-worker`)]
```

---

## 2. Core Architectural Principles

1. **Modular Monolith Backend (`apps/api`)**:
   - All business domains live as strongly encapsulated NestJS feature modules (`auth`, `users`, `social`, `feed`, `posts`, `stories`, `videos`, `channels`, `media`, `messaging`, `notifications`, `communities`, `learning`, `events`, `challenges`, `ai`, `payments`, `subscriptions`, `custom-ads`, `admob`, `admin`) sharing a single PostgreSQL primary database, unified transaction boundaries, and `@zoomle/contracts` types.
   - Modules communicate via exported NestJS service interfaces (in-process) or the **Transactional Outbox** (`outbox_events` → BullMQ), eliminating distributed-transaction overhead while remaining extraction-ready if a module scales independently later.
2. **Isolated Compute Planes (`apps/worker` & `apps/media-worker`)**:
   - **`apps/worker`** handles async I/O jobs: push notifications (FCM/APNs), transactional email/SMS, story 24h cleanup, AdMob Reporting API sync, subscription renewal reconciliation, and outbox fan-out.
   - **`apps/media-worker`** runs CPU-intensive **FFmpeg** video transcoding, HLS segmentation, and thumbnail generation in isolated worker containers so heavy media jobs never degrade API P95 latency.
3. **Strict Web Application Isolation (`Zoomle-Fly-Web`)**:
   - `customer-web`, `super-admin`, and `advertiser-dashboard` share UI primitives (`packages/ui`) and typed clients (`packages/api-client`), yet deploy as **three separate Next.js v16 applications** on distinct origins/domains with separate cookie names, separate JWT audiences (`aud`), and separate NestJS auth guards.
4. **Direct-to-Object-Storage Media Flow**:
   - Clients never proxy multi-megabyte media uploads through NestJS memory. Clients request a short-lived pre-signed PUT URL from `/api/v1/media/presign`, upload directly to S3/R2, and call `/api/v1/media/complete`, which triggers `media-worker` verification and processing.
5. **Server-Authoritative Monetization & Security**:
   - Zero client trust for prices, subscription status, challenge answers, event seat counts, or AdMob reward grants.
   - Strict separation between **India (`INR`)** and **Nepal (`NPR`)** financial ledgers.
   - Mandatory **Google AdMob SSV (ECDSA P-256 SHA-256)** verification before activating Ad-Free Reels passes.

---

## 3. NestJS Module Dependency & Request Lifecycle

1. **Edge & Middleware**: Helmet security headers → Correlation ID (`X-Correlation-Id`) → Pino HTTP logging → CORS strict origin allowlist → Body parser (preserving `rawBody` buffer exclusively for payment webhook HMAC verification).
2. **Guards & Interceptors**:
   - `JwtAuthGuard` / `RealmGuard` (`customer` vs `admin` vs `advertiser`).
   - `RateLimitGuard` (Redis sliding window per IP + `userId`).
   - `IdempotencyInterceptor` (`Idempotency-Key` header cached in Redis/PG for payments, chat, rewards, registrations).
   - `ValidationPipe` (strict DTO whitelisting, stripping unknown fields).
3. **Service & Persistence Layer**:
   - Prisma ORM for ergonomic typed queries + `$transaction` / `$queryRaw` for row locks (`SELECT ... FOR UPDATE`), keyset cursor pagination, and atomic counter updates.
4. **Uniform Error Envelope**:
   - Global `HttpExceptionFilter` normalizes all errors to `{ error: { code, message, correlationId, details } }`.

---

## 4. Security Architecture Summary

- **Mobile Tokens**: Stored exclusively in hardware-backed `expo-secure-store` (Keychain on iOS, EncryptedSharedPreferences/Keystore on Android).
- **Web Sessions**: `HttpOnly`, `Secure`, `SameSite=Lax` cookies for Admin and Advertiser sessions (and BFF/secure token handling for Customer Web), mitigating XSS token theft.
- **Secrets Management**: Zero secrets committed to Git (`Gitleaks` pre-commit/CI gate); runtime secrets injected via environment / Secret Manager; fail-closed startup validation (`zod` env schema) refusing boot if signing keys or webhook secrets are absent.
- **Row-Level Enforcement**: Block checks, private profile checks, community roles, and 1:1 participant checks enforced in backend services on every query—never solely hidden in UI.
