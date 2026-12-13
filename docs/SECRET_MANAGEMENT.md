# Secret Management Architecture

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Lifecycle, Storage, CI Scanning, and Rotation of All Cryptographic Keys, API Secrets & Credentials  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`, Infrastructure & GitHub Actions

---

## 1. Zero-Secret-in-Code Mandate

1. **Never Commit Real Secrets**: Zero API keys, database passwords, JWT private keys, webhook secrets, `.p8` Apple keys, Google service-account JSONs, or `.env` files may be committed to any Git repository (`Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`).
2. **`.env.example` Placeholders Only**: Committed `.env.example` files contain obvious non-functional placeholders (e.g., `RAZORPAY_KEY_SECRET=replace_with_server_secret`), never test/staging keys that look real.
3. **No Secrets in Client Bundles**:
   - `Zoomle-Fly-Web`: Only explicit `NEXT_PUBLIC_*` public configuration (API base URL, public theme/analytics IDs, Razorpay public `key_id`) may enter browser bundles. Server-only secrets reside exclusively in `Zoomle-Fly-Backend` (or Next.js server-only env where BFF calls exist, never `"use client"`).
   - `Zoomle-Fly-Mobile`: Expo `EXPO_PUBLIC_*` variables are treated as **public** (extractable from APK/IPA). Store `ADMOB_ANDROID_APP_ID`, `ADMOB_IOS_APP_ID` as EAS build-time env values; keep all IAP verification keys, SSV verifier logic, payment secrets, and Dalle AI LLM keys strictly on `Zoomle-Fly-Backend`.
4. **Fail-Closed Startup Validation (`packages/config`)**:
   - `Zoomle-Fly-Backend` validates all required environment variables at boot using a strict **Zod** schema. Missing secrets or short/weak secrets (`length < 32` for HMAC peppers/encryption keys) or test gateway prefixes in `NODE_ENV=production` abort process startup immediately (`exit(1)`).

---

## 2. Secret Inventory & Storage Topology

| Secret Category | Examples | Storage Location (Prod) | Access Scope |
|---|---|---|---|
| **JWT Signing Keys** | EdDSA (`Ed25519`) / `RS256` private + public JWKS (`kid`) | Cloud Secret Manager / Docker Swarm/K8s Secrets | `apps/api` (sign), `apps/api` + Socket.IO (verify public JWKS) |
| **Database & Redis Credentials** | `DATABASE_URL`, `REDIS_PASSWORD` | Secret Manager injected as runtime env / mounted file | `apps/api`, `apps/worker` (`media-worker` has **no** direct DB credentials; communicates via job payloads/API callbacks!) |
| **India Gateway Secrets** | `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CASHFREE_SECRET_KEY` | Secret Manager | `apps/api`, `apps/worker` |
| **Nepal Gateway Secrets** | `ESEWA_SECRET_KEY`, `KHALTI_SECRET_KEY` | Secret Manager | `apps/api`, `apps/worker` |
| **IAP Store Credentials** | Google Play Service Account JSON (`GOOGLE_PLAY_SA_KEY`), Apple App Store Connect `.p8` (`APPLE_IAP_PRIVATE_KEY`) | Secret Manager (base64/PEM) | `apps/api`, `apps/worker` |
| **AdMob Reporting OAuth** | `ADMOB_OAUTH_CLIENT_SECRET`, encrypted `ADMOB_OAUTH_REFRESH_TOKEN` | Secret Manager + AES-256-GCM DB encryption (`MASTER_ENCRYPTION_KEY`) | `apps/worker`, `apps/api` |
| **Object Storage & CDN** | `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, CDN Signing Private Key | Secret Manager | `apps/api`, `apps/media-worker` (scoped IAM prefix!) |
| **Dalle AI & Push Keys** | `OPENAI_API_KEY` (or LLM provider key), `FCM_SA_JSON`, `APNS_AUTH_KEY_P8` | Secret Manager | `apps/api`, `apps/worker` |
| **Internal Peppers & Encryption** | `OTP_PEPPER`, `IP_HASH_SALT`, `MFA_TOTP_ENCRYPTION_KEY` | Secret Manager (32-byte random) | `apps/api` |

*(Notice Least-Privilege Worker Isolation: `media-worker` receives only scoped S3/R2 bucket read/write permissions for `staging/` -> `processed/` prefixes and internal signed job payloads—it does **not** hold payment gateway, IAP, or DB superuser secrets.)*

---

## 3. Secret Scanning & CI Enforcement

- **Pre-Commit & GitHub Actions (`Gitleaks`)**:
  - Every repository (`Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`) runs `gitleaks` in GitHub Actions on every PR and push, plus local pre-commit hook recommended for developers.
  - `.gitignore` excludes `.env`, `.env.local`, `.env.*.local`, `*.pem`, `*.p8`, `*.jks`, `*.keystore`, `google-services.json` (if containing sensitive config), and `service-account*.json`.
- **Android / iOS Signing Artifacts**:
  - Android upload keystore (`.jks`) and iOS Distribution Certificate / Provisioning Profiles are managed in **EAS Credentials** (encrypted cloud store owned by client/release admin), never checked into `Zoomle-Fly-Mobile`.

---

## 4. Key Rotation Policy

| Secret Type | Rotation Cadence | Zero-Downtime Mechanism |
|---|---|---|
| **JWT Asymmetric Keys (`kid`)** | Every `90 days` | Multi-key JWKS verification (`current` + `previous` public keys valid during 15m access token TTL overlap). |
| **Webhook / Gateway API Secrets** | Every `180 days` or immediately on staff offboarding/suspected leak | Dual-secret grace check during cutover window where provider supports it (e.g., Razorpay webhook secret roll). |
| **S3/R2 & DB Passwords** | Every `90–180 days` | Dual-user rotation (`app_user_a` / `app_user_b`) or IAM key overlap. |
| **Google AdMob OAuth / SSV Keys** | SSV public keys auto-rotated by Google (`<= 24h` cache); OAuth refresh token re-authorized if revoked | Automatic refresh-token revocation alert triggers `P1` notification in Super Admin. |
| **Emergency Compromise Rotation** | `< 1 hour` | Executed immediately per [INCIDENT_RESPONSE_PLAN.md](./INCIDENT_RESPONSE_PLAN.md). |
