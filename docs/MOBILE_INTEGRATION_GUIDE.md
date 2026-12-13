# Zoomle Fly — Mobile Integration Guide (`Zoomle-Fly-Mobile`)

**Document Status**: Phase 1 Engineering Specification  
**Target Stack**: Expo SDK 58 (`React Native 0.88.x`, `React 19.3.0`, New Architecture), Expo Router, NativeWind, TanStack Query, Zustand, `expo-secure-store`, `react-native-google-mobile-ads`, `expo-iap`.

---

## 1. Repository & Project Configuration

- **Bundle / Package ID**: `com.zoomlefly.app` *(proposed; pending Phase 1 approval)*
- **Custom Dev Client Mandatory**: Because `react-native-google-mobile-ads` and `expo-iap` require native Kotlin/Swift code, **Expo Go is unsupported**. Use `eas build --profile development` or local `npx expo run:android` / `npx expo run:ios`.
- **Folder Structure**:
  - `app/`: Expo Router screens (`(auth)`, `(tabs)`, `chat/[id]`, `reels`, `video/[id]`, `challenges`, `dalle`, `subscription`, `settings`)
  - `src/features/`: Domain modules matching Backend modules
  - `src/services/api/`: Typed Axios/Fetch client + `Idempotency-Key` generator + JWT refresh interceptor
  - `src/security/`: `expo-secure-store` wrapper, Messaging Lock biometric/PIN gate
  - `src/config/theme.ts`: Light & Dark Stitch semantic tokens
  - `src/localization/`: `en.json`, `hi.json`, `ne.json`

---

## 2. Dual-Theme Stitch Integration (Light & Dark)

Every screen MUST consume semantic theme tokens (`bg-canvas`, `bg-surface`, `bg-elevated`, `text-primary`, `text-secondary`, `border-hairline`, `bg-brand`) switching dynamically between:
- **Light (`Zoomle Fly Light`)**: Canvas `#F6F8FB`, Surface `#FFFFFF`, Primary `#1756D1`, Selected `#EAF1FF`, Text `#111827`/`#526175`, Hairline `#E3E8EF`.
- **Dark (`Zoomle Fly Dark`)**: Canvas `#0F1419`, Surface `#161D26`, Elevated `#1E2733`, Primary `#3B82F6`, Selected `#172554`, Text `#F7F9FC`/`#94A3B8`, Hairline `#273244`.
- **Typography & Layout**: `Inter` + `Noto Sans Devanagari`, 4px grid, `>= 48px` touch targets, `0px` media radius, zero gradients/glassmorphism/heavy drop shadows.

---

## 3. Authentication, Token Storage & Messaging Lock

1. **Tokens**: Store `accessToken` in memory/Zustand and `refreshToken` + `deviceId` strictly in `expo-secure-store` (never `AsyncStorage`).
2. **Auto-Refresh Queue**: Intercept `401 TOKEN_EXPIRED`, acquire single in-flight refresh lock, call `POST /api/v1/auth/refresh`, retry queued requests, or sign out cleanly if refresh fails.
3. **Messaging Lock**:
   - Server stores lock enabled flag + Argon2/bcrypt PIN hash (`POST /api/v1/chat/lock`).
   - Mobile supports optional local device biometric unlock (`expo-local-authentication`) backed by `expo-secure-store` challenge token; app backgrounding immediately re-locks the chat inbox.

---

## 4. Media Uploads & HLS Playback

1. **Direct-to-R2 Uploads**:
   - Mobile requests `POST /api/v1/media/presign` (`purpose`, `mimeType`, `bytes`, `sha256`).
   - Uploads file directly to R2 via `FileSystem.uploadAsync` (`PUT`) with progress bar.
   - Calls `POST /api/v1/media/complete` so `media-worker` generates thumbnails/HLS.
2. **Reels & Long Video**:
   - Use `expo-video` (SDK 58 standard) for HLS `.m3u8` playback.
   - Reels vertical pager keeps at most 1 active player + preloads next 2 URLs; disposes offscreen players immediately to stay `< 320 MB` RSS.

---

## 5. Google AdMob & UMP/ATT Integration

1. **Consent Sequence on App Launch**:
   - Fetch UMP consent info (`AdsConsent.requestInfoUpdate()`).
   - If required, present UMP form (`AdsConsent.showForm()`).
   - On iOS, request `ATTrackingManager` permission *after* UMP if status is undetermined.
   - Initialize `mobileAds().initialize()`.
2. **Runtime Config Sync**:
   - Call `GET /api/v1/ads/config` on launch and foreground resume to receive: placement toggles, Reels interstitial active threshold (`210s` default), Rewarded tiers (`2/3/5 ads → 10/20/30 min`), and user's `isPremium` / `adFreeUntil`.
3. **Placements**:
   - **Feed Native Ads**: Inject at positions 5 (`index 4`) and 10 (`index 9`) unless `isPremium === true`.
   - **Reels Interstitial**: Foreground-only active timer counting seconds while Reels tab is focused and app state is `active`. Skip if `isPremium || Date.now() < adFreeUntil`.
   - **Adaptive Top Banner**: Render `BannerAd` (`BannerAdSize.ANCHORED_ADAPTIVE_BANNER`) inside safe area on configured screens unless `isPremium`.
   - **Rewarded Ad-Free Reels**: Pass `serverSideVerificationOptions: { userId, customData: JSON.stringify({ tierId, sessionId }) }`. On `EARNED_REWARD`, poll/subscribe `GET /api/v1/ads/admob/reward-status` (never grant ad-free locally without server SSV confirmation).

---

## 6. Mobile IAP (`expo-iap`: Play Billing v9.1+ & StoreKit 2) & Gateways

1. **Mobile Store Subscriptions (`SUB01`)**:
   - Fetch SKU metadata from `GET /api/v1/subscriptions/plans`.
   - Connect via `expo-iap`, purchase SKU (`zoomle_premium_monthly` / `zoomle_premium_yearly`).
   - Send purchase token (Android) or JWS transaction (iOS) to `POST /api/v1/subscriptions/iap/verify` with `Idempotency-Key`.
   - Call `finishTransaction` **only after** backend returns `200` verified entitlement.
2. **Regional Web/SDK Gateways (Courses/Events/Ads where permitted)**:
   - Razorpay (`INR`) and Khalti/eSewa (`NPR`) initiated via backend order endpoints; never mix digital-goods store rules with Play/App Store digital subscription policies (digital app subscriptions on mobile MUST use `expo-iap`).

---

## 7. Real-Time Socket.IO & Push Notifications

- Connect `socket.io-client` to `EXPO_PUBLIC_WS_URL` with `{ auth: { token }, transports: ['websocket'] }`.
- Rejoin active 1-to-1 chat room on reconnect and fetch missed messages via `GET /api/v1/chat/conversations/:id/messages?after=...`.
- Register FCM/APNs push token via `POST /api/v1/notifications/devices` on login and token rotation; clear on logout.
