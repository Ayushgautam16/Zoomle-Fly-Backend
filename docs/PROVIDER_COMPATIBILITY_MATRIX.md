# Zoomle Fly — Provider & Stack Compatibility Matrix

**Document Status**: Phase 1 Engineering Specification (Verified 2026 Baseline)  
**Purpose**: Lock exact major/minor framework, runtime, native SDK, and build-tool versions across `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, and `Zoomle-Fly-Mobile` to prevent dependency drift and native build failures.

---

## 1. Core Runtime & Monorepo Tooling

| Component | Target Version | Support Status (2026) | Notes & Constraints |
| :--- | :--- | :--- | :--- |
| **Node.js** | `26.10.0` (Node 26 Active LTS) | Active LTS | Installed locally (`v26.10.0`); pin via `.nvmrc` (`26.10.0`) & `engines` |
| **Package Manager** | `pnpm` `10.x` (or `npm 11.x`) | Active | `pnpm` workspaces recommended for `Zoomle-Fly-Backend` & `Zoomle-Fly-Web`; lockfile committed |
| **TypeScript** | `5.8+` | Current | `"strict": true`, `"noUncheckedIndexedAccess": true` across all repos |
| **Docker Engine** | `29.x`+ | Current | Local Mac has `docker 29.9.1`; multi-stage Alpine/Debian images |
| **Git** | `2.54+` | Current | Local Mac has `git 2.54.0` |

---

## 2. Backend Compatibility (`Zoomle-Fly-Backend`)

| Package / Service | Target Version | Compatibility Notes |
| :--- | :--- | :--- |
| **NestJS** | `12.x` (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`) | Full compatibility with Node 26 LTS & TypeScript 5.8+; Modular Monolith layout |
| **Prisma ORM** | `6.x` / `7.x` (`prisma`, `@prisma/client`) | Use Prisma Client + `$queryRaw` / `$executeRaw` for atomic SQL (`SELECT FOR UPDATE`) |
| **PostgreSQL** | `16.x` (or `17.x`) | Native JSONB, partial indexes, advisory/row locks, Neon serverless or RDS compatible |
| **Redis** | `7.2+` (or Valkey 8 / Upstash Redis) | Required by BullMQ `5.x` and `@socket.io/redis-adapter` |
| **BullMQ** | `5.x` | Requires Redis `>= 5.0` (recommended `7.x`) with `maxmemory-policy noeviction` |
| **Socket.IO** | `4.8.x` + `@socket.io/redis-adapter` `8.x` | Sticky sessions or WebSocket-only transport behind reverse proxy / ALB |
| **Pino** | `9.x` (`nestjs-pino`) | Structured JSON logging with `correlationId` & PII redaction |
| **OpenAPI** | `3.1` (`@nestjs/swagger`) | Generates `OPENAPI_SPEC.yaml` consumed by `packages/api-client` |
| **FFmpeg** | `7.x` (static/Alpine build inside `media-worker`) | Isolated from API process; H.264/AAC HLS + thumbnail generation |

---

## 3. Web Frontend Compatibility (`Zoomle-Fly-Web`)

| Package / Layer | Target Version | Compatibility Notes |
| :--- | :--- | :--- |
| **Next.js** | `16.x` (App Router) | Requires React 19; separate builds/deployments for `customer-web`, `super-admin`, `advertiser-dashboard` |
| **React / React DOM** | `19.x` (`19.3.0` aligned) | Server Components + Client Components; strict `"use client"` boundary rules |
| **Tailwind CSS** | `4.x` (or `3.4.x` if shadcn template pinned) | Semantic CSS variables for Light & Dark Stitch themes (`data-theme="light"|"dark"`) |
| **shadcn/ui + Lucide** | Latest CLI + `lucide-react` | Customized to Stitch 4px grid, 0px media radius, zero gradients/glassmorphism |
| **TanStack Query** | `5.x` | Typed hooks generated/wrapped in `packages/api-client` |
| **React Hook Form + Zod** | `7.x` + `3.x` / `4.x` | Shared Zod schemas imported from `packages/contracts` where applicable |
| **Playwright** | `1.5x` | Cross-browser Web E2E for all 3 Next.js apps |

---

## 4. Mobile Compatibility (`Zoomle-Fly-Mobile`)

| Component | Target Version | Compatibility Notes & Store Requirements |
| :--- | :--- | :--- |
| **Expo SDK** | `58.x` | Managed workflow with Continuous Native Generation (CNG) + **Custom Dev Client** |
| **React Native** | `0.88.x` | **New Architecture enabled** (Fabric + TurboModules mandatory in 2026) |
| **React** | `19.3.0` | Bundled with Expo SDK 58 / RN 0.88.x |
| **Expo Router** | `v5+` (bundled with SDK 58) | Typed file-based routes (`app/`) + universal/deep linking |
| **NativeWind** | `4.x` | Shared Light & Dark semantic tokens matching Stitch Web tokens |
| **Reanimated** | `4.x` (SDK 58 compatible) | Required for 60fps Reels swipe & gesture animations under New Architecture |
| **AdMob SDK** | `react-native-google-mobile-ads` (latest SDK 58 / New Arch compatible) | Requires **EAS / native build** (never works in Expo Go); includes UMP & iOS SKAdNetwork config plugin |
| **In-App Purchases** | `expo-iap` (latest) | Wraps **Google Play Billing v9.1+** (Android) and **StoreKit 2** (iOS) with Nitro/TurboModule support |
| **Secure Storage** | `expo-secure-store` | Keychain (iOS) / EncryptedSharedPreferences-Keystore (Android) for tokens & Messaging Lock PIN |
| **Push Notifications** | `expo-notifications` + FCM HTTP v1 / APNs | Custom config plugin + `google-services.json` / APNs `.p8` |

---

## 5. Native Toolchain & Store SDK Minimums (2026)

| Platform | Requirement | Target / Minimum | Local Audit Status |
| :--- | :--- | :--- | :--- |
| **Android Build** | **JDK** | **JDK 17** (Temurin / Zulu 17) | **Missing** locally — must install before local Gradle builds |
| **Android Language** | **Kotlin** | **`2.2.0`** (Expo SDK 58 / Gradle 8.x/9.x alignment) | Managed by Gradle/Expo |
| **Android API Levels** | `minSdk` / `compileSdk` / `targetSdk` | `minSdk 24` (Android 7.0) / `targetSdk 36` (Android 16 — 2026 Play policy) | Set via `expo-build-properties` |
| **Android Billing** | Play Billing Library | **v9.1+** (via `expo-iap`) | Mandatory for Google Play 2026 compliance |
| **iOS Build IDE** | **Xcode** | **Xcode 17+ / 26** (matching iOS 19/26 SDK requirement as of April 2026 App Store mandate) | **Missing** locally (only CLT installed) — full Xcode required |
| **iOS Dependencies** | **CocoaPods** | `1.16+` | **Missing** locally — required for `ios/` pod install |
| **iOS Deployment** | `deploymentTarget` | **iOS 15.1+** (StoreKit 2 & New Arch baseline) | Set via `expo-build-properties` |
| **File Watcher** | **Watchman** | Latest Homebrew | **Missing** locally — needed for Metro stability on macOS |
| **Media / Security** | **FFmpeg & Gitleaks** | `ffmpeg 7+`, `gitleaks 8+` | **Missing** locally — needed for `media-worker` & pre-commit scans |

---

## 6. Third-Party Provider API Versions

| Provider | API / Protocol Version | Compatibility Guardrail |
| :--- | :--- | :--- |
| **Google AdMob SSV** | ECDSA P-256 SHA-256 (`verifier-keys.json`) | Fetch & cache keys by `key_id`; never hardcode static public keys |
| **Google AdMob Reporting API** | `v1` (`admob.googleapis.com/v1`) | OAuth 2.0 scope `admob.readonly`; daily/hourly pull in worker |
| **Google Play Developer API** | `androidpublisher v3` (`purchases.subscriptionsv2`) | Supports base plans, offers, and grace periods |
| **Apple App Store Server API** | `v1` + Server Notifications `v2` | Signed JWS verification; deprecates legacy `verifyReceipt` |
| **Razorpay** | REST `v1` + Checkout Standard | HMAC-SHA256 webhook verification |
| **Khalti** | ePayment `v2` (`/epayment/initiate/`, `/epayment/lookup/`) | Amounts passed in paisa (`NPR * 100`) |
| **eSewa** | ePay `v2` (HMAC-SHA256 + status API) | Re-verify every callback server-side |

---

## 7. Explicit Compatibility Rules

1. **No Expo Go for Monetization**: `react-native-google-mobile-ads` and `expo-iap` contain custom native C++/Kotlin/Swift modules. Development MUST use `npx expo run:android`, `npx expo run:ios`, or `eas build --profile development`.
2. **Version Pinning**: Use exact minor/patch ranges in `package.json` with committed lockfiles (`pnpm-lock.yaml` / `package-lock.json`). Renovate/Dependabot PRs require full build + smoke test before merge.
3. **Hermes & New Architecture Only**: Disable legacy Paper bridge; verify all RN community libraries support RN 0.88 New Architecture before adoption.
