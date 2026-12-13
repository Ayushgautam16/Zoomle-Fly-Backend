# Zoomle Fly — System Architecture Diagrams

> **Document Status**: Phase 1 Canonical Architecture Specification  
> **Scope Alignment**: Revised ₹3,80,000 Quotation (10 Dec 2026) — Complete 17-Diagram Reference Set  
> **Mermaid Compliance**: All diagrams use strict `flowchart` / `sequenceDiagram` syntax with quoted special-character labels and zero HTML tags.

---

## Diagram Index

1. [Overall System Context](#1-overall-system-context)
2. [Application Containers](#2-application-containers)
3. [Backend Module Dependencies](#3-backend-module-dependencies)
4. [Authentication Flow](#4-authentication-flow)
5. [Zero-Trust Authorization & Realm Isolation](#5-zero-trust-authorization--realm-isolation)
6. [API Communication & OpenAPI Client Gen](#6-api-communication--openapi-client-gen)
7. [Database Access & Least-Privilege Roles](#7-database-access--least-privilege-roles)
8. [Realtime Socket.IO Messaging](#8-realtime-socketio-messaging)
9. [Direct Media Upload & FFmpeg HLS Pipeline](#9-direct-media-upload--ffmpeg-hls-pipeline)
10. [Custom & AdMob Advertisement Delivery + Arbitration](#10-custom--admob-advertisement-delivery--arbitration)
11. [India/Nepal Payment Verification & Ledger Flow](#11-indianepal-payment-verification--ledger-flow)
12. [Cross-Platform Subscription Entitlement Management](#12-cross-platform-subscription-entitlement-management)
13. [Google AdMob Server-Side Verification (SSV)](#13-google-admob-server-side-verification-ssv)
14. [Notification Delivery (Outbox -> BullMQ -> FCM/APNs)](#14-notification-delivery-outbox---bullmq---fcmapns)
15. [Super Admin MFA & Audited Access](#15-super-admin-mfa--audited-access)
16. [Production Deployment Topology](#16-production-deployment-topology)
17. [Backup & Disaster Recovery Flow](#17-backup--disaster-recovery-flow)

---

## 1. Overall System Context

High-level actor and external-provider boundaries around the Zoomle Fly platform (excluding out-of-scope modules such as group/voice/video calling, creator payouts, local business directory, RTB, and AdSense).

```mermaid
flowchart TB
    subgraph Actors["Platform Actors"]
        U["End Users (Android / iOS / Customer Web)"]
        ADV["Custom Advertisers (ads.zoomlefly.com)"]
        ADM["Operations & Finance Staff (admin.zoomlefly.com)"]
    end

    ZF["Zoomle Fly Platform (Backend API, Workers, Web, Mobile)"]

    subgraph External["External Services & Gateways"]
        PAY_IN["India Gateways (Razorpay / Cashfree INR)"]
        PAY_NP["Nepal Gateways (eSewa / Khalti NPR)"]
        STORE["App Stores (Google Play Billing & Apple StoreKit 2)"]
        ADMOB["Google AdMob (SDK, UMP, SSV Keys, Reporting API)"]
        PUSH["Push & Comms (FCM, APNs, SMTP, India/Nepal SMS)"]
        LLM["Upstream Text LLM (Gemini Flash-Lite / OpenAI Economy)"]
        CDN["Object Storage & CDN (Cloudflare R2 / S3)"]
    end

    U -->|"Browse, Post, Chat, Learn, Subscribe"| ZF
    ADV -->|"Campaigns, Creatives, INR/NPR Invoices"| ZF
    ADM -->|"Moderation, AdOps, Ledgers, Configs"| ZF

    ZF <-->|"Orders, Verify & Webhooks (INR)"| PAY_IN
    ZF <-->|"Forms, Initiate & S2S Lookup (NPR)"| PAY_NP
    ZF <-->|"RTDN, ASSN v2 & Store APIs"| STORE
    ZF <-->|"SSV ECDSA Verify & Reporting Sync"| ADMOB
    ZF -->|"Push, OTP SMS & Transactional Email"| PUSH
    ZF <-->|"Dalle Text-Only SSE Prompts"| LLM
    ZF <-->|"Presigned Uploads & HLS Streaming"| CDN
```

---

## 2. Application Containers

Container-level runtime topology across the three Git repositories (`Zoomle-Fly-Mobile`, `Zoomle-Fly-Web`, `Zoomle-Fly-Backend`).

```mermaid
flowchart TB
    subgraph MobileRepo["Zoomle-Fly-Mobile (Expo SDK 58 / RN 0.88 New Arch)"]
        AND["Android App (Custom Dev Build / AAB)"]
        IOS["iOS App (Custom Dev Build / IPA)"]
    end

    subgraph WebRepo["Zoomle-Fly-Web (Next.js v16 / React 19.3)"]
        CWEB["apps/customer-web (zoomlefly.com)"]
        SADM["apps/super-admin (admin.zoomlefly.com)"]
        ADVD["apps/advertiser-dashboard (ads.zoomlefly.com)"]
    end

    EDGE["Edge Proxy / Cloudflare WAF (TLS 1.3 · Rate Limit · CORS)"]

    subgraph BackendRepo["Zoomle-Fly-Backend (Node 26 LTS / NestJS v12)"]
        API["apps/api (HTTP REST + Socket.IO Gateway)"]
        WRK["apps/worker (BullMQ I/O & Cron Worker)"]
        MED["apps/media-worker (Isolated FFmpeg 7+ Container)"]
    end

    subgraph Persistence["Stateful Data & Storage"]
        PG[("PostgreSQL 16+ (Primary Source of Truth)")]
        RED[("Redis 7+ (Cache, Rate Limit, Pub/Sub, BullMQ)")]
        R2[("Cloudflare R2 / S3 (Quarantine, Public, Private, Backups)")]
    end

    AND --> EDGE
    IOS --> EDGE
    CWEB --> EDGE
    SADM --> EDGE
    ADVD --> EDGE

    EDGE -->|"HTTPS /api/v1/* & WSS /ws"| API

    API --> PG
    API --> RED
    API -.->|"Issue Presigned PUT/GET"| R2
    AND -.->|"Direct Upload & HLS Stream"| R2
    IOS -.->|"Direct Upload & HLS Stream"| R2
    CWEB -.->|"Direct Upload & HLS Stream"| R2

    RED -->|"BullMQ Queues"| WRK
    RED -->|"media.transcode & image-optimize"| MED
    WRK --> PG
    MED --> PG
    MED -->|"Read Quarantine / Write Clean HLS"| R2
```

---

## 3. Backend Module Dependencies

Encapsulated NestJS v12 Modular Monolith layout inside `Zoomle-Fly-Backend/apps/api/src/modules/` with strict cross-module service boundaries and outbox decoupling.

```mermaid
flowchart LR
    subgraph CrossCutting["Shared Core & Packages"]
        AUTH["AuthModule"]
        SEC["packages/security (Argon2id, JWT, HMAC, ECDSA)"]
        DB["packages/database (Prisma + Raw SQL)"]
        PRV["packages/providers (R2, Payments, IAP, LLM, AdMob)"]
        OUT["Outbox & Events Bus"]
    end

    subgraph SocialCore["Social & Content Domain"]
        USR["UsersModule (Profiles, Privacy, Blocks)"]
        SOC["SocialGraphModule (Follows, Requests)"]
        POST["PostsModule & FeedModule"]
        STR["StoriesModule (24h)"]
        VID["ChannelsModule & VideosModule (Reels/Long)"]
        MED["MediaModule (Presign & Complete)"]
        SRCH["SearchModule"]
    end

    subgraph Engage["Engagement & Ecosystem"]
        MSG["MessagingModule (1:1 Chat + Lock)"]
        NOTIF["NotificationsModule"]
        COMM["CommunitiesModule"]
        LMS["LearningModule"]
        EVT["EventsModule"]
        CHAL["ChallengesModule (Sec 14A)"]
        AI["AiModule (Dalle Text AI)"]
    end

    subgraph Monetize["Monetization & Operations"]
        PAY["PaymentsModule (INR / NPR)"]
        SUB["SubscriptionsModule (Web + IAP)"]
        CADS["CustomAdsModule"]
        ADMOB["AdmobModule (Config, SSV, Reporting)"]
        ADM["AdminModule (RBAC, Audit, Moderation)"]
    end

    AUTH --> SEC
    AUTH --> DB
    USR --> AUTH
    SOC --> USR
    POST --> USR
    POST --> SOC
    POST --> MED
    STR --> MED
    VID --> MED
    SRCH --> USR
    SRCH --> POST

    MSG --> USR
    MSG --> SOC
    MSG --> MED
    MSG --> OUT
    COMM --> USR
    LMS --> MED
    EVT --> OUT
    CHAL --> OUT
    AI --> SUB

    PAY --> PRV
    PAY --> DB
    PAY --> OUT
    SUB --> PAY
    SUB --> PRV
    CADS --> MED
    CADS --> PAY
    CADS --> SUB
    ADMOB --> SUB
    ADMOB --> PRV
    ADM --> AUTH
    ADM --> PAY
    ADM --> CADS
    ADM --> ADMOB
    NOTIF --> OUT
```

---

## 4. Authentication Flow

End-to-end registration, OTP verification, login, rotating refresh token family reuse detection, and immediate `jti` revocation across Mobile and Web surfaces.

```mermaid
sequenceDiagram
    autonumber
    participant C as "Client (Mobile / Customer Web)"
    participant API as "NestJS AuthModule"
    participant RED as "Redis 7+ (OTP, RateLimit, Revoked JTI)"
    participant PG as "PostgreSQL 16+ (users, user_sessions)"
    participant WRK as "BullMQ Worker (Email / SMS)"

    C->>API: POST /api/v1/auth/register (Idempotency-Key)
    API->>PG: INSERT users (PENDING_VERIFICATION, Argon2id hash)
    API->>RED: SET HMAC-SHA256(OTP) TTL 600s + rate counter
    API->>WRK: Enqueue notifications.otp
    API-->>C: 201 Created (verificationChannel, expiresInSec)

    C->>API: POST /api/v1/auth/verify-otp (identifier, otp)
    API->>RED: Fetch & timingSafeEqual verify OTP hash
    API->>PG: BEGIN TX — Set user ACTIVE + INSERT session & token_family
    API-->>C: 200 OK (Access JWT 15m + Refresh 30d / HttpOnly Cookies)

    Note over C,PG: Refresh Rotation & Reuse Detection
    C->>API: POST /api/v1/auth/refresh (refreshToken / Cookie)
    API->>PG: Lookup SHA-256(refreshToken) row FOR UPDATE
    alt Token already rotated (Reuse Detected)
        API->>PG: Revoke entire family_id immediately
        API->>RED: Mark active jti revoked + emit security alert
        API-->>C: 401 UNAUTHORIZED (Force Re-Login)
    else Valid unrotated token
        API->>PG: Mark old token used + issue rotated token in family_id
        API-->>C: 200 OK (New Access JWT + New Refresh Token)
    end
```

---

## 5. Zero-Trust Authorization & Realm Isolation

Strict boundary separation across all four client audiences (`zoomlefly-mobile`, `zoomlefly-web`, `zoomlefly-advertiser`, `zoomlefly-admin`), followed by RBAC and resource-ownership ABAC checks inside NestJS.

```mermaid
flowchart TB
    subgraph Surfaces["4 Isolated Client Origins & Transports"]
        M["Mobile App (Bearer JWT in expo-secure-store · aud: zoomlefly-mobile)"]
        CW["zoomlefly.com (zf_cust_at / zf_cust_rt HttpOnly · aud: zoomlefly-web)"]
        AD["ads.zoomlefly.com (zf_adv_at / zf_adv_rt HttpOnly · aud: zoomlefly-advertiser)"]
        SA["admin.zoomlefly.com (zf_adm_at / zf_adm_rt + MFA · aud: zoomlefly-admin)"]
    end

    subgraph Pipeline["NestJS Zero-Trust Request Pipeline"]
        CSRF["Origin / Sec-Fetch-Site / CSRF Validation"]
        JWT["JwtAuthGuard (Verify EdDSA/RS256 + Redis JTI Revocation)"]
        AUD["RealmGuard (Reject Cross-Audience Token with 403 AUTH_REALM_MISMATCH)"]
        RBAC["RolesGuard (USER, ADVERTISER, SUPPORT, MODERATOR, AD_OPS_ADMIN, FINANCE_ADMIN, SUPER_ADMIN)"]
        ABAC["Service Ownership & Block Guard (authorId, advertiserId, user_blocks, community_members)"]
    end

    M --> JWT
    CW --> CSRF --> JWT
    AD --> CSRF --> JWT
    SA --> CSRF --> JWT

    JWT --> AUD --> RBAC --> ABAC
```

---

## 6. API Communication & OpenAPI Client Gen

Contract-first API development flow keeping `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, and `Zoomle-Fly-Mobile` strictly synchronized via `OPENAPI_SPEC.yaml`.

```mermaid
flowchart LR
    CTRL["NestJS Controllers & DTOs (class-validator + @nestjs/swagger)"] -->|"CI Export & Validate"| SPEC["docs/OPENAPI_SPEC.yaml (OpenAPI 3.1.0)"]
    SPEC -->|"Contract Diff & Spectral Lint Gate"| CI["GitHub Actions Schema Check"]
    SPEC -->|"openapi-typescript / Codegen"| WEB_SDK["Zoomle-Fly-Web/packages/api-client (TanStack Query Hooks)"]
    SPEC -->|"Typed Fetch/Axios Client Gen"| MOB_SDK["Zoomle-Fly-Mobile/src/services/api (Bearer + Refresh Lock)"]

    WEB_SDK -->|"credentials: include + Idempotency-Key"| API_GW["NestJS /api/v1/*"]
    MOB_SDK -->|"Bearer JWT + Idempotency-Key"| API_GW
    API_GW -->|"Uniform { data, pagination, meta } / { error }"| WEB_SDK
    API_GW -->|"Uniform { data, pagination, meta } / { error }"| MOB_SDK
```

---

## 7. Database Access & Least-Privilege Roles

Logical PostgreSQL 16+ access isolation separating migration/DDL privileges, online OLTP API reads/writes, async worker processing, and immutable financial ledger / audit protection.

```mermaid
flowchart TB
    subgraph Callers["Database Clients"]
        MIG["CI/CD Migration Runner (prisma migrate deploy)"]
        API_APP["apps/api (Online OLTP Pool)"]
        WRK_APP["apps/worker & apps/media-worker"]
        BI["Read-Only Ops / Reporting Queries"]
    end

    subgraph Roles["PostgreSQL Least-Privilege Roles"]
        R_MIG["zf_migrator (DDL Owner for Expand-and-Contract Migrations)"]
        R_API["zf_api_rw (DML Only — No DDL, No TRUNCATE)"]
        R_WRK["zf_worker_rw (Scoped to Outbox, Jobs, AdMob Sync, Media Status)"]
        R_RO["zf_readonly (SELECT Only on Non-Secret Views)"]
    end

    subgraph Guardrails["Schema Integrity & Append-Only Triggers"]
        TRIG_LED["Deferred Trigger: SUM(debits) = SUM(credits) per currency"]
        IMM_AUD["Trigger / Permission Guard: Block UPDATE/DELETE on ledger_* & audit_logs"]
        POOL["PgBouncer / Prisma Pool (sslmode=require, statement_timeout)"]
    end

    MIG --> R_MIG --> POOL
    API_APP --> R_API --> POOL
    WRK_APP --> R_WRK --> POOL
    BI --> R_RO --> POOL

    POOL --> TRIG_LED
    POOL --> IMM_AUD
```

---

## 8. Realtime Socket.IO Messaging

Horizontal 1:1 direct messaging over Socket.IO with Redis Pub/Sub adapter, canonical user-pair uniqueness, bidirectional block checks, Messaging Lock enforcement (`423` / payload redaction), and offline push fallback.

```mermaid
flowchart LR
    S["Sender Client (Mobile / Customer Web)"] -->|"message:send (clientMessageId)"| GW1["API Pod 1 (Socket.IO /ws)"]
    GW1 --> JWT_WS["Verify JWT + JTI + Session"]
    JWT_WS --> BLK{"Blocked in user_blocks?"}
    BLK -- "Yes" --> ERR_BLK["Reject 403 USER_BLOCKED"]
    BLK -- "No" --> REQ{"REQUEST_PENDING & >=3 Unanswered?"}
    REQ -- "Yes" --> ERR_REQ["Reject 403 REQUEST_WAIT_FOR_ACCEPT"]
    REQ -- "No" --> PG_TX["PG TX: Dedup (convId, senderId, clientMessageId) + Insert Message"]

    PG_TX --> ACK["Ack message:new to Sender"]
    PG_TX --> PUB["@socket.io/redis-adapter Pub/Sub"]
    PG_TX --> OUT["Insert outbox_events (In Same TX)"]

    PUB --> GW2["API Pod 2 (Socket.IO /ws)"]
    GW2 --> LOCK{"Recipient Messaging Lock Active?"}
    LOCK -- "Unlocked Session" --> REC_FULL["Emit Full message:new to Recipient"]
    LOCK -- "Locked (No Unlock Token)" --> REC_MASK["Emit Redacted { conversationId, hasNewMessage: true }"]

    OUT -->|"If Recipient Offline"| PUSH_Q["BullMQ notifications.push (Mask Preview if Locked)"]
```

---

## 9. Direct Media Upload & FFmpeg HLS Pipeline

Zero-API-buffering direct upload to Quarantine object storage, followed by isolated container magic-byte inspection, EXIF stripping, multi-bitrate FFmpeg HLS transcoding, and signed delivery for private assets.

```mermaid
sequenceDiagram
    autonumber
    participant C as "Mobile / Web Client"
    participant API as "NestJS MediaModule"
    participant S3Q as "S3 / R2 (quarantine/)"
    participant PG as "PostgreSQL (media_assets)"
    participant Q as "Redis BullMQ (media.transcode)"
    participant MW as "Isolated media-worker (FFmpeg 7+)"
    participant S3P as "S3 / R2 (public-media/ & private-media/)"

    C->>API: POST /api/v1/media/presign (usageContext, mimeType, sizeBytes, sha256)
    API->>PG: INSERT media_assets (status = PRESIGNED)
    API-->>C: 201 Created (mediaId, presignedPutUrl, expires 15m)
    C->>S3Q: HTTP PUT Binary Directly to quarantine/
    S3Q-->>C: 200 OK (ETag)
    C->>API: POST /api/v1/media/:mediaId/complete (Idempotency-Key)
    API->>S3Q: HEAD Object (Verify Content-Length & Presence)
    API->>PG: UPDATE media_assets (UPLOADED) + INSERT media_processing_jobs (QUEUED)
    API->>Q: Enqueue Job (mediaId, quarantineKey)
    API-->>C: 202 Accepted (status = VALIDATING)

    MW->>Q: Consume Job (Non-Root, Read-Only RootFS, -protocol_whitelist file,pipe)
    MW->>S3Q: Stream Raw File from quarantine/
    MW->>MW: Verify Magic Bytes + ffprobe Bounds + Strip EXIF/Metadata
    alt Invalid or Malicious File
        MW->>S3Q: Delete Quarantine Object
        MW->>PG: UPDATE status = REJECTED
    else Valid Video / Image
        MW->>MW: Transcode HLS (360p/480p/720p/1080p) + Extract Poster JPG
        MW->>S3P: Upload HLS Segments, master.m3u8 & Poster (Delete Quarantine)
        MW->>PG: UPDATE status = READY + Publish Progress via Redis Pub/Sub
        C->>API: GET /api/v1/media/:mediaId/signed-url (For Private/LMS Assets)
        API-->>C: 200 OK (Short-Lived Signed URL)
    end
```

---

## 10. Custom & AdMob Advertisement Delivery + Arbitration

Unified ad arbitration respecting Google UMP/ATT consent, Paid Premium suppression, Rewarded Ad-Free Reels windows, feed slot spacing (AdMob Native at positions 5 & 10; Custom Ads spaced cleanly without collision), and MRC-aligned signed impression/click tracking.

```mermaid
flowchart TB
    REQ["Client Feed / Reels Request"] --> ENT{"Subscription isPremium = true?"}
    ENT -- "Yes" --> NO_ADS["Suppress All AdMob & Custom Ads"]
    ENT -- "No" --> SURF{"Surface Type?"}

    SURF -- "Home / Explore Feed" --> FEED_CAD["Check Active Custom Feed Ads (Location + Category Match)"]
    FEED_CAD --> SPACE["Place Custom Ad at Non-Colliding Slot (e.g. Index 3/8/15 · >=4 Organic Spacing)"]
    SPACE --> UMP_F{"AdMob UMP Consent & nativeFeedEnabled?"}
    UMP_F -- "Yes" --> ADM_F["Client Renders AdMob Native Cards at Positions 5 & 10"]
    UMP_F -- "No" --> ORG_F["Organic Feed Only"]

    SURF -- "Reels Player" --> AF_CHK{"Active Ad-Free Reels Pass (expiresAt > now)?"}
    AF_CHK -- "Yes" --> SUP_REELS["Suppress Reels Interstitial & Reels Custom Ads (Show Countdown Badge)"]
    AF_CHK -- "No" --> REEL_TIMER["Run Foreground Active Watch Timer (~210s Threshold)"]
    REEL_TIMER --> SWIPE["Show AdMob Interstitial Strictly on Next Swipe Transition"]

    FEED_CAD --> TOK["Attach Short-Lived HMAC deliveryToken (30m TTL)"]
    TOK --> VIEW["Client Fires Impression (>=50% Visible >=1000ms)"]
    VIEW --> DEDUP["POST /api/v1/ads/custom/impression (Verify HMAC + Redis Nonce Dedup + Hourly Cap)"]
```

---

## 11. India/Nepal Payment Verification & Ledger Flow

Strict INR (`Razorpay` / `Cashfree`) vs. NPR (`eSewa` / `Khalti`) processing, mandatory server-authoritative pricing, dual verification (HMAC webhook + Server-to-Server status lookup), and atomic double-entry `BIGINT` minor-unit ledger posting.

```mermaid
sequenceDiagram
    autonumber
    participant W as "Customer Web / Advertiser Dashboard"
    participant API as "NestJS PaymentsModule"
    participant PG as "PostgreSQL (payment_orders, ledger_*)"
    participant GW as "Gateway (Razorpay/Cashfree INR | eSewa/Khalti NPR)"
    participant WRK as "BullMQ Sweeper (5m Reconciler)"

    W->>API: POST /api/v1/payments/{india|nepal}/orders (planId|invoiceId, Idempotency-Key)
    API->>PG: Lookup Authoritative Price (INR paise or NPR paisa — Never Trust Client)
    API->>PG: INSERT payment_orders (PENDING, currency IN ('INR','NPR'))
    API->>GW: Create Provider Order / Sign eSewa Form / Initiate Khalti pidx
    API-->>W: 201 Created (orderId, checkoutSession / redirectParams)

    W->>GW: User Completes Payment on Gateway UI
    GW-->>W: Redirect Callback / Checkout Handler

    par Client Verify & Async Webhook
        W->>API: POST /api/v1/payments/{india|nepal}/verify
        GW->>API: POST /api/v1/webhooks/payments/{razorpay|cashfree} (Raw Buffer HMAC)
    end

    API->>GW: Mandatory S2S Fetch (Razorpay/Cashfree Order, eSewa Status, Khalti /lookup/)
    API->>PG: BEGIN TX — SELECT payment_orders FOR UPDATE
    API->>API: Validate Currency & Exact amount_minor Match
    API->>PG: UPDATE payment_orders = PAID + INSERT Balanced ledger_journals/entries (DEBIT=CREDIT)
    API->>PG: Activate Subscription Entitlement OR Mark Custom Ad Invoice PAID + Outbox Event
    API->>PG: COMMIT TX

    Note over WRK,GW: Dropped Redirect / Missed Webhook Recovery
    WRK->>PG: Query PENDING Orders (2m–48h Old)
    WRK->>GW: Poll S2S Status API
    WRK->>PG: Run Idempotent Settlement Service if PAID
```

---

## 12. Cross-Platform Subscription Entitlement Management

Unified consumer entitlement projection (`subscription_entitlements`) synchronized across Web gateways (`INR`/`NPR`), Google Play Billing `v9.1+` (RTDN Pub/Sub + `subscriptionsv2`), and Apple StoreKit 2 (`x5c` JWS + ASSN v2), with cross-platform double-purchase conflict prevention.

```mermaid
flowchart TB
    subgraph Channels["Purchase & Lifecycle Channels"]
        WEB["Web Checkouts (Razorpay, Cashfree, eSewa, Khalti)"]
        GP["Android Google Play Billing v9.1+ (expo-iap + Cloud Pub/Sub RTDN)"]
        AP["iOS Apple StoreKit 2 (expo-iap + ASSN v2 JWS)"]
        SADM["Super Admin Manual Grant / Revoke (ADMIN_GRANT)"]
    end

    subgraph Verify["Server-Side Cryptographic & S2S Verification"]
        V_WEB["Payment Settlement Service (S2S + HMAC)"]
        V_GP["Play Developer API subscriptionsv2.get + 72h Acknowledge + OIDC JWT"]
        V_AP["StoreKit 2 x5c Apple Root CA-G3 + App Store Server API v1"]
        PRE["Precheck Guard (/subscriptions/precheck -> 409 if Active Elsewhere)"]
    end

    subgraph Engine["Entitlement State Machine & Cache"]
        USUB[("user_subscriptions (ACTIVE, GRACE_PERIOD, ON_HOLD, EXPIRED, REVOKED)")]
        ENT[("subscription_entitlements (Single Source of Truth)")]
        RCACHE["Redis zf:entitlement:{userId} (Instant Invalidation)"]
        SWEEP["BullMQ Reconciler (Web Expiry 1m + IAP Hourly Sync)"]
    end

    WEB --> PRE --> V_WEB --> USUB
    GP --> PRE --> V_GP --> USUB
    AP --> PRE --> V_AP --> USUB
    SADM --> USUB

    USUB -->|"EntitlementResolverService"| ENT
    ENT --> RCACHE
    SWEEP --> USUB
    RCACHE -->|"Controls Ads & Dalle Quotas"| API_CHK["API & Mobile /ads/config + /subscriptions/me"]
```

---

## 13. Google AdMob Server-Side Verification (SSV)

Cryptographic verification of Google AdMob Rewarded Ad completions using `gstatic.com` ECDSA P-256 SHA-256 keys, raw query-string parsing before `&signature=`, `transaction_id` deduplication, and real-time pass activation.

```mermaid
sequenceDiagram
    autonumber
    participant M as "Zoomle-Fly-Mobile (AdMob SDK)"
    participant API as "NestJS AdmobModule"
    participant G as "Google AdMob & gstatic.com"
    participant RED as "Redis (SSV Keys & Lock)"
    participant PG as "PostgreSQL (admob_ssv_events, ad_free_reels_*)"

    M->>API: POST /api/v1/ads/rewarded/sessions (tierCode)
    API->>PG: INSERT rewarded_ad_sessions (sessionNonce, requiredAds 2/3/5)
    API-->>M: 201 Created (sessionNonce, customData)

    M->>G: Present Rewarded Ad (userId, customData)
    G-->>M: EARNED_REWARD Callback (Untrusted Alone — Client Waits)

    G->>API: GET /api/v1/ads/admob/ssv/callback?...&signature=...&key_id=...
    API->>API: Slice Raw URL Query Strictly Before "&signature="
    API->>RED: Lookup Cached Key for key_id (TTL <= 24h)
    alt Unknown key_id (Rate-Limited 1 Refresh / 60s)
        API->>G: GET https://www.gstatic.com/admob/reward/verifier-keys.json
        API->>RED: Update Key Cache
    end
    API->>API: Verify ECDSA P-256 SHA-256 Signature
    API->>RED: Acquire Short Lock lock:ssv:tx:{transaction_id}
    API->>PG: BEGIN TX — INSERT admob_ssv_events ON CONFLICT (transaction_id) DO NOTHING
    alt New Verified Transaction
        API->>PG: Increment ad_free_reels_progress + Grant/Extend Pass on Tier Completion
    end
    API->>PG: COMMIT TX
    API-->>G: 200 OK (Always 200 on Duplicate transaction_id)
    API-->>M: Socket.IO ads:ssv_progress / Poll /ads/rewarded/status
```

---

## 14. Notification Delivery (Outbox -> BullMQ -> FCM/APNs)

Zero-lost-event notification architecture combining PostgreSQL transactional outbox writes, BullMQ retry fan-out, 120-second social aggregation, block/mute re-checks, and Messaging Lock push preview redaction.

```mermaid
flowchart LR
    MUT["Domain Service (Post, Comment, Chat, Event, Subscription)"] -->|"Single ACID TX"| PG_TX["PG Commit: Business Row + outbox_events (pending)"]
    PG_TX -->|"2s Polling / Notify Fallback"| RELAY["apps/worker Outbox Relay (FOR UPDATE SKIP LOCKED)"]
    RELAY -->|"jobId = outbox_event.id"| Q["Redis BullMQ (notifications.push)"]

    Q --> CONS["Notification Worker"]
    CONS --> CHK{"Blocked, Muted, or Quiet Hours?"}
    CHK -- "Suppressed" --> DROP["Mark Done (No Push)"]
    CHK -- "Allowed" --> AGG["2m Group Key Aggregation (e.g., Likes) + INSERT notifications"]
    AGG --> WS_CHK{"Active Foreground Socket?"}
    WS_CHK -- "Yes" --> SOCK["Emit notification:new via Socket.IO"]
    WS_CHK -- "No / Background" --> MASK{"DM & Messaging Lock Enabled?"}
    MASK -- "Yes" --> REDACT["Payload: Generic 'You have a new message'"]
    MASK -- "No" --> FULL["Payload: Localized Title + Deep Link"]
    REDACT --> DISP["FCM HTTP v1 (Android) & APNs .p8 (iOS)"]
    FULL --> DISP
    DISP -->|"UNREGISTERED Token"| PRUNE["Deactivate Token in push_device_tokens"]
```

---

## 15. Super Admin MFA & Audited Access

Hardened Super Admin authentication, mandatory RFC 6238 TOTP MFA, granular RBAC isolation (`SUPER_ADMIN`, `MODERATOR`, `AD_OPS_ADMIN`, `FINANCE_ADMIN`, `SUPPORT`), dual-control step-up checks, and append-only audit logging.

```mermaid
flowchart TB
    ADM_UI["apps/super-admin (admin.zoomlefly.com)"] -->|"1. Email + Password (Strict Origin)"| L1["POST /api/v1/admin/auth/login"]
    L1 --> RATE["Redis Rate Limit (5 Fails / 15m Lockout)"]
    RATE --> ARG["Verify Argon2id + Active admin_users Check"]
    ARG -->|"Issue Short-Lived mfaChallengeToken"| TOTP_UI["TOTP 6-Digit Prompt"]
    TOTP_UI -->|"2. Submit Code"| L2["POST /api/v1/admin/auth/mfa/verify"]
    L2 --> VER_TOTP["Verify Encrypted TOTP Secret / Single-Use Backup Code"]
    VER_TOTP --> COOK["Mint zf_adm_at (10m) & zf_adm_rt (12h) SameSite=Strict Cookies"]

    COOK --> OPS["Privileged Admin Action (Moderation, Refund, Ad Approval, AdMob Config)"]
    OPS --> RBAC_CHK["Verify Specific Role (@Roles) + Step-Up MFA for High-Risk Ops"]
    RBAC_CHK --> TX_AUD["PG TX: Execute Domain Mutation + INSERT Immutable audit_logs (actor, before_json, after_json, reason, correlationId)"]
```

---

## 16. Production Deployment Topology

Multi-tier production deployment separating Vercel Edge SSR for the three web applications, containerized API/Worker planes in a low-latency India region (`ap-south-1` Mumbai / Bangalore), managed Neon Postgres, Upstash Redis, and Cloudflare R2 edge delivery.

```mermaid
flowchart TB
    USERS["Users (India, Nepal & Global)"] --> CF["Cloudflare DNS, WAF, TLS 1.3 & DDoS Protection"]

    subgraph Vercel["Vercel Edge & SSR (Zoomle-Fly-Web)"]
        V_C["customer-web (zoomlefly.com + /app-ads.txt)"]
        V_A["super-admin (admin.zoomlefly.com)"]
        V_D["advertiser-dashboard (ads.zoomlefly.com)"]
    end

    subgraph CloudRegion["Primary Compute Region (Mumbai / Bangalore Low-Latency to IN & NP)"]
        ALB["HTTPS Load Balancer (api.zoomlefly.com · Sticky / WS Upgrade)"]
        API1["apps/api Replica 1 (NestJS + Socket.IO)"]
        API2["apps/api Replica 2 (NestJS + Socket.IO)"]
        WRK1["apps/worker Replicas (BullMQ I/O & Crons)"]
        MW1["apps/media-worker (CPU-Capped Hardened FFmpeg Containers)"]
    end

    subgraph ManagedData["Managed Persistence & Edge Media"]
        NEON[("Neon / Managed PostgreSQL 16+ (Primary + Continuous WAL)")]
        UPS[("Upstash / Managed Redis 7+ (Cache + noeviction Queues)")]
        R2[("Cloudflare R2 + media.zoomlefly.com CDN ($0 Egress)")]
        OBS["Observability (Pino JSON Logs, OpenTelemetry, Prometheus/Alerts)"]
    end

    CF --> V_C
    CF --> V_A
    CF --> V_D
    CF --> ALB
    CF --> R2

    ALB --> API1
    ALB --> API2

    API1 --> NEON
    API2 --> NEON
    API1 --> UPS
    API2 --> UPS

    WRK1 --> NEON
    WRK1 --> UPS
    MW1 --> NEON
    MW1 --> UPS
    MW1 --> R2

    API1 -.-> OBS
    WRK1 -.-> OBS
    MW1 -.-> OBS
```

---

## 17. Backup & Disaster Recovery Flow

Continuous WAL archiving (RPO <= 5 min), WORM/Object-Lock encrypted backup storage, Redis/Outbox reconstruction, mandatory post-restore zero-sum ledger & payment-gap reconciliation before reopening traffic (RTO <= 60 min), and monthly automated restore drills.

```mermaid
flowchart TB
    subgraph PrimaryProd["Live Production Tier 0 & Tier 1"]
        PG_P[("PostgreSQL 16+ Primary")]
        R2_P[("R2 / S3 Media Buckets (Versioned + Delete-Marker Protection)")]
        RED_P[("Redis 7+ (AOF everysec)")]
    end

    subgraph BackupVault["Immutable Encrypted Backup Vault"]
        BASE["Daily Base Backup (02:00 UTC) + 6h Incremental"]
        WAL["Continuous WAL Shipping (<= 60s / 16 MB)"]
        WORM[("AES-256 Encrypted WORM / Object-Lock Storage (35d PITR + 1y Monthly)")]
    end

    subgraph DRRunbook["Disaster Recovery Execution (RPO <= 5m · RTO <= 60m)"]
        MAINT["1. Enable 503 Maintenance Mode (Block Split-Brain Writes)"]
        PROV["2. Provision Clean PG 16 Node via IaC"]
        REST["3. Replay Base Backup + WAL to Pre-Incident Timestamp"]
        VERIFY["4. Verify Ledger Zero-Sum (SUM debits = SUM credits per INR/NPR/USD)"]
        GAP["5. Run Gateway S2S Payment & IAP Gap Sweep (Cover <= 5m RPO Window)"]
        REPLAY["6. Replay Pending PG outbox_events -> BullMQ + Re-Warm Redis"]
        LIVE["7. Verify /health/ready & Lift Maintenance"]
    end

    PG_P --> BASE --> WORM
    PG_P --> WAL --> WORM
    WORM -->|"Monthly Automated Staging Restore Drill"| DRILL["Staging Parity & Zero-Sum Verification"]

    WORM -->|"Incident Trigger"| MAINT --> PROV --> REST --> VERIFY --> GAP --> REPLAY --> LIVE
```
