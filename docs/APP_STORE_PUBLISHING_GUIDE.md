# Zoomle Fly — Apple App Store Publishing Guide

**Document Status**: Phase 1 Engineering Specification  
**Account Ownership**: Client-owned Apple Developer Program account ($99 Year-1 Developer-borne within ₹3,80,000 scope; Year 2+ renewal client-borne).

---

## 1. App Store Connect Initial Setup

1. **Bundle ID & App Record**:
   - Register `com.zoomlefly.app` *(pending Phase 1 approval)* in Apple Developer Portal with capabilities: **Push Notifications**, **In-App Purchase**, **Associated Domains**.
   - Create App Record in **App Store Connect** (Primary Language: English, SKU: `zoomle-fly-ios`).
2. **Subscriptions Setup (`SUB01`)**:
   - Create Subscription Group: `Zoomle Fly Premium`.
   - Create Auto-Renewable Subscriptions: `zoomle_premium_monthly` & `zoomle_premium_yearly` with localized display names, descriptions, and review screenshot.
   - Configure **App Store Server Notifications V2** URL:
     - Production: `https://api.zoomlefly.com/api/v1/subscriptions/webhooks/apple`
     - Sandbox: `https://staging-api.zoomlefly.com/api/v1/subscriptions/webhooks/apple`
3. **API Key for Server Verification**:
   - Generate an **In-App Purchase Key** (`.p8`) + **App Store Connect API Key** in Users and Access → Integrations, and load securely into `Zoomle-Fly-Backend` env.

---

## 2. Apple Review Compliance Guardrails (Critical)

Apple App Review frequently rejects social + UGC + AI + IAP apps unless the following are built and verified before submission:

| Guideline | Requirement in Zoomle Fly |
| :--- | :--- |
| **Guideline 1.2 (User-Generated Content)** | Must provide: (a) EULA/Terms requiring acceptance on signup (`no objectionable content`), (b) In-app **Report Content / Report User** action on every post, reel, comment, story, and message, (c) In-app **Block User** that immediately hides blocked user's content from feed/chat, (d) Admin moderation SLA (`<= 24h` action). |
| **Guideline 3.1.1 (In-App Purchase)** | Mobile digital subscriptions (`SUB01` Premium) MUST exclusively use **Apple StoreKit 2** (`expo-iap`). Do **not** link out to Razorpay/Khalti/eSewa web checkouts inside iOS app for Premium subscriptions. Include a visible **"Restore Purchases"** button on the Subscription screen. |
| **Guideline 5.1.1(v) (Account Deletion)** | Must provide an in-app **Delete Account** flow (`Settings → Account → Delete Account`) that permanently schedules/removes user PII and authentication credentials. |
| **Guideline 5.1.2 (ATT & Privacy)** | Present iOS **App Tracking Transparency (`ATT`)** prompt before accessing IDFA for personalized AdMob ads; degrade cleanly to non-personalized ads if denied. |
| **Guideline 2.5.18 / Ads & AI** | Clearly label **Sponsored / Ad** cards; provide **Report AI Response** option in Dalle AI assistant; confirm Quizzes/Puzzles do not constitute real-money gambling. |

---

## 3. App Privacy Nutrition Labels

Configure accurately in **App Store Connect → App Privacy**:
- **Contact Info**: Name, Email Address, Phone Number (App Functionality, Linked to User).
- **User Content**: Photos, Videos, Text Posts, Messages, Audio inside uploaded videos (App Functionality, Linked to User).
- **Purchases**: Purchase History (App Functionality, Linked to User).
- **Identifiers**: User ID (App Functionality), Device ID / IDFA (Third-Party Advertising — *Tracking = Yes* only when ATT granted).
- **Diagnostics**: Crash Data, Performance Data (App Functionality, Not Linked or Linked per telemetry config).
- **Privacy Policy URL**: `https://zoomlefly.com/privacy`
- **Support URL**: `https://zoomlefly.com/support`

---

## 4. Store Assets & Metadata

- **Screenshots**: Required for **6.9" / 6.7" iPhone** (`1290 × 2796` or `1320 × 2868`) and **6.5" iPhone** (`1284 × 2778`); upload iPad screenshots if tablet support is enabled (recommend `supportsTablet: false` in Phase 1/23 unless iPad layout QA is scoped).
- **App Review Notes**:
  - Provide demo reviewer credentials (with static test OTP or password login).
  - Explain **Rewarded Ad-Free Reels** clearly (users may optionally watch rewarded video ads for temporary ad-free Reels passes, or purchase Premium via StoreKit 2).
  - Explain **Messaging Lock** (user-configured PIN/Face ID privacy lock on 1-to-1 inbox).

---

## 5. TestFlight & Final Submission

1. Upload signed `.ipa` via `eas submit --platform ios --profile production` (or Transporter).
2. Distribute via **TestFlight** to internal + client testers; verify StoreKit 2 Sandbox purchase, Restore Purchases, UMP + ATT + AdMob test ads, Push Notifications, and Account Deletion.
3. Switch AdMob config to Production Ad Unit IDs, rebuild final production `.ipa` if env-embedded, re-verify `app-ads.txt`, and submit **App for Review** with **Manual Release** or **Phased Release (7-day rollout)** selected.
