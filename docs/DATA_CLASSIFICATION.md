# Data Classification Policy

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Sensitivity Tiers, Handling Rules, Storage & Logging Rules for All Zoomle Fly Data  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`, Infrastructure & Monitoring

---

## 1. Classification Tiers

Zoomle Fly classifies all data assets into **four sensitivity levels** dictating encryption, access control, logging, caching, and retention behavior.

| Level | Label | Definition | Handling Mandate |
|---|---|---|---|
| **L1** | **Public** | Data intentionally published for unauthenticated or broad community discovery. | Cacheable on CDN/Redis; safe for public API responses. No sensitive metadata (e.g., no raw EXIF GPS). |
| **L2** | **Internal / Operational** | Non-PII operational state, configuration, and aggregated telemetry. | Authenticated access only (scoped by role/tenant); never exposed in unauthenticated public endpoints unless explicitly part of `/ads/config` or `/plans`. |
| **L3** | **Confidential (PII & Private User Data)** | Information identifying a natural person or private user-to-user communications. | Encrypted in transit (TLS 1.2+) and at rest; strict RBAC + ownership checks; masked in Pino logs and Support views; excluded from unauthenticated caches. |
| **L4** | **Restricted (Secrets, Auth & Financial)** | Cryptographic keys, passwords, tokens, raw webhook payloads, payment/IAP proofs, and financial ledger controls. | Never logged; never returned in client responses after creation; stored in Secret Manager / `expo-secure-store` / Argon2id or SHA-256 hashes; `SUPER_ADMIN`/`FINANCE_ADMIN` audited access only. |

---

## 2. Zoomle Fly Data Inventory by Tier

### 2.1 Level 1 — Public
- Public user profile fields (`username`, `displayName`, `bio`, `avatarUrl`, `isVerifiedBadge`, public follower/following counts — *only when account is public*).
- Public Posts, Threads, Reposts, Reels, Public Long Videos, Public Channels, Public Communities, Public Events, LMS Course Catalog, Active Custom Ad Creatives (approved), Localized UI strings (`en`/`hi`/`ne`).

### 2.2 Level 2 — Internal / Operational
- `subscription_plans`, `admob_configs` (unit IDs and non-secret rules), `admob_reporting_snapshots` (aggregated earnings & eCPM), `custom_ad_daily_stats` (aggregated impressions/clicks), system health metrics, BullMQ job metadata (IDs only), feature flags.

### 2.3 Level 3 — Confidential (PII & Private Content)
- User contact & identity: `email`, `phone_number`, `date_of_birth` (age-gate verification), `country_code`, IP addresses (stored hashed `ip_hash` in logs/analytics after session security check).
- Private social data: Private-account posts, follower-only stories, `blocked_users`, `user_reports` (reporter identity hidden from reported user).
- **1-to-1 Messaging**: Chat messages, shared chat media attachments, read receipts, Messaging Lock status.
- **Dalle AI Prompts & Responses**: User chat history with Dalle AI assistant.
- **Learning & Challenges**: User LMS enrollment/progress/achievements, Event attendee registration details, Puzzle/Quiz attempt records.
- **Advertiser KYC/Billing**: Advertiser contact email, phone, GSTIN/PAN-VAT tax numbers, unpublished draft campaigns, invoice records.

### 2.4 Level 4 — Restricted
- Credentials: `users.password_hash` (Argon2id), `messaging_lock_pin_hash`, TOTP MFA secrets (AES-256-GCM encrypted at rest), OTP HMAC hashes.
- Session & Push Tokens: JWT signing private keys (EdDSA/RS256), refresh token hashes, FCM/APNs device tokens, Google AdMob OAuth refresh tokens.
- Gateway & Store Secrets: `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CASHFREE_SECRET_KEY`, `ESEWA_SECRET_KEY`, `KHALTI_SECRET_KEY`, Google Play Service Account JSON, Apple App Store Connect `.p8` key.
- Payment Proofs: Play `purchaseToken` (stored hashed + encrypted if needed for API calls), Apple JWS payloads, `ledger_journals` / `ledger_entries`.

---

## 3. Mandatory Logging & Telemetry Rules (Pino Redaction)

Pino logger configuration (`packages/logger`) enforces a global `redact` list across `apps/api`, `apps/worker`, and `apps/media-worker`:
- **Always Redacted**: `req.headers.authorization`, `req.headers.cookie`, `req.headers['x-razorpay-signature']`, `req.headers['x-webhook-signature']`, `*.password`, `*.pin`, `*.otp`, `*.token`, `*.refreshToken`, `*.purchaseToken`, `*.signedPayload`, `*.email`, `*.phone`, `*.secret`.
- **Identifier Substitution**: Log `userId` (UUID), `orderId` (UUID), `correlationId` (UUID), and `ipHash` (daily/salted SHA-256 prefix) instead of raw emails, phone numbers, or IP addresses.

---

## 4. Export & Analytics Anonymization

- Super Admin exports (CSV/JSON) of user lists or orders apply least-privilege projection: `SUPPORT` sees masked email/phone (`a***@example.com`, `+977-98****1234`), while full financial export requires `FINANCE_ADMIN` / `SUPER_ADMIN` and writes an immutable `audit_logs` entry.
- CSV exports MUST neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'`).
