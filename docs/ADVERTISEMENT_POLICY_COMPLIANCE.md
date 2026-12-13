# Advertisement Policy Compliance (AdMob, Custom Ads, Apple & Google)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Regulatory, Platform Store, and Google AdMob Policy Compliance for All Ad Formats  
> **Applies To**: `Zoomle-Fly-Mobile`, `Zoomle-Fly-Web`, `Zoomle-Fly-Backend`

---

## 1. Google AdMob Program Policies Compliance

Violation of Google AdMob policies risks immediate ad serving limitation or permanent publisher account termination. Zoomle Fly enforces the following technical and editorial controls:

1. **Invalid Traffic & Self-Clicking Prevention**:
   - `__DEV__` / local / CI / staging builds of `Zoomle-Fly-Mobile` MUST exclusively use Google's official Test Ad Unit IDs or registered test device IDs (`setRequestConfiguration({ testDeviceIdentifiers: [...] })`).
   - Never trigger programmatic clicks, simulated impressions, or automated viewability loops.
   - Super Admin validates Ad Unit ID format (`ca-app-pub-\d{16}/\d{10}`) before saving production configs.
2. **Accidental Click & Layout Integrity**:
   - **Adaptive Top Banners**: Positioned outside swipeable/scrollable gesture edges with explicit `8px+` separator from top app navigation controls. Never placed directly beneath touch targets like Back/Search buttons.
   - **Native Feed Ads (Indices 5 & 10)**: Mandatory visible `"Ad"` / `"Sponsored"` badge; no misleading "Play" or fake close buttons; clear visual card boundary (`1px` hairline `#E3E8EF` Light / `#273244` Dark) separating ad CTA from organic post actions.
   - **Reels Interstitials (~210s active timer)**: Displayed **only** at natural swipe transitions between Reels—never abruptly on app launch, app exit, or mid-video playback, and never chained back-to-back.
3. **Rewarded Ad Policy**:
   - Strictly opt-in (`"Watch Ads for Ad-Free Reels"`).
   - Never offer real-world cash, withdrawable currency, or external gift cards as rewards (rewards are strictly in-app temporary Ad-Free Reels minutes).
   - Never coerce users to click an ad or penalize users who close before completion (simply do not grant reward if SSV did not fire).
4. **GDPR / EEA / UK & US State Privacy (Google UMP)**:
   - UMP consent form executes prior to AdMob initialization; privacy revocation option remains accessible in App Settings.
5. **Families / Age-Gating**:
   - Zoomle Fly is a 13+ (or 16+/18+ per regional consent age) general social platform, **not** directed primarily at children (`tagForChildDirectedTreatment: false`). Age gate at signup prevents underage accounts (<13) from registering.

---

## 2. Apple App Store & Google Play Ad Policies

1. **iOS App Tracking Transparency (ATT — Apple Guideline 5.1.2)**:
   - Prompt `NSUserTrackingUsageDescription` via `expo-tracking-transparency` before reading IDFA or initializing personalized ads.
   - If the user taps *"Ask App Not to Track"*, Zoomle Fly strictly sets `requestNonPersonalizedAdsOnly: true` on all `AdRequest`s and does not pass IDFA or cross-app tracking identifiers to first-party or third-party systems.
2. **Google Play Families & Ads Disclosure / Data Safety**:
   - Declare `Advertising ID` (`com.google.android.gms.permission.AD_ID`) and AdMob SDK data collection accurately in Google Play Console Data Safety form (see [STORE_POLICY_READINESS.md](./STORE_POLICY_READINESS.md)).
   - Ads must never obscure app navigation, impersonate system dialogs/notifications, or mimic Android/iOS OS alerts.

---

## 3. First-Party Custom Advertising Content Policy

Every Custom Ad submitted through `apps/advertiser-dashboard` MUST pass manual moderation by `AD_OPS_ADMIN` / `SUPER_ADMIN` before reaching `APPROVED` / `ACTIVE`:

### 3.1 Prohibited Ad Categories
- Illegal drugs, weapons, explosives, counterfeit goods, or unverified financial/crypto get-rich-quick schemes.
- Adult/NSFW sexual content, CSAM (zero tolerance, immediate account ban + NCMEC/local authority escalation), extreme violence/gore.
- Gambling/real-money betting where prohibited by Indian/Nepalese law or App Store/Play Store rules.
- Malicious redirects, phishing domains, drive-by downloads, URL shorteners masking final destinations, or `http://` unencrypted landing pages.
- Misleading claims impersonating Zoomle Fly official announcements or government agencies.

### 3.2 Mandatory Ad Disclosure & Safety Controls
- Every Custom Ad rendered in `Zoomle-Fly-Mobile` and `apps/customer-web` MUST display a localized **"Sponsored"** label (`en`: Sponsored, `hi`: प्रायोजित, `ne`: प्रायोजित) and an overflow **"Report Ad" / "Why this ad?"** menu allowing any user to flag a harmful ad directly into the `AD_OPS_ADMIN` moderation queue.
- Any active custom ad receiving >= threshold verified user reports (`ADMIN_AD_REPORT_AUTO_HOLD_THRESHOLD`) is automatically placed in `PAUSED` (`admin_pause_lock = true`) pending human review.
