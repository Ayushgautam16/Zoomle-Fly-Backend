# Zoomle Fly — Architecture Decision Records (ADRs)

---

## ADR-001: Modular Monolith (NestJS) vs. Microservices
- **Status**: Accepted
- **Context**: Zoomle Fly spans ~187 requirement points across 15+ domains (Social, Chat, LMS, Events, Challenges, AI, Payments, Subscriptions, Ads) with an 80–110 day delivery schedule and a unified PostgreSQL data model.
- **Decision**: Build `Zoomle-Fly-Backend` as a **NestJS Modular Monolith** (`apps/api`) paired with two separated async compute executables (`apps/worker` and `apps/media-worker`).
- **Consequences**:
  - *Positive*: Single ACID transaction boundary for cross-domain flows (e.g., Event seat lock + payment; Lesson completion + achievement unlock; Block + follow cleanup); zero network-hop serialization overhead between modules; rapid refactoring and simpler deployment.
  - *Negative*: Requires strict discipline against cross-module direct table imports (modules communicate via exported service interfaces or outbox events).
  - *Mitigation*: Enforce ESLint/module import boundaries and keep `apps/media-worker` physically separated so FFmpeg CPU spikes never starve API event loops.

---

## ADR-002: React Native + Expo SDK 58 Custom Dev Builds (`expo-dev-client`) vs. Expo Go / Bare RN
- **Status**: Accepted
- **Context**: The mobile app requires `react-native-google-mobile-ads` (Native, Interstitial, Banner, Rewarded + Google UMP + iOS ATT), `expo-iap` (Google Play Billing v9.1+ & Apple StoreKit 2), FCM/APNs push notifications, and `expo-secure-store`.
- **Decision**: Use **Expo SDK 58 with Custom Development Builds (`expo-dev-client` + EAS Build)** and New Architecture enabled — **explicitly prohibiting Expo Go**.
- **Consequences**:
  - *Positive*: Full native SDK compatibility (AdMob, Play Billing, StoreKit 2) alongside Expo Router, OTA JS updates (within native compatibility), and reproducible cloud/local builds via `eas.json` and `app.config.ts`.
  - *Negative*: Developers must install/run a custom dev client binary on simulator/device when native dependencies change.

---

## ADR-003: Direct-to-Object-Storage (S3 / Cloudflare R2) Pre-Signed Uploads
- **Status**: Accepted
- **Context**: Users upload high-resolution images, 24h Stories, Reels, and Long Videos (up to 1 GB). Routing uploads through NestJS HTTP workers would exhaust RAM, block Node streams, and double bandwidth egress costs.
- **Decision**: Implement a two-phase **Pre-Signed Direct Upload** flow (`/api/v1/media/presign` → direct `PUT` to S3/R2 → `/api/v1/media/complete` → `media-worker` FFmpeg verification & HLS transcode), preferring **Cloudflare R2** (`$0.015/GB-mo`, `$0` egress) behind an S3-compatible interface.
- **Consequences**:
  - *Positive*: Zero API server bandwidth bottleneck; near-zero video egress cost on R2; safe isolation of untrusted uploaded media via `ffprobe` + magic-byte checks inside `media-worker`.
  - *Negative*: Orphaned S3 objects if clients abandon upload after `PUT` without calling `/complete`.
  - *Mitigation*: Bucket lifecycle policy auto-expires unreferenced `temp/uploads/*` objects after 24 hours + scheduled cleanup job.

---

## ADR-004: Separate Web Application Boundaries (`customer-web`, `super-admin`, `advertiser-dashboard`)
- **Status**: Accepted
- **Context**: Zoomle Fly has three web audiences with drastically different privilege levels: public consumers, internal Super Admins, and external Advertisers.
- **Decision**: House the three Next.js v16 apps inside the `Zoomle-Fly-Web` monorepo (sharing `packages/ui`, `packages/api-client`, `packages/types`) while **deploying each as a separate Next.js application** on its own origin/subdomain (`zoomlefly.com`, `admin.zoomlefly.com`, `ads.zoomlefly.com`) with distinct cookies, JWT `aud` claims, and NestJS guards.
- **Consequences**:
  - *Positive*: Compromised XSS or CSRF on `customer-web` cannot read or hijack Super Admin or Advertiser cookies; Super Admin routes are completely absent from public consumer JS bundles.
  - *Negative*: Three CI/CD build targets instead of one.
  - *Mitigation*: Turborepo remote/local build caching and shared workspace packages.

---

## ADR-005: Strict INR (India) vs. NPR (Nepal) Financial Ledger Separation
- **Status**: Accepted
- **Context**: Zoomle Fly accepts payments in India (`INR` via Razorpay/Cashfree) and Nepal (`NPR` via eSewa/Khalti). Mixing currencies in single aggregate columns or performing unverified runtime FX conversions causes accounting reconciliation errors and tax/regulatory mismatches.
- **Decision**: Enforce explicit `currency` (`'INR' | 'NPR'`) and `region_ledger` (`'IN' | 'NP'`) columns on `payment_orders`, `payment_transactions`, `currency_ledgers`, and `custom_ad_invoices`. Store amounts in **minor units (`BIGINT` paise/paisa)** and prohibit cross-currency summation in queries or Admin totals.
- **Consequences**:
  - *Positive*: Exact 1:1 reconciliation against Razorpay/Cashfree (INR) and eSewa/Khalti (NPR) settlement statements; zero floating-point rounding bugs.
  - *Negative*: Admin revenue dashboards display two side-by-side totals (INR Total and NPR Total) rather than one blended figure.

---

## ADR-006: Google AdMob SSV Verified Completion Model for Rewarded Ad-Free Reels
- **Status**: Accepted
- **Context**: Users can earn 10/20/30 minutes of Ad-Free Reels by watching 2/3/5 rewarded AdMob ads. Granting passes purely from the mobile client's `onUserEarnedReward` callback is trivially exploitable via modified APKs or network tampering.
- **Decision**: Mandate **Google AdMob Server-Side Verification (SSV)** (`GET /api/v1/admob/ssv/callback`) verifying Google's **ECDSA P-256 SHA-256** signature against cached public keys from `https://www.gstatic.com/admob/reward/verifier-keys.json`, combined with unique `transaction_id` deduplication in PostgreSQL before incrementing `verified_views` and granting `ad_free_passes`.
- **Consequences**:
  - *Positive*: Cryptographically verifiable reward completion; immune to client tampering and replay attacks.
  - *Negative*: Slight 1–3s propagation delay between Google SSV callback and mobile UI state update.
  - *Mitigation*: Mobile app polls/listens via Socket.IO `reward.updated` event (with short exponential backoff) for near-instant UI confirmation once SSV lands.
