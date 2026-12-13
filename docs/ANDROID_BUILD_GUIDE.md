# Zoomle Fly — Android Build Guide (`Zoomle-Fly-Mobile`)

**Document Status**: Phase 1 Engineering Specification  
**Target Stack**: Expo SDK 58, React Native `0.88.x` (New Architecture), Kotlin `2.2.0`, JDK 17, Play Billing v9.1+ (`expo-iap`), `react-native-google-mobile-ads`.

---

## 1. Prerequisites & Toolchain Verification

Verify all local/CI requirements (see `ENVIRONMENT_SETUP.md`):
- **Node.js**: `v26.10.0` (Active LTS)
- **JDK**: **JDK 17** (`java -version` shows `17.x`) — *must be installed locally; currently missing in Phase 0 audit*
- **Android SDK**: Platform `36` (`compileSdkVersion 36`, `targetSdkVersion 36`), `minSdkVersion 24`, Build-Tools `36.0.0`, NDK matching RN `0.88.x`
- **Kotlin**: `2.2.0` configured via `expo-build-properties`
- **EAS CLI**: Installed and authenticated (`eas whoami`)

---

## 2. Critical App Configuration (`app.config.ts` & `eas.json`)

- **Application ID**: `com.zoomlefly.app` *(pending Phase 1 approval)*
- **New Architecture**: `"newArchEnabled": true`
- **Plugins Configured**:
  - `expo-router`
  - `expo-secure-store`
  - `expo-local-authentication`
  - `expo-notifications` (with `google-services.json` per environment)
  - `expo-iap` (Play Billing v9.1+)
  - `react-native-google-mobile-ads` (`androidAppId` set per env; Test App ID `ca-app-pub-3940256099942544~3347511713` in dev/preview, Production App ID in `production` profile)
  - `expo-build-properties` (`android: { compileSdkVersion: 36, targetSdkVersion: 36, minSdkVersion: 24, kotlinVersion: "2.2.0", enableProguardInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true }`)

### Required Permissions (`AndroidManifest.xml` via `app.config.ts`)
- `INTERNET`, `ACCESS_NETWORK_STATE`
- `com.google.android.gms.permission.AD_ID` (required for AdMob on Android 13+)
- `com.android.vending.BILLING` (required for Play Billing)
- `POST_NOTIFICATIONS` (Android 13+ runtime push permission)
- `USE_BIOMETRIC` / `USE_FINGERPRINT` (Messaging Lock)
- `CAMERA`, `READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO` (Posts, Stories, Reels, Chat media — use Android Photo Picker where possible to minimize broad storage permissions)

---

## 3. Build Profiles (`eas.json`)

| Profile | Artifact | AdMob IDs | API Target | Purpose |
| :--- | :---: | :---: | :---: | :--- |
| **`development`** | `.apk` (`developmentClient: true`) | Google Test IDs | Local / Staging | Daily engineering dev (replaces Expo Go) |
| **`preview`** | `.apk` (internal distribution) | Google Test IDs | Staging | QA team, client UAT, 40-item AdMob matrix |
| **`production`** | `.aab` (App Bundle) | **Live Prod IDs** | Production | Google Play Console submission |

---

## 4. Building Locally vs. EAS Cloud

### 4.1 Local Custom Dev Build (Fast Iteration)
```bash
cd /Users/ayush/Documents/Zoomlefly/Zoomle-Fly-Mobile
npx expo prebuild --platform android --clean
npx expo run:android
```

### 4.2 EAS Cloud Preview APK (QA & Client UAT)
```bash
eas build --platform android --profile preview
```

### 4.3 Production Release AAB (Google Play Store)
```bash
# Run preflight checks first
pnpm typecheck && pnpm lint && pnpm test

# Build signed Android App Bundle
eas build --platform android --profile production
```

---

## 5. Keystore & Play App Signing Security

1. **Upload Keystore**: Generated and managed safely in **EAS Credentials** (backed up offline in encrypted client vault; **never** committed to Git).
2. **Google Play App Signing**: Enabled on client's Google Play Console so Google holds the final app signing key while Patkar Infotech / EAS signs with the upload key.
3. **SHA-1 / SHA-256 Fingerprints**: Register both **Upload Key** and **Play App Signing** SHA-1/SHA-256 fingerprints in Firebase Console (for FCM / Dynamic/App Links `assetlinks.json`).

---

## 6. ProGuard / R8 & Release Verification Checklist

Before uploading any `.aab` to Play Console:
- Verify ProGuard/R8 keep rules exist for `react-native-google-mobile-ads`, `expo-iap` (Play Billing v9.1+), `expo-secure-store`, and `reanimated`.
- Test the compiled release `.apk` (via `bundletool build-apks` from the `.aab`) on a physical Android device to confirm no release-only minification crashes occur during AdMob initialization, IAP purchase sheet, or HLS Reels playback.
