# Google AdMob Integration (`react-native-google-mobile-ads`, UMP & ATT)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Google AdMob SDK Integration for Android & iOS (`31` AdMob requirements in Revised Quotation)  
> **Applies To**: `Zoomle-Fly-Mobile` (`Expo SDK 58`, Custom Dev Build / EAS), `Zoomle-Fly-Backend` (`apps/api`, `apps/worker`), `Zoomle-Fly-Web` (`apps/super-admin`)

---

## 1. Architecture & Build Constraints

- **Mobile Package**: `react-native-google-mobile-ads` configured via Expo Config Plugin in `Zoomle-Fly-Mobile/app.config.ts`.
- **Custom Dev Build Required**: Because `react-native-google-mobile-ads` embeds native Google Mobile Ads SDKs (Android + iOS `GADApplicationIdentifier`), it **cannot** run in Expo Go. All testing and releases use `expo-dev-client` and EAS Build.
- **No AdSense on Web**: Per revised scope, Google AdSense website integration is **excluded**; AdMob serves exclusively inside `Zoomle-Fly-Mobile` (Android & iOS). No fake/synthetic web AdMob placeholders are permitted.
- **Store / App ID Configuration**:
  - `app.config.ts` injects `androidAppId` and `iosAppId` from EAS environment secrets (`ADMOB_ANDROID_APP_ID`, `ADMOB_IOS_APP_ID`), using official Google test App IDs strictly in `development`/`preview` profiles and client-owned production App IDs in `production` builds.
  - Individual Ad Unit IDs (`banner`, `native_feed`, `reels_interstitial`, `rewarded_reels`) are fetched dynamically from `GET /api/v1/ads/config` (managed in `apps/super-admin`) with build-time safe fallback constants, allowing instant kill-switches or unit rotation without an App Store binary release.

---

## 2. Consent & Privacy Gate Sequence (Google UMP + iOS ATT)

AdMob MUST NOT initialize (`mobileAds().initialize()`) or request ads until privacy consent has been resolved in the strict order required by Google GDPR/EEA/UK policy and Apple App Store Guideline 5.1.2:

```
App Launch (Signed-in or Eligible Guest Screen)
      |
      v
1. [iOS Only] Check / Request App Tracking Transparency (ATT)
   expo-tracking-transparency: requestTrackingPermissionsAsync()
   (Shown after brief pre-prompt explaining personalized vs non-personalized ads;
    NSUserTrackingUsageDescription declared in Info.plist)
      |
      v
2. Google User Messaging Platform (UMP) Consent SDK
   AdsConsent.requestInfoUpdate({ debugGeography / tagForUnderAgeOfConsent })
   -> If consentStatus === REQUIRED && isConsentFormAvailable:
      AdsConsent.showForm()
      |
      v
3. Evaluate AdsConsent.getPurposeConsents() / canRequestAds
   -> If canRequestAds === true:
      mobileAds().setRequestConfiguration({ ... })
      await mobileAds().initialize()
   -> If user opted out of personalized ads (or ATT denied):
      Pass requestNonPersonalizedAdsOnly: true on every AdRequest!
   -> If canRequestAds === false:
      Do NOT load or show AdMob ads (degrade gracefully without crashing).
```

### 2.1 Privacy Settings Re-Entry
- `Zoomle-Fly-Mobile` Settings screen includes a **"Privacy & Ad Consent"** button (visible whenever `AdsConsent.getConsentInfo().privacyOptionsRequirementStatus === 'REQUIRED'`) calling `AdsConsent.showPrivacyOptionsForm()`, fulfilling Google's mandatory consent revocation requirement.

---

## 3. Supported Ad Formats & Unit Inventory

| Format | Placement | Platform Support | Admin-Configurable Controls |
|---|---|---|---|
| **Native Advanced Ad** | Home / Explore Feed (indices 5 & 10) | Android & iOS | `nativeFeedEnabled`, `feedSlotIndices: [5, 10]`, `androidUnitId`, `iosUnitId` |
| **Interstitial Ad** | Reels Player (~210s active watch timer) | Android & iOS | `reelsInterstitialEnabled`, `reelsActiveIntervalSeconds: 210`, `androidUnitId`, `iosUnitId` |
| **Anchored Adaptive Banner** | Top banner on eligible list/detail screens | Android & iOS | `topBannerEnabled`, `androidUnitId`, `iosUnitId` |
| **Rewarded Ad** | Unlock Ad-Free Reels (with Google SSV) | Android & iOS | `rewardedReelsEnabled`, reward tier table (`2/3/5` ads -> `10/20/30` min), `androidUnitId`, `iosUnitId` |

*(Detailed placement rules, suppression logic, and UX safeguards are specified in [ADMOB_PLACEMENT_RULES.md](./ADMOB_PLACEMENT_RULES.md).)*

---

## 4. `app.json` / `app.config.ts` & Native Manifest Requirements

1. **Android (`AndroidManifest.xml` via Expo plugin)**:
   - `com.google.android.gms.ads.APPLICATION_ID`
   - `com.google.android.gms.permission.AD_ID` (required for Android 13+ Advertising ID declaration in Play Console Data Safety).
   - `delay_app_measurement_init: true` until UMP consent resolves.
2. **iOS (`Info.plist` via Expo plugin)**:
   - `GADApplicationIdentifier`
   - `GADDelayAppMeasurementInit: true`
   - `NSUserTrackingUsageDescription`: Clear localized explanation (e.g., `"Your data is used to deliver relevant ads and support free access to Zoomle Fly."`).
   - `SKAdNetworkItems`: Include Google's official SKAdNetwork identifier list bundled by `react-native-google-mobile-ads`.

---

## 5. Backend Ad Config Endpoint (`GET /api/v1/ads/config`)

Returns real-time configuration from PostgreSQL/Redis (`admob_configs` table) tailored to the authenticated user's entitlement state:

```json
{
  "adsSuppressedBySubscription": false,
  "adFreeReelsUntil": "2026-12-13T18:30:00.000Z",
  "platforms": {
    "android": {
      "nativeFeedUnitId": "ca-app-pub-...",
      "reelsInterstitialUnitId": "ca-app-pub-...",
      "topBannerUnitId": "ca-app-pub-...",
      "rewardedReelsUnitId": "ca-app-pub-..."
    },
    "ios": {
      "nativeFeedUnitId": "ca-app-pub-...",
      "reelsInterstitialUnitId": "ca-app-pub-...",
      "topBannerUnitId": "ca-app-pub-...",
      "rewardedReelsUnitId": "ca-app-pub-..."
    }
  },
  "rules": {
    "nativeFeedEnabled": true,
    "nativeFeedPositions": [5, 10],
    "reelsInterstitialEnabled": true,
    "reelsInterstitialActiveSeconds": 210,
    "topBannerEnabled": true,
    "rewardedReelsEnabled": true,
    "rewardTiers": [
      { "adsRequired": 2, "durationMinutes": 10 },
      { "adsRequired": 3, "durationMinutes": 20 },
      { "adsRequired": 5, "durationMinutes": 30 }
    ]
  }
}
```

### 5.1 Environment & Test-Ad Guardrails
- `Zoomle-Fly-Backend` validates in `Super Admin` save endpoints that Google's public sample ad unit IDs (`ca-app-pub-3940256099942544/*`) cannot accidentally be saved into a `production` config row without an explicit `allowTestUnits` warning acknowledgment, and `Zoomle-Fly-Mobile` `__DEV__` builds automatically force `TestIds` to prevent invalid-traffic AdMob account bans during engineering development.
