# Zoomle Fly — Native SDK & Full-Stack Compatibility Matrix

> **Document Status**: Phase 1 Engineering Verification Specification (2026 Baseline)  
> **Code Initialization Status**: **No application code has been initialized yet** in `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, or `Zoomle-Fly-Mobile` (`PHASE_0_AUDIT.md`).  
> **Scope**: Verifies exact version alignment across all 35+ runtime, backend, web, mobile, native SDK, billing, push, media, and container items from Phase 1 Section 6, plus a concrete minimal native compatibility-spike plan prior to feature implementation.

---

## 1. Compatibility Verification Matrix (All 35 Items)

### 1.1 Core Runtime, Language & Container Baseline

| # | Component | Target Version / Spec | Compatibility & Interop Status | Local Mac Audit (`macOS arm64`) | Constraints & Pinning Rules |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | **Node.js** | **Node `26.10.0` (Node 26 Active LTS)** | Verified baseline for NestJS v12, Next.js v16, Prisma, and Expo CLI tooling | **Installed** (`v26.10.0`) | Pin `26.10.0` via `.nvmrc` and `engines.node` across all 3 repos |
| 2 | **TypeScript** | **`5.8+`** | Compatible with NestJS v12 decorators, React 19.3 JSX, Expo SDK 58, and Prisma | Installed via project deps | Enforce `"strict": true`, `"noUncheckedIndexedAccess": true` |
| 3 | **Package Manager** | **`pnpm` `10.x`** (`npm 11.x` present) | Workspace support for `Zoomle-Fly-Backend` and `Zoomle-Fly-Web` | `npm 11.19.1` present; **`pnpm` missing** | Enable via `corepack enable && corepack prepare pnpm@10 --activate` |
| 4 | **Docker** | **Docker Engine `29.x`+** (`29.9.1`) | Runs PG 16, Redis 7, MinIO, Mailpit, API, Worker, Media-Worker containers | **Installed** (`29.9.1`) | Multi-stage non-root Alpine/Debian images; hardened `media-worker` |

### 1.2 Backend Stack (`Zoomle-Fly-Backend`)

| # | Component | Target Version / Spec | Compatibility & Interop Status | Dependencies & Notes |
| :-: | :--- | :--- | :--- | :--- |
| 5 | **NestJS** | **v12 (`12.x`)** | Compatible with Node 26 LTS, TypeScript `5.8+`, `@nestjs/swagger` OpenAPI 3.1 | Modular Monolith (`apps/api`); preserve `rawBody: true` for payment webhooks |
| 6 | **PostgreSQL** | **`16+`** (`16.x` / `17.x`) | Full support for UUIDv7/v4, JSONB, partial indexes, `SELECT ... FOR UPDATE`, deferred triggers | Neon serverless or AWS RDS `ap-south-1` compatible; `sslmode=require` |
| 7 | **Prisma** | **`6.x` / `7.x`** | Compatible with Node 26 LTS and PG 16+; supports `$queryRaw` / `$executeRaw` | Hybrid model: Prisma schema/migrations + raw SQL migrations for ledger deferred triggers & check constraints |
| 8 | **Redis** | **`7.2+`** (or Valkey 8 / Upstash) | Compatible with `ioredis`, BullMQ `5.x`, and `@socket.io/redis-adapter` `8.x` | BullMQ instance MUST enforce `maxmemory-policy noeviction` |
| 9 | **BullMQ** | **`5.x`** | Requires Redis `>= 5.0` (verified on Redis `7.2+`); supports exponential backoff & DLQ listeners | Drives `apps/worker` and `apps/media-worker` queues |
| 10 | **Socket.IO** | **`4.8.x`** + `@socket.io/redis-adapter` `8.x` | Native WebSocket + Redis Pub/Sub horizontal fan-out across `apps/api` replicas | Enforce sticky sessions or `transports: ['websocket']` behind ALB/proxy |
| 11 | **FFmpeg** | **`7.x`** (static/Alpine build) | Runs inside isolated `apps/media-worker` container (`--cap-drop=ALL`, read-only rootfs) | **Missing locally** (`brew install ffmpeg` required for local dev); enforce `-protocol_whitelist file,pipe` |

### 1.3 Web Stack (`Zoomle-Fly-Web`)

| # | Component | Target Version / Spec | Compatibility & Interop Status | Dependencies & Notes |
| :-: | :--- | :--- | :--- | :--- |
| 12 | **Next.js** | **v16 (`16.x` App Router)** | Requires React `19.x`; compatible with Node 26 LTS and Vercel Edge/SSR | Deployed as 3 isolated apps (`customer-web`, `super-admin`, `advertiser-dashboard`) |
| 13 | **React / React DOM** | **`19.3.0`** | Aligned across both Next.js v16 (`Zoomle-Fly-Web`) and Expo SDK 58 (`Zoomle-Fly-Mobile`) | Strict `"use client"` boundary; zero secrets in client components |
| 14 | **Web Styling & Client** | Tailwind CSS + shadcn/ui + TanStack Query `5.x` + `hls.js` | Compatible with Next.js v16 / React 19.3 | Shared semantic Light + Dark CSS variables (`data-theme`) + OpenAPI generated client |

### 1.4 Mobile Framework & Native Build Toolchain (`Zoomle-Fly-Mobile`)

| # | Component | Target Version / Spec | Compatibility & Interop Status | Local Mac Audit (`macOS arm64`) | Critical Guardrails |
| :-: | :--- | :--- | :--- | :--- | :--- |
| 15 | **Expo SDK** | **`58.x`** (+ Expo Router `v5+`, `expo-dev-client`) | Managed Continuous Native Generation (CNG) + Custom Dev Builds | Ready via `npx` / EAS | **Expo Go is strictly unsupported** (native AdMob & IAP modules) |
| 16 | **React Native** | **`0.88.x`** (bundled with Expo SDK 58) | Aligned with React `19.3.0`, Hermes engine, and New Architecture | Bundled with SDK 58 | Pin exact SDK 58 resolution via `npx expo install --check` |
| 17 | **New Architecture** | **Enabled (Fabric + TurboModules + Hermes)** | Mandatory 2026 baseline; legacy Paper bridge disabled | Configured in `app.config.ts` | Every third-party native library MUST support Fabric/TurboModules (or Nitro Modules) |
| 18 | **AGP (Android Gradle Plugin)** | **`8.13.x` / `9.x`** (SDK 58 default) | Compatible with Gradle `8.14+`/`9.x`, JDK 17, Kotlin `2.2.0`, and `targetSdk 36` | Managed by Expo CNG | Never manually desync AGP from Expo SDK 58's `expo-build-properties` template |
| 19 | **Gradle** | **`8.14.x` / `9.x` Wrapper** | Paired with AGP and JDK 17; supports Kotlin `2.2.0` KSP/kapt plugins | Managed by `./android/gradlew` | Cache `~/.gradle` in CI; enable configuration cache if compatible with all plugins |
| 20 | **JDK** | **JDK 17** (Eclipse Temurin / Zulu 17) | Required by AGP `8.x`+ and React Native `0.88.x` Android builds | **MISSING locally** | Must install `brew install --cask temurin@17` + set `JAVA_HOME` before Phase 2 |
| 21 | **Kotlin** | **`2.2.0`** | Required by Expo SDK 58 native Android modules (`expo-modules-core`, `expo-iap`) | Managed via `expo-build-properties` | Verify KSP/compose compiler parity with `expo-iap` and `react-native-google-mobile-ads` |
| 22 | **Android Target SDK** | **`targetSdk 36` / `compileSdk 36` / `minSdk 24`** | Meets Google Play 2026 Android 16 target requirement (`minSdk 24` = Android 7.0+) | **Android SDK missing locally** | Configure via `expo-build-properties`; verify edge-to-edge insets on Android 15/16 |
| 23 | **Xcode** | **Xcode `17+` / `26`** | Required for Apple April 2026 App Store SDK submission mandate & Swift 6 toolchain | **MISSING locally** (only CLT installed) | Install full Xcode from Mac App Store + run `xcode-select` before local iOS builds |
| 24 | **iOS SDK & Deployment** | **iOS `19/26` SDK (`deploymentTarget: 15.1+`)** | StoreKit 2 requires `iOS 15.0+`; RN `0.88` New Arch baseline supports `15.1+` | Installed with full Xcode | Declare `PrivacyInfo.xcprivacy` manifests & `NSUserTrackingUsageDescription` |
| 25 | **CocoaPods** | **`1.16+`** | Required to link `react-native-google-mobile-ads`, `expo-iap`, `expo-video`, and Firebase pods | **MISSING locally** | Install via `brew install cocoapods`; run `pod install` via `npx expo prebuild` |
| 26 | **Watchman** | **Latest Homebrew** | Required by Metro bundler on macOS to prevent file-descriptor exhaustion | **MISSING locally** | Install via `brew install watchman` |

### 1.5 Native Monetization, Consent, Media & Push SDKs

| # | Component | Target Package / API | New Arch & Platform Compatibility | Configuration & Store Guardrails |
| :-: | :--- | :--- | :--- | :--- |
| 27 | **`react-native-google-mobile-ads`** | Latest SDK 58 / RN `0.88` compatible release | Supports Fabric + TurboModules; includes Expo config plugin | Inject `ADMOB_ANDROID_APP_ID` / `ADMOB_IOS_APP_ID` via `app.config.ts`; `__DEV__` uses Google `TestIds` only |
| 28 | **Native Ad Rendering** | `NativeAdView`, `MediaView`, `CallToActionView` | Must test Fabric layout measurement inside FlashList/FlatList feed recycling | Apply `0px` media corners, `>= 12dp` buffer around CTA, high-contrast `Ad`/`Sponsored` badge; test positions 5 & 10 |
| 29 | **Google UMP (+ iOS ATT)** | `AdsConsent` (bundled in `react-native-google-mobile-ads`) + `expo-tracking-transparency` | Native Android UMP SDK & iOS UMP SDK; zero Expo Go support | Set `delay_app_measurement_init: true`; execute iOS ATT -> UMP -> `mobileAds().initialize()` sequence; expose Privacy Options button |
| 30 | **Google Play Billing** | **`expo-iap`** wrapping **Play Billing Library `v9.1+`** | Nitro/TurboModule New Arch support; Kotlin `2.2.0` compatible | Meets 2026 Play Billing mandatory version floor; server verifies via `purchases.subscriptionsv2.get` + `acknowledge` within 72h + Cloud Pub/Sub RTDN |
| 31 | **Apple StoreKit 2** | **`expo-iap`** (StoreKit 2 mode, iOS `15.1+`) | Native Swift StoreKit 2 JWS `JWSTransaction` | Never use deprecated StoreKit 1 `/verifyReceipt`; verify `x5c` chain to `AppleRootCA-G3.cer` + App Store Server API v1 + ASSN v2 |
| 32 | **Firebase FCM** | `expo-notifications` + FCM HTTP v1 (`google-services.json`) | Compatible with Android `targetSdk 36` (`POST_NOTIFICATIONS` runtime permission on Android 13+) | Register device token via `POST /api/v1/notifications/devices`; delete on logout; honor Messaging Lock redaction |
| 33 | **APNs** | HTTP/2 Token Auth (`.p8` Key) via `expo-notifications` / backend push adapter | Compatible with iOS `15.1+`–`26` | Configure Push Notifications capability in Apple Developer Portal; test background/locked notification redaction |
| 34 | **Native Video / HLS** | **`expo-video`** (AVPlayer on iOS, Media3/ExoPlayer on Android) | Official Expo SDK 58 replacement for deprecated `expo-av` with New Arch support | Adaptive `.m3u8` streaming; keep max 1 active player + 2 preloaded URLs in Reels pager; dispose offscreen players (`< 320 MB` RSS) |
| 35 | **Supporting Native Modules** | `expo-secure-store`, `expo-local-authentication`, `react-native-reanimated` `4.x`, `nativewind` `4.x` | All require SDK 58 / RN `0.88` New Arch verification during spike | Zero tokens in `AsyncStorage`; Reanimated Babel plugin + worklets verified on Hermes |

---

## 2. Known Compatibility Risk Hotspots (Pre-Spike Watchlist)

1. **NativeWind `4.x` + Reanimated `4.x` + RN `0.88` New Arch**: Verify CSSInterop / Metro transformer compatibility with React `19.3.0` and Reanimated `4.x` worklets on Hermes before building screens.
2. **AdMob `NativeAdView` inside Recycled Feed Lists (`FlashList` / `FlatList`)**: Under Fabric (New Architecture), recycled native ad views can occasionally clip `MediaView` height or double-register impressions if keys/reuse are mishandled; validate explicit `key={adSlotId}` and height measurement during spike.
3. **`expo-iap` + Kotlin `2.2.0` + Play Billing `v9.1+`**: Confirm `expo-iap`'s Android `build.gradle` compiles cleanly against AGP + Kotlin `2.2.0` and pulls `com.android.billingclient:billing-ktx:9.1+` (or configured version) without duplicate dependency clashes with `react-native-google-mobile-ads`.
4. **Apple Xcode `17+/26` & `PrivacyInfo.xcprivacy` Aggregation**: Verify CocoaPods links `Google-Mobile-Ads-SDK`, `UserMessagingPlatform`, and `expo-iap` cleanly under Xcode without Swift module interface or privacy manifest validation warnings.

---

## 3. Minimal Native Compatibility-Spike Plan (Pre-Feature Gate)

> **Important**: **Zero application code exists right now.** This spike is a time-boxed **2-day verification gate** executed at **Phase 2 Entry** inside an isolated throwaway spike directory or `spike/native-toolchain` branch (never merged as production app logic until verified clean).

### Step 1: Remediate Local macOS Toolchain Gaps (`PHASE_0_AUDIT.md`)
1. Enable `pnpm`: `corepack enable && corepack prepare pnpm@10 --activate`.
2. Install missing macOS binaries: `brew install --cask temurin@17` + `brew install watchman ffmpeg gitleaks cocoapods gh`.
3. Install full **Xcode** from Mac App Store, select `/Applications/Xcode.app/Contents/Developer`, accept license, and download iOS Simulator runtime.
4. Install **Android Studio** with SDK Platform `36`, Build-Tools `36.0.0`, NDK (Side by Side), and an `arm64-v8a` emulator image.

### Step 2: Scaffold Disposable Minimal Expo SDK 58 Spike App
Create a minimal temporary Expo SDK 58 project (`expo-dev-client`, New Architecture enabled) containing **only** a 1-screen harness installing:
- `expo-router`, `expo-video`, `expo-secure-store`, `expo-notifications`, `expo-tracking-transparency`, `expo-build-properties`
- `react-native-google-mobile-ads` (configured with Google official test App IDs + UMP test geography)
- `expo-iap` (configured with StoreKit local `.storekit` file + Android Play Billing test SKU)
- `react-native-reanimated`, `nativewind`

### Step 3: Execute 6 Mandatory Verification Checks

| Spike Test | Command / Action | Pass Criteria |
| :--- | :--- | :--- |
| **1. Clean Native Prebuild** | `npx expo prebuild --clean` | Generates `android/` and `ios/` with `newArchEnabled=true`, Kotlin `2.2.0`, `targetSdk=36`, `deploymentTarget=15.1` without plugin errors |
| **2. Android Local Custom Dev Build** | `npx expo run:android` on `arm64-v8a` API 36 emulator | Gradle + AGP + Play Billing `v9.1+` + AdMob SDK compile and launch `expo-dev-client` with zero fatal exceptions |
| **3. iOS Local Custom Dev Build** | `npx expo run:ios` on iOS Simulator | `pod install` succeeds; Xcode compiles Swift/Obj-C++ Fabric modules cleanly and boots simulator |
| **4. AdMob UMP + Native + Rewarded** | Tap "Run UMP + Load Native/Rewarded Test Ad" | ATT prompt -> UMP form -> `mobileAds().initialize()` -> Native Ad (`MediaView` + `0px` radius) renders & Rewarded test ad fires callback |
| **5. IAP Bridge & StoreKit 2 / Play** | Call `initConnection()` + `getSubscriptions()` | On iOS `.storekit` config returns mock SKU & JWS representation; on Android `BillingClient` connects cleanly (`RESULT_OK` / test response) |
| **6. HLS Video + Secure Store + Push** | Stream sample `.m3u8` in `expo-video`, read/write `expo-secure-store`, request notification permission | Smooth adaptive HLS playback, encrypted Keychain/Keystore round-trip, and FCM/APNs permission prompt works |

### Step 4: Exit Gate & Clean Handover
- Record exact resolved lockfile versions (`package.json` + `pnpm-lock.yaml` + `Podfile.lock` + `gradle/libs.versions.toml`) back into `Zoomle-Fly-Mobile` Phase 2 bootstrap commit.
- Delete temporary spike artifacts so `Zoomle-Fly-Mobile` starts cleanly with verified pinned dependencies.
