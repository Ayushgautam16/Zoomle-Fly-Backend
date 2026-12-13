# Zoomle Fly — Pending Client Confirmations (Section 91 Register)

> **Purpose**: Tracks all **58 open client/external confirmation items** from Master Specification Section 91. Engineering proceeds uninterrupted using the documented **Default Sandbox Value** behind environment/database configuration (`system_settings` / `admob_config` / `.env`) until **Mr. Lokesh Rawal (Client)** or the assigned owner provides final production confirmation.

---

## 1. Branding, Legal & Store Account Confirmations (Items 1–12)

| # | Item | Owner | Status | Default Sandbox Value | Technical / Schedule Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Final Android Application ID (`applicationId`) | Client + Developer | Pending | `com.zoomlefly.app` | Must lock before Google Play first upload & Firebase `google-services.json` generation. |
| 2 | Final iOS Bundle Identifier (`bundleIdentifier`) | Client + Developer | Pending | `com.zoomlefly.app` | Must lock before Apple Developer Portal provisioning & StoreKit/APNs setup. |
| 3 | Official Production Domain Names (Customer Web, Admin, Advertiser, API) | Client | Pending | `zoomlefly.com`, `admin.zoomlefly.com`, `ads.zoomlefly.com`, `api.zoomlefly.com` | Required for TLS certificates, CORS allowlists, Universal Links, and OAuth redirect URIs. |
| 4 | Client Google Play Console Account Invitation (Admin access for Developer) | Client | Pending | Internal Dev keystore & test track | Blocks closed/production Play Store release (Developer pays $25 fee on client account). |
| 5 | Client Apple Developer Program Enrollment & App Store Connect Access | Client | Pending | Local simulator / dev profile | Blocks TestFlight & App Store submission (Developer pays $99 Year-1 fee). |
| 6 | Official Brand Legal Entity Name & Registered Address (India/Nepal) | Client | Pending | `Zoomle Fly Digital Ecosystem` | Required for Privacy Policy, Terms of Service, invoices, and store listings. |
| 7 | Support & Abuse Contact Email Addresses (`support@`, `privacy@`, `ads@`) | Client | Pending | `support@sandbox.zoomlefly.local` | Required for Play Store Data Safety, App Store review contact, and transactional emails. |
| 8 | Privacy Policy & Terms of Service Final Legal Copy (`en`, `hi`, `ne`) | Client | Pending | Standard template placeholders | Mandatory before store review and Web/Mobile signup launch. |
| 9 | Account Deletion Grace Period (Days before hard PII anonymization) | Client | Pending | `14` days | Controls scheduled purge job in `worker`; must align with Privacy Policy disclosure. |
| 10 | Minimum Age Requirement & Youth Safety Disclosure | Client | Pending | `13+` (or `16+` per region) | Affects registration validation, Google UMP age gate, and store age ratings. |
| 11 | Official App Store & Play Store Marketing Copy, Screenshots & Category | Client + Developer | Pending | Draft from Stitch screens | Required for Phase 7 store submission. |
| 12 | Custom Email Sender Domain (`SPF`/`DKIM`/`DMARC` DNS records) | Client | Pending | Resend/SES sandbox domain | Required for reliable OTP & receipt email deliverability. |

---

## 2. Authentication, OAuth & Security Confirmations (Items 13–19)

| # | Item | Owner | Status | Default Sandbox Value | Technical / Schedule Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 13 | Google OAuth Client IDs (Web, Android SHA-1/256, iOS) | Client + Developer | Pending | Sandbox Firebase/GCP project | Required for production Google Sign-In. |
| 14 | Apple Sign-In Service ID & Private Key (`.p8`) for iOS & Web | Client + Developer | Pending | Disabled / dev stub on simulator | Mandatory for iOS App Store approval because Google Sign-In is offered. |
| 15 | SMS / Phone OTP Provider Selection & Sender ID (India DLT / Nepal SMS) | Client | Pending | Console/mock OTP in sandbox (`000000` disabled in prod) | India requires DLT registration; Nepal requires Sparrow SMS/Twilio/etc. |
| 16 | Super Admin MFA Enforcement Policy (Mandatory TOTP for all admins?) | Client | Pending | Mandatory for `super_admin`, optional for test | Affects Admin onboarding flow in Phase 6. |
| 17 | Super Admin IP Allowlist / VPN Requirement | Client | Pending | Open via HTTPS + TOTP (rate-limited) | Easy config update in WAF/Nginx if static office IPs are supplied. |
| 18 | Messaging Lock Default Mode for New Users | Client | Pending | `everyone` (user can switch to `followers_only` or `locked`) | Stored in `user_privacy_settings` default value. |
| 19 | Messaging Lock Behavior when `followers_only` (Hard block vs. Pending Request) | Client | Pending | Hard block non-followers with clear UI notice | Affects `MessagingModule` policy check and UI state. |

---

## 3. Payment Gateways — India (INR) & Nepal (NPR) & IAP (Items 20–31)

| # | Item | Owner | Status | Default Sandbox Value | Technical / Schedule Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 20 | India Primary Gateway Selection (Razorpay vs. Cashfree) | Client | Pending | **Razorpay Test Mode** (`rzp_test_*`) | Determines primary INR SDK/webhook adapter enabled in prod. |
| 21 | India Merchant KYC & Production API Key / Webhook Secret | Client | Pending | Sandbox test keys in `.env` | Blocks live INR subscription & custom ad payments until KYC clears. |
| 22 | Nepal Primary Gateway Selection (eSewa vs. Khalti vs. Both) | Client | Pending | **Both adapters built; eSewa & Khalti Sandbox** | Both adapters isolated behind `NepalPaymentProvider`. |
| 23 | Nepal Merchant Account KYC & Production Credentials (eSewa Merchant Code / Khalti Live Secret) | Client | Pending | Official eSewa/Khalti UAT test credentials | Blocks live NPR payments until client merchant approval completes. |
| 24 | Subscription Plan Pricing in INR (Premium Monthly & Premium Yearly) | Client | Pending | `₹149 / month`, `₹1,199 / year` | Seeded in `subscription_plans`; editable via Admin without deploy. |
| 25 | Subscription Plan Pricing in NPR (Premium Monthly & Premium Yearly) | Client | Pending | `NPR 240 / month`, `NPR 1,920 / year` | Seeded in `subscription_plans`; never dynamically FX-converted at checkout. |
| 26 | Google Play Billing Product IDs / Base Plans (`premium_monthly`, `premium_yearly`) | Client + Developer | Pending | `zoomle_premium_monthly`, `zoomle_premium_yearly` | Must match Play Console Monetize catalog before Phase 5 IAP QA. |
| 27 | Google Cloud Pub/Sub Topic & Service Account for Play RTDN | Client + Developer | Pending | Mock RTDN payload test | Required for automated Android renewal/cancellation sync. |
| 28 | Apple App Store Connect IAP Product IDs & Shared/App Store Server API Key | Client + Developer | Pending | StoreKit local `.storekit` config file | Required for Sandbox/Production StoreKit 2 receipt & JWS verification. |
| 29 | Tax / GST / VAT Invoice Requirements on Subscription & Ad Receipts | Client | Pending | Gross inclusive pricing, standard receipt PDF/email | Affects invoice template fields if GSTIN/PAN must appear. |
| 30 | Subscription Grace Period & Account Hold Duration (Days) | Client | Pending | `3` days grace period | Stored in `subscription_plans` / IAP handler config. |
| 31 | Refund Handling Policy (Immediate entitlement revocation vs. period end) | Client | Pending | Immediate entitlement revocation on verified refund webhook | Implemented in `SubscriptionsModule` webhook handlers. |

---

## 4. Google AdMob, SSV & Rewarded Ad-Free Reels Confirmations (Items 32–41)

| # | Item | Owner | Status | Default Sandbox Value | Technical / Schedule Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 32 | Client Google AdMob Account Setup & App IDs (Android & iOS) | Client | Pending | Official Google AdMob Test App IDs | Must swap before release build; test IDs mandatory during dev to avoid policy ban. |
| 33 | Production AdMob Ad Unit IDs (Native Feed, Reels Interstitial, Adaptive Banner, Rewarded — Android & iOS = 8 units) | Client | Pending | Official Google Test Ad Unit IDs | Configurable via `admob_config` / build env; no code rewrite required. |
| 34 | AdMob SSV Callback Public Endpoint Verification & AdMob Console Wiring | Client + Developer | Pending | `https://api-staging.zoomlefly.com/api/v1/admob/ssv/callback` | Verified via AdMob Console "Verify Callback" test before release. |
| 35 | Google AdMob Reporting API OAuth/Service Credentials (`admob.readonly`) | Client | Pending | Mock reporting snapshot seeder in staging | Required for live revenue/eCPM charts in Super Admin Panel. |
| 36 | Native Feed Ad Injection Positions & Repeat Cadence | Client | Pending | Positions **`5`** and **`10`**, then every `10` items (configurable) | Remote-configured in `admob_config.native_feed_positions`. |
| 37 | Reels Interstitial Active Playback Timer Threshold (Seconds) | Client | Pending | **`210`** seconds (~3.5 min active watch time) | Remote-configured in `admob_config.reels_interstitial_seconds`. |
| 38 | Rewarded Ad-Free Reels Tier Matrix (Views Required → Minutes Granted) | Client | Pending | **`2 ads → 10 min`**, **`3 ads → 20 min`**, **`5 ads → 30 min`** | Stored as JSON tiers in `admob_config.rewarded_tiers`; dynamic UI render. |
| 39 | Rewarded Ad-Free Pass Stacking Rule (Extend expiry vs. Replace vs. Cap) | Client | Pending | Extend remaining expiry up to max `120` min cap | Enforced in `AdmobService.grantAdFreePass()`. |
| 40 | Adaptive Top Banner Eligible Screens List | Client | Pending | Home Feed, Explore, Communities, Courses, Events (excluded on Reels & Chat) | Remote-configured in `admob_config.banner_screens`. |
| 41 | Google UMP GDPR/Consent Message Configuration in AdMob Console | Client + Developer | Pending | UMP test geography simulation | Mandatory for EU/UK compliance and Google AdMob policy. |

---

## 5. Custom Advertising & Advertiser Dashboard Confirmations (Items 42–46)

| # | Item | Owner | Status | Default Sandbox Value | Technical / Schedule Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 42 | Custom Ad Pricing Model (Flat package rates vs. manual quote per campaign) | Client | Pending | Fixed manual package tiers (e.g., 7-day / 14-day / 30-day) | Seeded in `ad_packages` / `custom_ad_campaigns`. |
| 43 | Allowed Custom Ad Creative Formats & Dimensions (Image ratios, max video duration/MB) | Client + Developer | Pending | Feed `16:9` / `1:1` (≤5MB), Banner `320x50` / `728x90`, Video ≤30s (≤25MB) | Enforced on `MediaModule` presigned upload & Advertiser validation. |
| 44 | Advertiser Onboarding Approval Rule (Auto-active account vs. Admin KYC review) | Client | Pending | Admin must approve advertiser account (`pending` → `approved`) | Gate in `AdvertiserAuthGuard` & campaign submission. |
| 45 | Custom Ad vs. AdMob Priority Rule on Feed Slots (When both exist) | Client | Pending | Custom Ads at slots `3` & `8`; AdMob Native strictly at `5` & `10` | Prevents slot collision and preserves AdMob compliance. |
| 46 | Custom Ad Settlement Workflow (Online INR/NPR checkout vs. Admin manual invoice mark-paid) | Client | Pending | Support both online checkout and Admin manual invoice approval | Covered in `custom_ad_invoices`. |

---

## 6. Dalle AI, Challenges, Content, Media & Infra Confirmations (Items 47–58)

| # | Item | Owner | Status | Default Sandbox Value | Technical / Schedule Impact |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 47 | Dalle AI Upstream LLM Provider & API Key (Gemini / OpenAI / Anthropic) | Client + Developer | Pending | **Gemini API (`gemini-2.5-flash` / `gemini-3-flash`)** via `AIProvider` interface | Abstracted behind `AiProviderAdapter`; swappable via env/config. |
| 48 | Dalle AI Daily Message / Token Quotas (Free vs. Premium) | Client | Pending | Free: `15` prompts/day; Premium: `150` prompts/day | Enforced in `ai_usage_quotas` + Redis counter. |
| 49 | Dalle AI System Persona & Safety Guardrails (Disallowed topics/languages) | Client | Pending | Helpful assistant supporting `en`/`hi`/`ne`, standard safety blocks | Stored in `system_settings.ai_system_prompt`. |
| 50 | Section 14A Puzzles, Tasks & Quiz Challenges Initial Content Pack & Point Values | Client | Pending | 10 sample puzzles, 5 daily tasks, 5 multi-language quizzes seeded | Editable directly via Super Admin Panel. |
| 51 | Challenge Leaderboard Reset Cadence (Weekly / Monthly / All-Time) | Client | Pending | Weekly + All-Time views | Supported by `user_challenge_stats` materialized/indexed periods. |
| 52 | LMS Initial Seed Courses & Achievement Badge Artwork | Client | Pending | 2 demo courses + SVG badges from design system | Editable via Super Admin Panel. |
| 53 | Object Storage & CDN Provider Selection (AWS S3+CloudFront vs. Cloudflare R2) | Client + Developer | Pending | **Cloudflare R2** (`$0.015/GB-mo`, `$0` egress) or MinIO in local Docker | Abstracted via S3-compatible `@aws-sdk/client-s3` adapter. |
| 54 | Video Transcoding Strategy (Self-hosted FFmpeg `media-worker` vs. Cloudflare Stream) | Client + Developer | Pending | **Self-hosted FFmpeg `media-worker`** (S3/R2 HLS output) | Zero vendor lock-in; `VideoPipelineAdapter` supports Stream swap later. |
| 55 | Max Media Upload Limits (Post image MB, Reel duration/MB, Long Video duration/MB) | Client + Developer | Pending | Post img `10MB`; Reel `90s / 100MB`; Long video `60min / 1GB` | Enforced in `MediaModule` presigned URL policy & `media-worker`. |
| 56 | Nepali (`ne`) & Hindi (`hi`) UI Translation Sign-off | Client | Pending | Developer-authored initial `en`/`hi`/`ne` JSON dictionaries | Client reviews terminology during Phase 6 UAT. |
| 57 | Production Cloud Hosting Provider & Region (AWS `ap-south-1` Mumbai vs. DO Bangalore/Singapore) | Client + Developer | Pending | **AWS `ap-south-1` (Mumbai)** or **DigitalOcean Bangalore** (low latency to India & Nepal) | Selected for lowest RTT to Nepal & India users. |
| 58 | Automated Database Backup Retention Window & Disaster Recovery RPO/RTO | Client + Developer | Pending | Daily encrypted PG dump + WAL archiving (30-day retention; RPO ≤ 15m, RTO ≤ 2h) | Configured in `infrastructure/` backup scripts. |
