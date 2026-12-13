# Zoomle Fly — Third-Party API & External Service Requirements

**Document Status**: Phase 1 Engineering Specification  
**Purpose**: Complete inventory of external APIs, SDKs, merchant accounts, developer consoles, and verification credentials required for Zoomle Fly.

---

## 1. Summary Ownership & Provisioning Matrix

| Service / Provider | Purpose | Account Owner | Fee Responsibility | Required Phase |
| :--- | :--- | :--- | :--- | :--- |
| **Google Play Console** | Android distribution & Play Billing | **Client** (Mr. Lokesh Rawal) | Developer-borne ($25 one-time) | Phase 19 / 23 |
| **Apple Developer Program** | iOS distribution, APNs, StoreKit 2 | **Client** (Mr. Lokesh Rawal) | Developer-borne ($99 yr-1) | Phase 19 / 23 |
| **Google AdMob** | Native, Interstitial, Banner, Rewarded Ads + SSV + Reporting API | **Client** (AdMob + Google Cloud project) | Free (revenue share) | Phase 16 / 19 |
| **Expo Application Services (EAS)** | Mobile CI builds, OTA updates, credentials | Client / Developer org | Free tier or Paid ($19+/mo) | Phase 2 / 18 |
| **Razorpay / Cashfree (India)** | INR payments & subscriptions | Client / Indian entity | Per-txn (~2% + 18% GST) | Phase 13 |
| **eSewa / Khalti (Nepal)** | NPR payments & subscriptions | Client (Nepal business KYC) | TDR (~1–3%) + Setup/AMC | Phase 13 |
| **Gemini / OpenAI API** | **Dalle** Text AI Assistant | Client | Pay-as-you-go tokens | Phase 12 |
| **Cloudflare R2 (or AWS S3)** | Object storage (images, docs, HLS segments) | Client | Usage-based ($0.015/GB-mo) | Phase 5 |
| **Cloudflare Stream (Optional)** | Managed video transcode & HLS delivery | Client | $5/1k min stored + $1/1k min delivered | Phase 6 |
| **Neon / Managed PostgreSQL** | Primary relational database | Client | Usage/tier based | Phase 2 / 22 |
| **Upstash / Managed Redis** | Cache, rate limits, BullMQ, Socket.IO adapter | Client | Usage/tier based | Phase 2 / 22 |
| **Vercel (or Docker VPS)** | Hosting for 3 Next.js web apps | Client | $20/seat/mo (Pro) or VPS | Phase 2 / 22 |
| **Firebase (FCM) & APNs** | Push notifications (Android & iOS) | Client | Free | Phase 7 / 19 |
| **SMTP / Transactional Email** | OTPs, password reset, receipts, invoices | Client | Free tier / low monthly | Phase 3 |
| **SMS / OTP Provider (MSG91 / Twilio / Sparrow SMS)** | Phone OTP verification (India +91 / Nepal +977) | Client | Per-SMS usage | Phase 3 |

---

## 2. Detailed API & Integration Specifications

### 2.1 Google AdMob & Google Cloud
- **SDK**: `react-native-google-mobile-ads` (Android Google Mobile Ads SDK + iOS GMA SDK).
- **Consent & Privacy**:
  - Google User Messaging Platform (UMP) SDK for GDPR/EEA consent.
  - iOS App Tracking Transparency (`NSUserTrackingUsageDescription`) before personalized ad requests.
  - Root-domain `app-ads.txt` hosted on client's verified developer website.
- **Ad Formats & Placements**:
  1. **Native Advanced**: Feed positions 5 and 10 (respecting Premium & Ad-Free Reels bypass rules).
  2. **Reels Interstitial**: Triggered on ~210s active foreground Reels watch timer.
  3. **Adaptive Top Banner**: Designated non-feed utility screens.
  4. **Rewarded Video (Ad-Free Reels)**: Proposed tiers 2/3/5 ads → 10/20/30 minutes (Admin-configurable).
- **Server-Side Verification (SSV)**:
  - Endpoint: `GET /api/v1/ads/admob/ssv/callback`
  - Key Source: `https://www.gstatic.com/admob/reward/verifier-keys.json` (ECDSA P-256 public keys, cached by `key_id` with fallback refresh).
  - Signature: Verify SHA-256 ECDSA signature over query parameters preceding `&signature=`.
  - Replay Defense: Enforce unique `transaction_id` stored in Redis + PostgreSQL.
- **AdMob Reporting API**:
  - OAuth 2.0 Service Account / Refresh Token scoped to `https://www.googleapis.com/auth/admob.readonly`.
  - Daily/hourly sync job in `apps/worker` populating Super Admin AdMob analytics.

### 2.2 India Payment Gateway — Razorpay (Primary) / Cashfree (Fallback)
- **Currency**: `INR` only.
- **Capabilities Used**: Orders API, Checkout (Web + Mobile), Subscriptions/Auto-debit (optional or order-based renewal), Refunds API, Webhook signatures (`X-Razorpay-Signature` HMAC-SHA256 verified with `crypto.timingSafeEqual`).
- **Required Credentials**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- **Note**: Never pass `RAZORPAY_KEY_SECRET` to client bundles; only `key_id` and server-created `order_id` go to client checkout.

### 2.3 Nepal Payment Gateways — Khalti & eSewa
- **Currency**: `NPR` only (strictly isolated ledger from INR).
- **Khalti (ePayment v2)**:
  - Initiate (`POST /api/v2/epayment/initiate/`) with `return_url`, `website_url`, `amount` (in paisa), `purchase_order_id`.
  - Server Lookup verification (`POST /api/v2/epayment/lookup/`) using `pidx` and `Authorization: Key <KHALTI_SECRET_KEY>`.
- **eSewa (ePay v2)**:
  - Form/SDK initiation with HMAC-SHA256 signed `total_amount,transaction_uuid,product_code`.
  - Server-side status verification API (`GET /api/epay/transaction/status/`) before marking order paid.
- **KYC Dependency**: Nepal merchant onboarding requires Client business registration, PAN/VAT, and Nepali bank settlement account (~1–3 weeks lead time).

### 2.4 Mobile In-App Purchases (Google Play Billing & Apple StoreKit 2)
- **Library**: `expo-iap` (bridging Play Billing v9.1+ and StoreKit 2).
- **Android**:
  - Google Play Developer API (`androidpublisher`) Service Account JSON with `Financial data` & `Manage orders` permissions.
  - Real-Time Developer Notifications (RTDN) via Google Cloud Pub/Sub push webhook to `POST /api/v1/subscriptions/webhooks/google-play`.
  - Server verifies purchase token via `purchases.subscriptionsv2.get` and acknowledges purchases server-side.
- **iOS**:
  - App Store Connect API Key (`.p8`), Issuer ID, Key ID, and App-Specific Shared Secret / StoreKit 2 JWS signed transactions.
  - App Store Server Notifications V2 webhook to `POST /api/v1/subscriptions/webhooks/apple`.
  - Server verifies Apple JWS signature chain against Apple Root CA certificates before granting entitlements.

### 2.5 Dalle Text AI Assistant
- **Primary Model**: Google Gemini Flash / Flash-Lite (`gemini-2.5-flash` / `gemini-2.5-flash-lite`) or OpenAI Economy (`gpt-4o-mini` / `gpt-5-nano` equivalent) via `packages/providers`.
- **Scope**: Text-only Q&A, study/LMS helper, multilingual (`en`, `hi`, `ne`) writing/summarization.
- **Explicitly Excluded**: Image generation, voice AI, custom model fine-tuning.
- **Controls**: Per-user daily token/request quota (Free vs. Premium tiers), prompt safety filters, PII redaction, and `Idempotency-Key` request deduplication.

### 2.6 Object Storage, Video Pipeline & CDN
- **Storage**: Cloudflare R2 (S3-compatible API via `@aws-sdk/client-s3`) with `$0` egress, presigned `PUT` URLs for direct client upload, and CDN custom domain (`media.zoomlefly.com`).
- **Video Processing (Two Supported Options)**:
  - **Option A (Self-Hosted FFmpeg Worker)**: `apps/media-worker` runs FFmpeg to produce 360p/720p/1080p HLS (`.m3u8` + `.ts`/`.m4s`) + JPEG thumbnails uploaded back to R2. Lower ongoing variable cost, higher worker CPU requirement.
  - **Option B (Cloudflare Stream)**: Direct creator uploads, automatic adaptive HLS transcoding, signed playback tokens. Higher per-minute predictable cost ($5/1,000 min stored + $1/1,000 min delivered), zero transcoding server ops.

### 2.7 Push Notifications, Email & SMS
- **Push**: Firebase Cloud Messaging (FCM HTTP v1 via `firebase-admin` service account) for Android & Web; Apple Push Notification service (APNs `.p8` key) via FCM or direct HTTP/2 client for iOS.
- **Email**: Resend / AWS SES / Postmark via SMTP or REST API (`SPF`, `DKIM`, `DMARC` configured on `zoomlefly.com`).
- **SMS OTP**:
  - **Nepal (+977)**: Sparrow SMS or Aakash SMS (local carrier routing).
  - **India (+91)**: MSG91 / Gupshup with DLT Entity & Template ID registration required prior to production OTPs.

---

## 3. Credential Governance & Secret Rotation

1. Zero third-party secrets in Git, `.env.example`, or client bundles (`NEXT_PUBLIC_*` / `EXPO_PUBLIC_*`).
2. Pre-commit and CI `gitleaks` scanning enforced across all 3 repositories.
3. Separate sandbox/test credentials (`dev`/`staging`) and production credentials (`prod`) managed via environment secret stores (Vercel Env, GitHub Secrets, EAS Secrets, Docker Secrets/Vault).
4. Webhook endpoints must reject unsigned requests (`401`/`403`) and verify signatures with constant-time comparison (`crypto.timingSafeEqual`).
