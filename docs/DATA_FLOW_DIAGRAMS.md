# Zoomle Fly — Trust-Boundary Data Flow Diagrams (DFDs)

> **Document Status**: Phase 1 Canonical Security & Architecture Specification  
> **Scope Alignment**: Revised ₹3,80,000 Quotation (10 Dec 2026) — STRIDE Trust Boundaries (`TB0`–`TB4`) across all core product flows  
> **Mermaid Compliance**: Uses strict `flowchart` syntax with quoted special-character labels and zero HTML tags.

---

## 1. Trust Boundary Definitions & Data Classification

| Boundary ID | Boundary Name | Controls Enforced at Crossing |
| :--- | :--- | :--- |
| **TB0** | **Untrusted Client Device & Browser** | Zero secrets in client bundles; TLS 1.3 transport; `expo-secure-store` on mobile; `HttpOnly` cookies on web |
| **TB1** | **Edge / WAF / Reverse Proxy** | TLS termination, DDoS/IP rate limiting, strict CORS allowlists, `X-Correlation-Id` injection, raw body preservation for webhooks |
| **TB2** | **API Gateway & Auth / Webhook Ingress** | `JwtAuthGuard` + `aud` realm checks, DTO whitelisting, `Idempotency-Key`, cryptographic signature checks (`HMAC-SHA256`, `ECDSA P-256`, `x5c` JWS) |
| **TB3** | **Internal Persistence, Workers & Storage** | Least-privilege DB roles, parameterized Prisma/SQL, Redis isolation, quarantined object storage, non-root sandboxed `media-worker` |
| **TB4** | **External Third-Party Providers** | Outbound TLS certificate validation, SSRF IP blocking, server-only API keys, strict response validation & S2S cross-checks |

---

## 2. DFD-1: User Identity, Registration, OTP & Authentication

Covers registration (`PENDING_VERIFICATION`), Argon2id credential hashing, Redis HMAC-hashed OTPs, refresh token family rotation with reuse theft detection, and logout `jti` revocation.

```mermaid
flowchart LR
    subgraph TB0["TB0: Untrusted Client"]
        C_IN["User Device (Email/Phone, Password, OTP, Device ID)"]
    end

    subgraph TB1["TB1: Edge / WAF"]
        WAF["HTTPS TLS 1.3 + Rate Limit + Origin Check"]
    end

    subgraph TB2["TB2: NestJS AuthModule"]
        DTO["Strict DTO Validation (Strip Role/Admin Fields)"]
        HASH["Argon2id Password Hasher & Dummy-Hash Timing Guard"]
        TOK["EdDSA/RS256 JWT Minter (Realm aud Claim) & Family Rotator"]
    end

    subgraph TB3["TB3: Internal Stores & Worker"]
        PG[("PG: users, user_sessions, refresh_token_families")]
        RED[("Redis: HMAC-SHA256(OTP) 600s, revoked_jti, Rate Windows")]
        WRK["BullMQ notifications.otp"]
    end

    subgraph TB4["TB4: External Comms"]
        COMMS["India DLT SMS / Nepal SMS / SMTP Provider"]
    end

    C_IN -->|"Credentials / OTP"| WAF --> DTO
    DTO --> HASH -->|"Salted Argon2id Hash"| PG
    DTO -->|"6-Digit CSPRNG OTP Hash"| RED
    DTO -->|"OTP Dispatch Payload"| WRK --> COMMS
    HASH --> TOK
    TOK -->|"Access JWT + Rotating Refresh Hash"| PG
    TOK -->|"Revoked JTI / Reuse Alert"| RED
    TOK -->|"Token / HttpOnly Cookie"| C_IN
```

---

## 3. DFD-2: Social Feed, Media Direct Upload & FFmpeg HLS Pipeline

Covers cursor-paginated feed filtering (block/mute/private checks), direct presigned uploads to `quarantine/`, isolated `media-worker` sanitization (magic bytes, EXIF strip, `-protocol_whitelist file,pipe`), and signed private delivery.

```mermaid
flowchart LR
    subgraph TB0["TB0: Client"]
        CL["Mobile / Customer Web"]
    end

    subgraph TB1["TB1: Edge & CDN"]
        API_EDGE["API Edge (HTTPS)"]
        CDN["CDN Edge (media.zoomlefly.com)"]
    end

    subgraph TB2["TB2: API Modules"]
        FEED["FeedModule (Block, Mute & Private Filter)"]
        MEDIA["MediaModule (MIME & Size Allowlist, Presign, Signed GET)"]
    end

    subgraph TB3["TB3: Storage, DB & Isolated Media Plane"]
        S3Q[("R2/S3: quarantine/ (Zero Public Access)")]
        MW["apps/media-worker (Non-Root, Read-Only FS, Magic-Byte + EXIF Strip + FFmpeg)"]
        S3PUB[("R2/S3: public-media/ (OAC CDN)")]
        S3PRV[("R2/S3: private-media/ (Signed URL Only)")]
        PG[("PG: posts, stories, videos, media_assets")]
        RED[("Redis: Feed Cache & Progress Pub/Sub")]
    end

    CL -->|"1. Presign Intent (mime, size, sha256)"| API_EDGE --> MEDIA
    MEDIA -->|"2. INSERT PRESIGNED"| PG
    MEDIA -->|"3. Short-Lived Presigned PUT URL"| CL
    CL -->|"4. Binary PUT (Bypasses API Memory)"| S3Q
    CL -->|"5. POST /media/:id/complete"| MEDIA
    MEDIA -->|"6. HEAD Check + Enqueue"| MW
    MW -->|"7. Read Raw Untrusted Stream"| S3Q
    MW -->|"8a. Clean Public HLS / WebP"| S3PUB
    MW -->|"8b. Clean Private Chat / LMS Media"| S3PRV
    MW -->|"9. UPDATE READY + Purge Quarantine"| PG
    CL -->|"10. Feed & Signed Media Request"| FEED
    FEED --> PG
    FEED --> RED
    S3PUB --> CDN --> CL
    MEDIA -->|"300s Signed GET URL (Authorized)"| S3PRV
```

---

## 4. DFD-3: 1:1 Chat & Messaging Lock

Covers canonical 1:1 thread isolation (`user_low_id < user_high_id`), bidirectional block checks, Messaging Lock PIN (`Argon2id`) & short-lived `X-Messaging-Unlock-Token`, Socket.IO payload masking when locked, and push preview redaction.

```mermaid
flowchart LR
    subgraph TB0["TB0: Sender & Recipient Devices"]
        SND["Sender Client (PIN/Biometric + clientMessageId)"]
        RCV["Recipient Client"]
    end

    subgraph TB1["TB1: Edge"]
        WS_EDGE["WSS /ws + HTTPS /api/v1/conversations/*"]
    end

    subgraph TB2["TB2: Messaging & Lock Guards"]
        LOCK_G["MessagingLockGuard (Validates X-Messaging-Unlock-Token)"]
        MSG_S["MessagingModule (Participant + Block + Request-Cap Checks)"]
        PIN_S["PinVerifyService (Argon2id + Exponential Lockout)"]
    end

    subgraph TB3["TB3: Persistence, Pub/Sub & Push Worker"]
        PG[("PG: conversations, messages, messaging_locks, outbox_events")]
        RED[("Redis: msg_unlock:session, Socket.IO Adapter")]
        WRK["BullMQ notifications.push"]
    end

    subgraph TB4["TB4: Push Networks"]
        PUSH["FCM / APNs"]
    end

    SND -->|"Unlock PIN"| WS_EDGE --> PIN_S --> PG
    PIN_S -->|"Mint Unlock Token"| RED
    SND -->|"Send Message (JWT + Unlock Token)"| WS_EDGE --> LOCK_G --> MSG_S
    MSG_S -->|"Dedup + Insert Message + Outbox"| PG
    MSG_S -->|"Publish Event"| RED
    RED -->|"Full Payload if Unlocked / Masked if Locked"| RCV
    PG -->|"Outbox Relay (Offline)"| WRK
    WRK -->|"Check messaging_locks.hide_previews -> Generic 'New message'"| PUSH --> RCV
```

---

## 5. DFD-4: India (`INR`) & Nepal (`NPR`) Payments & Ledger

Covers server-authoritative pricing (`subscription_plans` / `custom_ad_invoices`), strict `INR` vs `NPR` ledger separation, raw-body HMAC webhooks (India), mandatory S2S status verification (India & Nepal), and deferred zero-sum double-entry SQL ledger invariants.

```mermaid
flowchart LR
    subgraph TB0["TB0: Web Checkout Client"]
        WEB["Customer Web / Advertiser Dashboard (Resource ID Only — Zero Price Trust)"]
    end

    subgraph TB1["TB1: Edge"]
        EDGE_PAY["API Edge (Raw Body Preserved on /webhooks/payments/*)"]
    end

    subgraph TB2["TB2: PaymentsModule"]
        ORD["Order Service (Reads Authoritative INR/NPR Price from DB)"]
        VER["Webhook & Verify Service (HMAC timingSafeEqual + S2S Fetch)"]
        SET["Atomic Settlement (SELECT FOR UPDATE + Ledger Poster)"]
    end

    subgraph TB3["TB3: Financial Persistence & Reconciler"]
        PG[("PG: payment_orders, ledger_journals, ledger_entries (INR != NPR)")]
        SWEEP["BullMQ Pending Sweeper (2m–48h Poll)"]
    end

    subgraph TB4["TB4: Regional Payment Gateways"]
        IN_GW["Razorpay / Cashfree (INR Paise)"]
        NP_GW["eSewa ePay v2 / Khalti v2 (NPR Paisa)"]
    end

    WEB -->|"planId / invoiceId + Idempotency-Key"| EDGE_PAY --> ORD
    ORD -->|"Authoritative Amount"| PG
    ORD -->|"Create Order / Sign Form / Initiate pidx"| IN_GW
    ORD -->|"Create Order / Sign Form / Initiate pidx"| NP_GW
    IN_GW -->|"Webhook (x-razorpay-signature / x-webhook-signature)"| EDGE_PAY --> VER
    WEB -->|"Callback Verify"| EDGE_PAY --> VER
    VER <-->|"Mandatory S2S Order/Status/Lookup"| IN_GW
    VER <-->|"Mandatory S2S Status/Lookup"| NP_GW
    VER --> SET -->|"Immutable DEBIT = CREDIT Journal"| PG
    SWEEP <-->|"Reconcile Dropped Redirects"| IN_GW
    SWEEP <-->|"Reconcile Dropped Redirects"| NP_GW
    SWEEP --> SET
```

---

## 6. DFD-5: Cross-Platform Subscriptions & Mobile IAP

Covers cross-provider precheck (`409` conflict guard), Google Play Billing `v9.1+` (`subscriptionsv2.get` + 72h `acknowledge` + OIDC RTDN), Apple StoreKit 2 (`x5c` Apple Root CA-G3 JWS verification + ASSN v2), and unified `subscription_entitlements` projection.

```mermaid
flowchart LR
    subgraph TB0["TB0: Mobile App (expo-iap)"]
        MOB["Android (Play Billing v9.1+) / iOS (StoreKit 2)"]
    end

    subgraph TB1["TB1: Edge"]
        EDGE_IAP["HTTPS Edge (/api/v1/iap/* & /webhooks/iap/*)"]
    end

    subgraph TB2["TB2: SubscriptionsModule"]
        PRE["Precheck Guard (Prevent Multi-Platform Double Pay)"]
        GP_V["Google IAP Service (OIDC JWT + subscriptionsv2 + Ack)"]
        AP_V["Apple IAP Service (x5c Root CA-G3 + ES256 JWS)"]
        RES["EntitlementResolverService"]
    end

    subgraph TB3["TB3: State & Cache"]
        PG[("PG: user_subscriptions, iap_transactions, subscription_entitlements, ledger_*")]
        RED[("Redis: zf:entitlement:{userId}")]
        WRK["BullMQ Hourly IAP Reconciler"]
    end

    subgraph TB4["TB4: App Stores"]
        GP_S["Google Play Developer API & Cloud Pub/Sub"]
        AP_S["App Store Server API v1 & ASSN v2"]
    end

    MOB -->|"1. Precheck & Purchase Token / JWS"| EDGE_IAP --> PRE --> GP_V
    PRE --> AP_V
    GP_V <-->|"2. S2S subscriptionsv2.get + Ack"| GP_S
    GP_S -->|"3. RTDN Pub/Sub (OIDC Bearer)"| EDGE_IAP --> GP_V
    AP_V <-->|"2. Cert Chain + S2S /inApps/v1"| AP_S
    AP_S -->|"3. ASSN v2 signedPayload"| EDGE_IAP --> AP_V
    GP_V --> RES
    AP_V --> RES
    RES -->|"Atomic Upsert + Ledger"| PG
    RES -->|"Instant Invalidate"| RED
    WRK <-->|"Hourly Sync & Voided Check"| GP_S
    WRK <-->|"Hourly Sync"| AP_S
```

---

## 7. DFD-6: First-Party Custom Advertising

Covers advertiser onboarding, manual campaign lifecycle (`DRAFT -> PENDING_REVIEW -> APPROVED -> ACTIVE`), invoice settlement, Premium/Ad-Free suppression, signed `deliveryToken`, and anti-fraud impression/click deduplication.

```mermaid
flowchart LR
    subgraph TB0["TB0: Advertiser & Viewer"]
        ADV_C["Advertiser (ads.zoomlefly.com)"]
        VWR["Viewer (Mobile / Customer Web)"]
    end

    subgraph TB1["TB1: Edge"]
        EDGE_AD["API Edge (Separate Advertiser vs Consumer Origins)"]
    end

    subgraph TB2["TB2: CustomAdsModule"]
        CMP["Campaign & Creative API (HTTPS URL Allowlist, Manual Lifecycle)"]
        SRV["Ad Serving & Arbitration (Check Premium + Location/Category)"]
        EVT["Event Collector (Verify HMAC deliveryToken + Viewability)"]
    end

    subgraph TB3["TB3: Data & Rollup"]
        PG[("PG: custom_ad_campaigns, custom_ad_invoices, custom_ad_daily_stats")]
        RED[("Redis: Nonce Dedup (35m) + Per-User/IP Hourly Cap")]
        WRK["BullMQ ads.custom_events_rollup"]
    end

    ADV_C -->|"Create Campaign & Pay Invoice"| EDGE_AD --> CMP --> PG
    VWR -->|"Fetch Feed / Reels"| EDGE_AD --> SRV
    SRV --> PG
    SRV -->|"Campaign + HMAC deliveryToken (30m)"| VWR
    VWR -->|"POST impression/click (deliveryToken)"| EDGE_AD --> EVT
    EVT -->|"SETNX Nonce & Rate Check"| RED
    EVT -->|"Verified Event"| WRK -->|"Aggregate Impressions/Clicks"| PG
```

---

## 8. DFD-7: Google AdMob SSV & Rewarded Ad-Free Reels

Covers pre-watch reward session nonce creation, untrusted client `EARNED_REWARD` wait state, trusted Google SSV `GET` callback with raw-query ECDSA P-256 verification against `gstatic.com` keys, `transaction_id` deduplication, and server-authoritative pass grant.

```mermaid
flowchart LR
    subgraph TB0["TB0: Mobile App"]
        MOB_AD["Zoomle-Fly-Mobile (AdMob Rewarded SDK)"]
    end

    subgraph TB1["TB1: Edge"]
        EDGE_SSV["Edge Proxy (Forwards Raw $request_uri Verbatim!)"]
    end

    subgraph TB2["TB2: AdmobModule"]
        SESS["Reward Session API (sessionNonce + Tier)"]
        SSV["SSV Callback Verifier (Slice Before &signature= + ECDSA P-256)"]
    end

    subgraph TB3["TB3: State & Cache"]
        RED[("Redis: gstatic Keys <=24h, Refresh Lock 60s, SSV Tx Lock, Entitlement")]
        PG[("PG: admob_ssv_events (UNIQUE tx_id), ad_free_reels_progress, ad_free_reels_entitlements")]
    end

    subgraph TB4["TB4: Google Infrastructure"]
        G_SSV["Google AdMob SSV Callback"]
        G_KEY["gstatic.com/admob/reward/verifier-keys.json"]
    end

    MOB_AD -->|"1. Request Session Nonce"| EDGE_SSV --> SESS --> PG
    SESS -->|"2. sessionNonce + customData"| MOB_AD
    G_SSV -->|"3. GET SSV Callback (Raw Query + sig + key_id)"| EDGE_SSV --> SSV
    SSV <-->|"4. Fetch/Cache Public Keys (Rate-Limited)"| G_KEY
    SSV <--> RED
    SSV -->|"5. Atomic Dedup + Progress + Pass Grant"| PG
    SSV -->|"6. HTTP 200 OK (New or Duplicate)"| G_SSV
    SSV -->|"7. Socket.IO / Poll Sync"| MOB_AD
```

---

## 9. DFD-8: Dalle Text AI Assistant

Covers text-only prompt intake (`en`/`hi`/`ne`), daily tier quota check (`FREE` vs `PREMIUM`), safety precheck, hardened system prompt isolation (zero DB/user-table tools), SSE streaming, and atomic commit only on clean completion.

```mermaid
flowchart LR
    subgraph TB0["TB0: Client"]
        CL_AI["Mobile / Customer Web (AI01 Text Chat — No Image/Voice)"]
    end

    subgraph TB1["TB1: Edge"]
        EDGE_AI["API Edge (HTTPS SSE)"]
    end

    subgraph TB2["TB2: AiModule"]
        QUOTA["Quota & Entitlement Guard (Redis Counter + Tier Limit)"]
        SAFE["Prompt Length (<=2000) & Safety Precheck"]
        ORCH["Prompt Builder (System Rules + Last 10 Turns · Zero DB Tools)"]
    end

    subgraph TB3["TB3: Persistence"]
        RED[("Redis: zf:ai:quota:{userId}:{date}")]
        PG[("PG: ai_sessions, ai_messages, ai_daily_usage")]
    end

    subgraph TB4["TB4: Upstream LLM"]
        LLM["Gemini Flash-Lite / OpenAI Economy (Server API Key Only)"]
    end

    CL_AI -->|"Prompt Text"| EDGE_AI --> QUOTA
    QUOTA <--> RED
    QUOTA --> SAFE --> ORCH
    ORCH <-->|"Owner-Only Context"| PG
    ORCH <-->|"Server-Proxied Stream (15s First-Token Timeout)"| LLM
    ORCH -->|"SSE delta / done"| CL_AI
    ORCH -->|"Commit Messages & Usage Only on Success"| PG
```

---

## 10. DFD-9: Super Admin MFA & Audited Access

Covers isolated `admin.zoomlefly.com` origin, `SameSite=Strict` cookies, Argon2id + mandatory RFC 6238 TOTP MFA, role-gated mutations (`MODERATOR`, `AD_OPS_ADMIN`, `FINANCE_ADMIN`, `SUPER_ADMIN`), step-up MFA for sensitive operations, and immutable `audit_logs`.

```mermaid
flowchart LR
    subgraph TB0["TB0: Admin Browser"]
        ADM_B["Admin Staff Browser (admin.zoomlefly.com Only)"]
    end

    subgraph TB1["TB1: Edge"]
        WAF_A["WAF / Strict Origin + Rate Limit (5/15m) + Optional IP Allowlist"]
    end

    subgraph TB2["TB2: AdminAuth & RBAC"]
        A_AUTH["AdminAuthController (Argon2id + Encrypted TOTP MFA)"]
        A_GUARD["AdminGuard (aud: zoomlefly-admin) + @Roles(...) + Step-Up Check"]
        A_SVC["Admin Domain Services (Moderation, AdOps, Finance, AdMob Config)"]
    end

    subgraph TB3["TB3: Immutable Audit & Config Stores"]
        PG[("PG: admin_users, audit_logs (Append-Only), admob_configs, ledger_*")]
        RED[("Redis: Admin Rate Limits & Config Invalidation")]
    end

    ADM_B -->|"Login + TOTP Code"| WAF_A --> A_AUTH
    A_AUTH <--> PG
    A_AUTH -->|"zf_adm_at (10m) + zf_adm_rt (12h)"| ADM_B
    ADM_B -->|"Admin Mutation + Optional X-Admin-MFA-Code"| WAF_A --> A_GUARD --> A_SVC
    A_SVC -->|"Domain Write + Mandatory Audit Entry (Before/After/Reason)"| PG
    A_SVC -->|"Invalidate Config Cache"| RED
```
