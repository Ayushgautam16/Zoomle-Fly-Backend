# Zoomle Fly — iOS Build Guide (`Zoomle-Fly-Mobile`)

**Document Status**: Phase 1 Engineering Specification  
**Target Stack**: Expo SDK 58, React Native `0.88.x` (New Architecture), React `19.3.0`, iOS `deploymentTarget 15.1+`, StoreKit 2 (`expo-iap`), `react-native-google-mobile-ads` (UMP + ATT).

---

## 1. Prerequisites & Toolchain Verification

Per Phase 0 local Mac audit, the following must be completed before running local iOS builds:
1. **Full Xcode** installed from the Mac App Store (2026 App Store Connect requires current Xcode/iOS SDK — command-line tools alone fail `xcodebuild`).
2. `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`
3. **CocoaPods**: `brew install cocoapods` (`1.16+`)
4. **Watchman**: `brew install watchman`
5. **Apple Developer Account**: Client-owned Apple Developer Program membership ($99 Year-1 Developer-borne, included in ₹3,80,000 scope) with Developer/Admin role granted to build team.

---

## 2. iOS App Configuration (`app.config.ts` & `Info.plist`)

- **Bundle Identifier**: `com.zoomlefly.app` *(pending Phase 1 approval)*
- **Deployment Target**: `15.1` (required for StoreKit 2 & RN 0.88 New Architecture)
- **Associated Domains**: `applinks:zoomlefly.com` (verified via `https://zoomlefly.com/.well-known/apple-app-site-association`)
- **Required `Info.plist` Keys**:
  - `GADApplicationIdentifier`: Test App ID (`ca-app-pub-3940256099942544~1458002511`) in dev/preview; Production App ID in `production` profile.
  - `SKAdNetworkItems`: Auto-injected by `react-native-google-mobile-ads` config plugin (Google + verified mediation partners).
  - `NSUserTrackingUsageDescription`: Clear user-facing explanation for App Tracking Transparency (ATT) prompt ("Zoomle Fly uses this permission to deliver more relevant ads and keep core features free.").
  - `NSCameraUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSMicrophoneUsageDescription` (video recording for Stories/Reels only — audio/video calling is excluded).
  - `NSFaceIDUsageDescription`: Used for Messaging Lock biometric unlock.
- **Entitlements**:
  - `aps-environment`: `development` / `production` (Push Notifications)
  - `com.apple.developer.in-app-payments` / In-App Purchase capability enabled in Apple Developer Portal

---

## 3. Build Profiles (`eas.json`)

| Profile | Distribution | AdMob IDs | API Target | Purpose |
| :--- | :--- | :---: | :---: | :--- |
| **`development`** | `internal` (Ad-Hoc / Simulator) | Google Test IDs | Local / Staging | Custom Dev Client (`expo-dev-client`) |
| **`preview`** | `internal` (Ad-Hoc / TestFlight internal) | Google Test IDs | Staging | QA device verification & 40-item AdMob matrix |
| **`production`** | `store` (App Store Connect `.ipa`) | **Live Prod IDs** | Production | TestFlight external & App Store submission |

---

## 4. Building Locally vs. EAS Cloud

### 4.1 Local iOS Simulator / Device Build
```bash
cd /Users/ayush/Documents/Zoomlefly/Zoomle-Fly-Mobile
npx expo prebuild --platform ios --clean
cd ios && pod install && cd ..
npx expo run:ios
```

### 4.2 EAS Cloud Production IPA
```bash
# Run static & unit checks
pnpm typecheck && pnpm lint && pnpm test

# Build signed release IPA using Apple Distribution Certificate & Provisioning Profile
eas build --platform ios --profile production
```

---

## 5. Signing, Certificates & APNs Keys

1. **Distribution Certificate & Provisioning Profile**: Managed via EAS Credentials linked to the client's Apple Developer Team ID.
2. **APNs Authentication Key (`.p8`)**: Create a single team-wide `.p8` key in Apple Developer Portal (`Certificates, Identifiers & Profiles → Keys → Apple Push Notifications service`). Upload to Firebase/Backend vault (never expires, works across dev & prod).
3. **StoreKit 2 Testing**:
   - Use local `.storekit` configuration file in Xcode for rapid UI testing.
   - Verify end-to-end server JWS validation and App Store Server Notifications v2 using a **Sandbox Apple Tester ID** on a physical iPhone before release.

---

## 6. iOS Release Verification Guardrails

- Confirm **UMP consent → ATT prompt → AdMob initialize** order executes cleanly on iOS 15.1+ through current iOS on a physical device.
- Confirm Privacy Manifest (`PrivacyInfo.xcprivacy`) accurately declares Required Reason APIs (`UserDefaults`, `FileTimestamp`, `SystemBootTime`, `DiskSpace`) and tracking domains (`AdMob` if ATT granted).
- Confirm zero `UIWebView` references and zero private API symbols.
