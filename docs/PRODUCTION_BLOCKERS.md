# Zoomle Fly — Categorized Production & Store Release Blockers

**Document Status**: Phase 1 Risk & Dependency Register  
**Purpose**: Consolidates all external KYC, developer account, infrastructure, legal, AdMob, local Mac build tooling, and commercial sign-off blockers that must clear prior to Production Go-Live and Google Play / Apple App Store submission.  
**Cross-References**: `PENDING_CLIENT_CONFIRMATIONS.md`, `PROVIDER_ACCOUNT_OWNERSHIP_MATRIX.md`, `STORE_POLICY_READINESS.md`, `ENVIRONMENT_SETUP.md`, `RELEASE_CHECKLIST.md`

---

## 1. Blocker Severity Legend

- **P0 (Hard Release Blocker)**: Prevents production deployment, live checkout, AdMob serving, or Play Store / App Store submission.
- **P1 (Build / Pre-Beta Blocker)**: Blocks Phase 2 local native builds, TestFlight / Internal Play testing, or production OTP delivery.

---

## 2. Categorized Production & Store Release Blockers

### Category A — Merchant KYC & Payment Gateways (India `INR` & Nepal `NPR`)

| ID | Blocker | Severity | Owner | Lead Time | Impact & Resolution Gate |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **BLK-PAY-01** | **Nepal Merchant KYC (`eSewa` & `Khalti`)** | **P0** | Client (Nepal Entity) | **1–3 weeks** *(Critical Path)* | Requires Nepali business registration, PAN/VAT certificate, and Nepali settlement bank account. Blocks live `NPR` subscriptions, event tickets, and custom ad invoices until production `KHALTI_SECRET_KEY`, `ESEWA_MERCHANT_CODE`, and `ESEWA_SECRET_KEY` are issued. |
| **BLK-PAY-02** | **India Merchant KYC (`Razorpay` Primary / `Cashfree` Fallback)** | **P0** | Client (Indian Entity) | **3–7 business days** | Requires Indian PAN/GST, bank verification, and live public `zoomlefly.com` legal URLs (`Privacy Policy`, `Terms`, `Refund/Cancellation`). Blocks live `INR` payments until `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are provisioned. |
| **BLK-PAY-03** | **India DLT SMS Entity & OTP Template Registration** | **P1** | Client | **5–14 days** | Mandatory under TRAI DLT rules before sending `+91` phone OTPs via MSG91/Gupshup; Nepal `+977` requires Sparrow/Aakash SMS onboarding. Sandbox mock OTPs (`000000`) are strictly disabled in `NODE_ENV=production`. |
| **BLK-PAY-04** | **GST / PAN Tax Invoice Requirements** | **P1** | Client | 2–3 days | Confirm whether GSTIN / Nepal PAN must render on downloadable subscription and custom ad PDF/email receipts. |

### Category B — Mobile Store Developer Accounts & IAP Provisioning

| ID | Blocker | Severity | Owner | Lead Time | Impact & Resolution Gate |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **BLK-STR-01** | **Google Play Console Account & Trader Verification** | **P0** | Client (Owner) + Developer ($25 fee) | **3–7 days** | Client creates Google Play account; Developer pays **$25** fee per ₹3,80,000 scope and receives Admin/Release invite. Must complete Play Console identity/trader verification, Data Safety form, Play App Signing, `zoomle_premium_monthly`/`yearly` SKUs, and Google Cloud Pub/Sub RTDN service account before production release. |
| **BLK-STR-02** | **Apple Developer Program Enrollment & App Store Connect API Keys** | **P0** | Client (Owner) + Developer ($99 Yr-1 fee) | **5–14 days** (up to 3 wks if Org D-U-N-S) | Client enrolls Apple Developer account; Developer pays **$99 Year-1** fee. Blocks TestFlight, iOS `.ipa` signing, Sign in with Apple `.p8`, APNs `.p8`, StoreKit 2 IAP product verification, and App Store Server Notifications v2 webhook wiring. |
| **BLK-STR-03** | **Final Reverse-DNS Package / Bundle ID Lock (`com.zoomlefly.app`)** | **P1** | Client + Developer | Before Phase 3/5 | Cannot be changed once uploaded to Google Play Console or App Store Connect, or embedded into `google-services.json` / Firebase / OAuth SHA-256 fingerprints. |

### Category C — Production Domains, DNS, TLS & Deep Linking

| ID | Blocker | Severity | Owner | Lead Time | Impact & Resolution Gate |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **BLK-INF-01** | **Official Production Domains & Cloudflare DNS Cutover** | **P0** | Client + DevOps | 1–2 days | Must lock and point `zoomlefly.com` (`customer-web`), `admin.zoomlefly.com` (`super-admin`), `ads.zoomlefly.com` (`advertiser-dashboard`), `api.zoomlefly.com` (API + Socket.IO), and `media.zoomlefly.com` (R2 CDN) with **TLS 1.3** and strict CORS/cookie domains. |
| **BLK-INF-02** | **Email Deliverability DNS (`SPF`, `DKIM`, `DMARC`) & SES Sandbox Exit** | **P1** | Client + DevOps | 2–5 days | Required so email OTPs, password resets, and payment invoices do not land in spam. |
| **BLK-INF-03** | **Universal Links (`AASA`) & Android App Links (`assetlinks.json`)** | **P1** | Developer + Client | 1 day | `https://zoomlefly.com/.well-known/apple-app-site-association` and `assetlinks.json` require final Apple Team ID and Google Play App Signing SHA-256 fingerprint. |

### Category D — Legal Policies (`en` / `hi` / `ne`) & Store Compliance URLs

| ID | Blocker | Severity | Owner | Lead Time | Impact & Resolution Gate |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **BLK-LGL-01** | **Multilingual Legal Copy (`en`, `hi`, `ne`)** | **P0** | Client Legal + Developer | 3–7 days | Public HTTP `200` pages required on `zoomlefly.com` prior to Razorpay KYC and Store Review: `/legal/privacy-policy`, `/legal/terms-of-service` (UGC zero-tolerance EULA), and `/legal/community-guidelines`. |
| **BLK-LGL-02** | **Google Play Child Safety Standards URL (`/legal/child-safety`)** | **P0** | Client + Developer | 1–2 days | Mandatory for social apps on Google Play declaring CSAE/CSAM zero-tolerance standards and P0 reporting channels. |
| **BLK-LGL-03** | **Public Web Account Deletion Flow (`/account-deletion`)** | **P0** | Developer + Client | Phase 3/17 | Google Play requires both in-app deletion AND a public web URL where users can delete their account/data; Client must confirm grace period (default `14` days) and minimum user age (`13+` / `16+`). |
| **BLK-LGL-04** | **Support & Abuse Contact Mailboxes** | **P1** | Client | 1 day | Active monitored addresses (`support@zoomlefly.com`, `privacy@zoomlefly.com`, `ads@zoomlefly.com`) required for store listings and UGC moderation SLA (`<= 24h`). |

### Category E — Google AdMob Production Verification

| ID | Blocker | Severity | Owner | Lead Time | Impact & Resolution Gate |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **BLK-ADM-01** | **Production AdMob App IDs & 8 Ad Unit IDs** | **P0** | Client | 3–10 days | Dev/Staging builds MUST use official Google Test IDs to avoid policy suspension; release builds cannot ship until real Android & iOS App IDs + 8 Unit IDs (Native, Interstitial, Adaptive Banner, Rewarded x 2 OS) are swapped in. |
| **BLK-ADM-02** | **Live AdMob SSV Callback Verification** | **P0** | Client + Developer | 1 day (post-API TLS) | Must pass AdMob Console **"Verify Callback"** against `https://api.zoomlefly.com/api/v1/admob/ssv/callback` using ECDSA P-256 keys from `gstatic.com` before enabling production Rewarded Ad-Free Reels. |
| **BLK-ADM-03** | **Root-Domain `app-ads.txt` Verification** | **P0** | Client + Developer | 24–72h crawl | `https://zoomlefly.com/app-ads.txt` MUST return HTTP `200` with client's exact AdMob seller line (`pub-xxxxxxxxxxxxxxxx`) matching Play Store / App Store developer website URL; otherwise AdMob fill rate drops sharply. |
| **BLK-ADM-04** | **AdMob Reporting API OAuth/Service Credentials & UMP Consent Form** | **P1** | Client | 1–3 days | Required for live eCPM/revenue charts in Super Admin (`admob.readonly` scope) and EEA/UK GDPR UMP consent dialog compliance. |

### Category F — Local macOS Build Tooling & Environment Gaps

| ID | Blocker | Severity | Owner | Lead Time | Impact & Resolution Gate |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **BLK-ENV-01** | **Missing `JDK 17` (`temurin@17`) & Android Studio SDK 36** | **P1** | Developer (Local Mac) | 30–60 min | `java`/`javac` absent on audited `macOS 27.2.1 arm64`. Blocks local Android `expo-dev-client` Gradle builds until installed and `JAVA_HOME`/`ANDROID_HOME` configured. |
| **BLK-ENV-02** | **Missing Full `Xcode` & `CocoaPods` (`pod`)** | **P1** | Developer (Local Mac) | 1–2 hours (download) | Only CommandLineTools installed (`xcodebuild` fails). Blocks local iOS builds, Simulator QA, and linking `react-native-google-mobile-ads` / `expo-iap` until App Store Xcode + iOS platform runtime + CocoaPods are installed. |
| **BLK-ENV-03** | **Missing `pnpm`, `watchman`, `ffmpeg`, `gitleaks`, `eas-cli`, `gh`** | **P1** | Developer (Local Mac) | 15–30 min | Blocks Phase 2 workspace bootstrap, local FFmpeg `media-worker` HLS tests, and mandatory pre-commit `gitleaks` secret scans. |

### Category G — Commercial Pricing, Tier & Architecture Approvals (Section 91)

| ID | Blocker | Severity | Owner | Lead Time | Impact & Resolution Gate |
| :--- | :--- | :-: | :--- | :--- | :--- |
| **BLK-COM-01** | **Final INR & NPR Subscription Pricing** | **P1** | Client | Phase 1 Gate | Confirm sandbox defaults (`₹149/mo`, `₹1,199/yr` INR; `NPR 240/mo`, `NPR 1,920/yr` NPR) and exact Play/Apple price tiers prior to store catalog creation. |
| **BLK-COM-02** | **Rewarded Ad-Free Reels Tiers & Stacking Cap** | **P1** | Client | Phase 1 Gate | Confirm launch defaults (`2 ads -> 10m`, `3 -> 20m`, `5 -> 30m`, `120m` max cap) and `210s` active Reels interstitial timer. |
| **BLK-COM-03** | **Custom Ad Package Pricing & Settlement Rules** | **P1** | Client | Phase 1 Gate | Confirm flat package rates vs. manual quotes and whether advertisers pay exclusively online (`INR`/`NPR`) or also via Admin-marked offline settlement. |
| **BLK-COM-04** | **Video Pipeline Selection (Option A R2+FFmpeg vs. Option B CF Stream)** | **P1** | Client | Phase 1 Gate | Confirm Option A (~$84/mo @ 1k users, $0 egress, FFmpeg worker) vs. Option B (~$102/mo @ 1k users, managed Stream) before Phase 6 `media-worker` provisioning. |
| **BLK-COM-05** | **Dalle AI Provider & Daily Quota Caps + Hindi/Nepali Copy Sign-off** | **P1** | Client | Phase 1 / Phase 6 UAT | Confirm Gemini Flash-Lite vs. OpenAI Economy, Free (`15/day`) vs. Premium (`150/day`) caps, and approve `hi`/`ne` UI translations during UAT. |
