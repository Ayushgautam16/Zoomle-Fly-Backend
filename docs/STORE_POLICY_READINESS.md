# Store Policy Readiness Checklist (Google Play & Apple App Store)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Pre-Submission Compliance Matrix for Android (`Google Play Console`) & iOS (`App Store Connect`)  
> **Applies To**: `Zoomle-Fly-Mobile`, `Zoomle-Fly-Backend`, `Zoomle-Fly-Web` (`apps/customer-web` legal pages)

---

## 1. Account & Ownership Baseline

- **Google Play Console**: Client-owned account (`$25` one-time fee borne by Patkar Infotech per revised ₹3,80,000 quotation).
- **Apple Developer Program**: Client-owned account (`$99` Year-1 fee borne by Patkar Infotech per revised ₹3,80,000 quotation).
- **Bundle / Package ID**: `com.zoomlefly.app` (proposed, pending final registration confirmation).
- **Client Legal Entity & Contact**: Verified D-U-N-S (if Apple Organization account) / PAN / Government ID matching Play Console & App Store Connect trader verification.

---

## 2. Apple App Store Review Guidelines Readiness

| Guideline | Requirement | Zoomle Fly Implementation | Status Gate |
|---|---|---|---|
| **1.2 User-Generated Content (UGC)** | EULA/Terms acceptance, filter objectionable content, Report button, Block User, timely moderation contact | Implemented in `Zoomle-Fly-Mobile` & `apps/super-admin` ([CONTENT_MODERATION_POLICY.md](./CONTENT_MODERATION_POLICY.md)) | Verified before TestFlight / Review |
| **2.1 App Completeness & Demo Account** | Fully functional build, no "coming soon" stubs, active demo credentials for reviewer | Provide non-admin demo user + test instructions (including Reels, Chat, AI, Ads, IAP Sandbox) in App Review Notes | Mandatory in submission |
| **3.1.1 In-App Purchase (Digital Goods)** | All mobile digital subscriptions unlocked inside iOS app MUST use StoreKit 2 IAP | Android uses Google Play Billing; iOS uses StoreKit 2 (`expo-iap`); **NO** external Razorpay/eSewa/Khalti checkout buttons inside iOS mobile app | Verified in UI & build review |
| **3.1.2 Subscriptions** | Clear pricing, billing period, auto-renewal disclosure, Privacy Policy & Terms links on paywall + "Restore Purchases" button | Paywall displays localized StoreKit 2 price, duration, auto-renew terms, Privacy/Terms URLs, and **Restore Purchases** action | Mandatory on paywall |
| **5.1.1(v) Account Deletion** | In-app self-service account deletion when account creation is supported | `Settings -> Account -> Delete Account` executes real server anonymization/purge with IAP cancellation notice ([DATA_PRIVACY_AND_RETENTION.md](./DATA_PRIVACY_AND_RETENTION.md)) | Verified E2E |
| **5.1.2 Data Use & ATT** | `NSUserTrackingUsageDescription` + ATT prompt before IDFA/tracking; honor "Ask App Not to Track" | `expo-tracking-transparency` runs before `mobileAds().initialize()`; denial sets `requestNonPersonalizedAdsOnly: true` | Verified on iOS device |
| **Age Rating & AI Safety** | Accurate 12+/17+ questionnaire; Dalle AI output moderation & report option | Dalle AI includes safety filters + Report button; age gate >= 13 enforced | Verified |

---

## 3. Google Play Policy & Data Safety Readiness

| Policy Area | Requirement | Zoomle Fly Implementation |
|---|---|---|
| **Target API Level** | Target latest Play Console required Android API level (Expo SDK 58 / Android 15+ target SDK compliance) | Configured in `Zoomle-Fly-Mobile/app.config.ts` & EAS build profile |
| **Play Billing Policy** | All in-app digital subscriptions on Android use Google Play Billing (`v9.1+` via `expo-iap`) | Verified; external India/Nepal gateways restricted to `Zoomle-Fly-Web` |
| **Account Deletion Policy** | Both in-app deletion AND public **Web Account Deletion URL** (`https://zoomlefly.com/account-deletion`) declared in Play Console | Hosted on `apps/customer-web` + in-app Settings |
| **Ads & AD_ID Declaration** | Declare **"Yes, my app contains ads"** in Play Console; declare `com.google.android.gms.permission.AD_ID` usage for AdMob + Analytics | Configured in manifest & Play Console |
| **Data Safety Form Accuracy** | Disclose every collected data type: Name, Email, Phone, User ID, Photos/Videos, Messages (in-transit encrypted), Purchase History, App Interactions, Crash Logs, Device/Ad IDs; mark whether encrypted in transit & deletable | Cross-checked against actual SDKs (`react-native-google-mobile-ads`, `expo-iap`, `FCM`, `Sentry/OTel`) |
| **App Access Credentials** | Provide working reviewer test account (bypassing OTP via dedicated App Review test credential or static review OTP documented securely in Play Console App Access) | Dedicated sandbox review account documented |
| **UGC & Child Safety Standards** | Published Child Safety Standards (CSAE/CSAM zero-tolerance policy) URL if classified as social app in Play Console | Published on `apps/customer-web/legal/child-safety` + `apps/super-admin` P0 CSAM queue |

---

## 4. Public Legal & Compliance URLs Required Before Submission (`apps/customer-web`)

Every URL below MUST return `200 OK` publicly without login on `zoomlefly.com` (localized or clear English baseline + `hi`/`ne` support):
1. `/legal/privacy-policy` (covering Social, Chat, Dalle AI, Payments, AdMob, UMP/ATT, retention)
2. `/legal/terms-of-service` (covering UGC zero-tolerance EULA, Subscriptions, Custom Ads)
3. `/legal/community-guidelines` (moderation & reporting rules)
4. `/legal/child-safety` (Play Console Social App CSAE/CSAM compliance)
5. `/account-deletion` (Google Play mandatory web deletion instructions + authenticated web deletion flow)
6. `/app-ads.txt` (hosted at domain root `https://zoomlefly.com/app-ads.txt` containing client's verified AdMob `google.com, pub-xxxxxxxxxxxxxxxx, DIRECT, f08c47fec0942fa0` seller line once AdMob Publisher ID is finalized — critical to prevent AdMob ad-serving drops!)
