# Zoomle Fly — System Architecture Diagrams

> All diagrams below conform strictly to Mermaid syntax constraints and reflect the verified Zoomle Fly v1 architecture.

---

## 1. Full System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Surfaces"]
        AND["Android App (Expo RN)"]
        IOS["iOS App (Expo RN)"]
        CWEB["Customer Web (Next.js)"]
        ADM["Super Admin Panel (Next.js)"]
        ADV["Advertiser Dashboard (Next.js)"]
    end

    subgraph Edge["Edge & Ingress"]
        WAF["HTTPS TLS 1.3 · WAF · Reverse Proxy"]
    end

    subgraph Backend["Zoomle-Fly-Backend"]
        API["NestJS API (apps/api)"]
        WS["Socket.IO Gateway (apps/api)"]
        WRK["BullMQ Worker (apps/worker)"]
        MED["FFmpeg Media Worker (apps/media-worker)"]
    end

    subgraph Data["Data & Storage"]
        PG[("PostgreSQL 16+ (Source of Truth)")]
        RED[("Redis 7+ (Cache · PubSub · BullMQ)")]
        S3[("S3 / Cloudflare R2 + CDN")]
    end

    subgraph External["External Providers"]
        ADMOB["Google AdMob (SDK · SSV Keys · Reporting)"]
        PAY_IN["India Pay (Razorpay / Cashfree INR)"]
        PAY_NP["Nepal Pay (eSewa / Khalti NPR)"]
        IAP["Play Billing RTDN & Apple StoreKit 2"]
        PUSH["FCM & APNs"]
        LLM["Dalle Upstream LLM API"]
    end

    AND --> WAF
    IOS --> WAF
    CWEB --> WAF
    ADM --> WAF
    ADV --> WAF

    WAF --> API
    WAF --> WS

    API --> PG
    API --> RED
    WS --> RED
    WS --> PG

    RED --> WRK
    RED --> MED
    WRK --> PG
    MED --> PG
    MED --> S3
    Clients -.->|"Presigned PUT & CDN GET"| S3

    API --> PAY_IN
    API --> PAY_NP
    API --> IAP
    API --> LLM
    API --> ADMOB
    WRK --> PUSH
    WRK --> ADMOB
```

---

## 2. Direct Media Upload & FFmpeg HLS Pipeline

```mermaid
sequenceDiagram
    autonumber
    participant C as Mobile / Web Client
    participant API as NestJS MediaModule
    participant S3 as S3 / Cloudflare R2
    participant PG as PostgreSQL
    participant Q as Redis BullMQ
    participant MW as Media Worker (FFmpeg)
    participant CDN as Video / Asset CDN

    C->>API: POST /api/v1/media/presign (type, mime, sizeBytes)
    API->>PG: INSERT media_assets (status = uploading)
    API-->>C: 200 OK (assetId, presignedPutUrl, objectKey)
    C->>S3: PUT binary directly to presignedPutUrl
    S3-->>C: 200 OK (ETag)
    C->>API: POST /api/v1/media/complete (assetId)
    API->>S3: HEAD object (verify existence & size)
    API->>PG: UPDATE media_assets (status = queued) + INSERT outbox/job
    API->>Q: Enqueue media.transcode (assetId)
    API-->>C: 202 Accepted (status = processing)

    MW->>Q: Consume media.transcode
    MW->>S3: Download raw upload
    MW->>MW: Validate magic bytes & ffprobe metadata
    MW->>MW: Transcode HLS (360p/480p/720p/1080p) + extract poster JPG
    MW->>S3: Upload HLS segments, master.m3u8 & thumbnail
    MW->>PG: UPDATE media_assets & videos (status = ready, duration, renditions)
    MW->>Q: Enqueue notification (video.ready)
    C->>CDN: Stream master.m3u8 & poster image
```

---

## 3. Google AdMob SSV & Rewarded Ad-Free Reels Flow

```mermaid
sequenceDiagram
    autonumber
    participant M as Mobile App (AdMob SDK)
    participant API as NestJS AdmobModule
    participant G as Google SSV / gstatic Keys
    participant PG as PostgreSQL
    participant RED as Redis

    M->>API: POST /api/v1/admob/reward-sessions (tierId)
    API->>PG: INSERT admob_reward_sessions (status = pending, requiredViews)
    API-->>M: sessionId + signed custom_data token

    loop Watch N Rewarded Ads (e.g. 2, 3, or 5)
        M->>G: Present AdMob Rewarded Ad (userId, custom_data)
        G-->>M: Ad Completed (client callback — NOT trusted alone)
        G->>API: GET /api/v1/admob/ssv/callback?...&signature=...&key_id=...
        API->>RED: Lookup cached public key for key_id
        alt Key not cached
            API->>G: GET https://www.gstatic.com/admob/reward/verifier-keys.json
            API->>RED: Cache ECDSA P-256 public keys (TTL 12h)
        end
        API->>API: Verify ECDSA P-256 SHA-256 signature over raw query prefix
        API->>PG: BEGIN TX — Check unique transaction_id
        API->>PG: INSERT admob_reward_events + increment session verified_views
        opt verified_views >= requiredViews
            API->>PG: UPSERT ad_free_passes (extend/grant 10/20/30 min pass)
        end
        API->>PG: COMMIT TX
        API-->>G: 200 OK
    end

    M->>API: GET /api/v1/ads/config
    API-->>M: activeAdFreePass (expiresAt), suppressReelsInterstitial = true
```

---

## 4. Real-Time 1:1 Messaging & Messaging Lock Flow

```mermaid
flowchart LR
    S["Sender Client"] -->|"Emit message.send (clientMessageId)"| GW["Socket.IO Gateway"]
    GW --> AUTH["Verify JWT + Room Membership"]
    AUTH --> BLK{"Blocked in user_blocks?"}
    BLK -- Yes --> REJ["Reject FORBIDDEN"]
    BLK -- No --> LOCK{"Recipient Messaging Lock?"}
    LOCK -- "locked" --> REJ2["Reject MESSAGING_LOCKED"]
    LOCK -- "followers_only & not follower" --> REJ2
    LOCK -- "Allowed" --> TX["PG TX: Dedup clientMessageId + Insert Message"]
    TX --> ACK["Emit message.ack to Sender"]
    TX --> PUB["Redis Adapter Pub/Sub"]
    PUB --> REC["Deliver message.new to Recipient Socket"]
    PUB -->|"If Offline"| OUT["Outbox -> BullMQ -> FCM/APNs Push"]
```

---

## 5. Web & Admin Authentication Boundary Isolation

```mermaid
flowchart TB
    subgraph WebApps["Zoomle-Fly-Web Monorepo (3 Isolated Deployments)"]
        CW["zoomlefly.com (apps/customer-web)"]
        SA["admin.zoomlefly.com (apps/super-admin)"]
        AD["ads.zoomlefly.com (apps/advertiser-dashboard)"]
    end

    subgraph Boundaries["Cookie & Token Isolation"]
        C1["Cookie: zf_cust_rt · JWT aud: customer"]
        C2["Cookie: zf_adm_rt · JWT aud: admin + MFA"]
        C3["Cookie: zf_adv_rt · JWT aud: advertiser"]
    end

    subgraph Guards["NestJS Realm Guards"]
        G1["CustomerGuard (/api/v1/*)"]
        G2["AdminGuard + RBAC (/api/v1/admin/*)"]
        G3["AdvertiserGuard (/api/v1/advertiser/*)"]
    end

    CW --> C1 --> G1
    SA --> C2 --> G2
    AD --> C3 --> G3
```
