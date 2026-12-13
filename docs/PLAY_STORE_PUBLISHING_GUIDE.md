# Zoomle Fly — Google Play Store Publishing Guide

**Document Status**: Phase 1 Engineering Specification  
**Account Ownership**: Client-owned Google Play Console account ($25 one-time fee, Developer-borne within ₹3,80,000 scope).

---

## 1. Pre-Submission Checklist & Compliance Setup

1. **Google Play Console Verification**:
   - Complete Developer Identity / Organization verification (D-U-N-S if organization, or personal ID + address verification).
   - Enable **Google Play App Signing** before uploading first `.aab`.
   - Note: Newly created personal Play Console accounts require closed testing (12 testers opted-in for 14 continuous days) prior to Production access—verify account type (Organization vs. Personal) in Phase 2 so closed testing window is planned inside the 80–110 day schedule if needed.
2. **Target SDK & Billing Compliance (2026)**:
   - `targetSdkVersion` `>= 36` (Android 16).
   - **Play Billing Library v9.1+** via `expo-iap` for digital subscriptions (`zoomle_premium_monthly`, `zoomle_premium_yearly`).
   - Do **not** route in-app digital subscription upgrades through Razorpay/Khalti/eSewa on Google Play Android builds (violates Play Payments policy); regional gateways may only be used for Web purchases or excluded physical/event tickets where permitted by policy.

---

## 2. Store Listing & Visual Assets

Prepare localized metadata (English `en-US` default, Hindi `hi-IN`, Nepali `ne-NP` if desired):
- **App Name**: `Zoomle Fly` (max 30 chars)
- **Short Description** (max 80 chars) & **Full Description** (max 4,000 chars) — ensure descriptions mention Social, Stories, Reels, LMS, Events, Puzzles/Quizzes, Dalle AI, and Ad-Free Subscriptions accurately.
- **App Icon**: `512 × 512 px` 32-bit PNG (alpha allowed, <= 1 MB).
- **Feature Graphic**: `1024 × 500 px` PNG/JPEG.
- **Screenshots**: Minimum 4–8 phone screenshots (`16:9` or `9:16`, min `320 px`, max `3840 px`), showcasing both Light and Dark Stitch UI themes.

---

## 3. Mandatory Policy Declarations in Play Console

| Section | Required Declarations |
| :--- | :--- |
| **App Access** | Provide a working non-admin test reviewer account (email + password + static/test OTP bypass for Play reviewers) so Google reviewers can test Feed, Reels, Chat, Challenges, and Premium features. |
| **Ads Declaration** | Select **"Yes, my app contains ads"** (Google AdMob + Custom Ads). |
| **Data Safety Form** | Declare: Account info (name, email, phone), User Content (posts, photos, videos, chat), Financial info (purchase history via Play Billing), App Activity (interactions, watch history), Device/Ad IDs (`AD_ID` for AdMob & analytics). Confirm **encrypted in transit** and provide **Account Deletion URL** (`https://zoomlefly.com/account/delete`). |
| **Account Deletion Requirement** | Google Play mandates both in-app deletion (`Settings → Delete Account`) AND a public web deletion request page (`https://zoomlefly.com/account/delete`). |
| **Advertising ID (`AD_ID`)** | Declare `Advertising ID` used for **Advertising or marketing** and **Analytics**. |
| **Content Rating (IARC)** | Complete questionnaire accurately for User-Generated Content (social feeds, 1-to-1 chat, report/block tools present). Target **12+ / Teen** or **16+** depending on UGC rating rules. |
| **Financial & AI Disclosures** | Clarify Quizzes/Puzzles (Section 14A) do **not** offer real-money gambling or cash payouts; Dalle AI includes user **Report AI Content** button. |

---

## 4. Subscription SKU & RTDN Setup

1. Create subscription products in **Monetize → Products → Subscriptions**:
   - `zoomle_premium_monthly` (Monthly base plan)
   - `zoomle_premium_yearly` (Yearly base plan)
2. Configure **Real-Time Developer Notifications (RTDN)**:
   - Create Google Cloud Pub/Sub topic + push subscription pointing to `https://api.zoomlefly.com/api/v1/subscriptions/webhooks/google-play`.
   - Grant `Pub/Sub Publisher` role to `google-play-developer-notifications@system.gserviceaccount.com`.
3. Link Google Cloud Service Account in **Play Console → Users and permissions** (`View financial data`, `Manage orders and subscriptions`) for server-side receipt verification.

---

## 5. Staged Rollout & Release Steps

1. Upload signed `.aab` (`eas submit --platform android --profile production` or manual upload) to **Internal Testing** track first.
2. Verify Play Billing purchase, AdMob live ads, `app-ads.txt` verification in AdMob console, and FCM push on Internal track.
3. Promote to **Closed Testing** (if required by account type) → **Production** with staged rollout (`10% → 25% → 50% → 100%`) while monitoring Crashlytics/Sentry & ANR rate (`< 0.47%` bad behavior threshold).
