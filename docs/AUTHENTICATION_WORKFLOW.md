# Authentication Workflow — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation (10 Dec 2026) — Core Identity & Access Management  
**Target Clients**: Mobile (`Zoomle-Fly-Mobile`: Expo SDK 58 Android & iOS), Customer Web (`apps/customer-web`), Super Admin (`apps/super-admin`), Advertiser Dashboard (`apps/advertiser-dashboard`)

---

## 1. Purpose & Architectural Boundaries

Zoomle Fly isolates authentication across **four client surfaces** while sharing a single NestJS v12 modular monolith (`apps/api`) and PostgreSQL identity store:

| Client Surface | Auth Transport | Session Persistence | Token Lifetimes | Cookie / Storage Boundary |
|---|---|---|---|---|
| **Mobile App** (`com.zoomlefly.app`) | Bearer JWT (`Authorization: Bearer <access>`) + Refresh rotation | `expo-secure-store` (Keychain / Keystore) | Access: `15m`, Refresh: `30d` (sliding + family rotation) | Device-bound `device_id` + OS biometric/PIN optional unlock |
| **Customer Web** (`apps/customer-web`) | `HttpOnly`, `Secure`, `SameSite=Lax` cookies | Server-issued session cookies (`zf_cust_at`, `zf_cust_rt`) | Access: `15m`, Refresh: `30d` | Domain-scoped cookie; CSRF double-submit header on non-GET if cross-subdomain |
| **Advertiser Dashboard** (`apps/advertiser-dashboard`) | Dedicated `HttpOnly`, `Secure`, `SameSite=Strict` cookies | Separate cookie jar (`zf_adv_at`, `zf_adv_rt`) | Access: `15m`, Refresh: `7d` | Separate origin/subdomain; `role = ADVERTISER` enforced server-side |
| **Super Admin Panel** (`apps/super-admin`) | Dedicated `HttpOnly`, `Secure`, `SameSite=Strict` cookies + mandatory TOTP MFA | Separate cookie jar (`zf_adm_at`, `zf_adm_rt`) | Access: `10m`, Refresh: `12h` (no long-lived offline refresh) | IP allowlist / anomaly alerting; `role IN (SUPER_ADMIN, MODERATOR)` |

**Excluded Scope**: Social login providers beyond email/phone + password/OTP unless explicitly configured; separate creator/business account types are **excluded** (every consumer signs up as a standard `MEMBER` profile).

---

## 2. End-to-End Workflows & State Machines

### 2.1 User Account Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> PENDING_VERIFICATION: POST /auth/register
    PENDING_VERIFICATION --> ACTIVE: OTP verified (Email/SMS)
    PENDING_VERIFICATION --> EXPIRED_UNVERIFIED: 24h TTL elapsed (BullMQ cleanup)
    ACTIVE --> SUSPENDED: Admin moderation / abuse trigger
    SUSPENDED --> ACTIVE: Appeal approved / suspension end_at reached
    ACTIVE --> DEACTIVATED: User self-deactivate
    DEACTIVATED --> ACTIVE: User re-login within 30d grace
    ACTIVE --> PENDING_DELETION: User requests permanent delete
    DEACTIVATED --> PENDING_DELETION: 30d grace elapsed
    PENDING_DELETION --> ANONYMIZED_DELETED: 14d cool-off + BullMQ PII purge
```

### 2.2 Registration & Ad Consent Workflow (`E01` → `E03` → `E06`)
1. **Language & Region Selection (`E01`)**: User picks UI locale (`en`, `hi`, `ne`) and country context (`IN` or `NP`) before auth. Stored locally until account creation, then persisted on `users.preferred_locale` and `users.country_code`.
2. **Registration Submission (`E03`)**:
   - Client collects `full_name`, `username` (lowercase alphanumeric + `_`, 3–30 chars), `email` and/or `phone_e164` (`+91...` / `+977...`), `password` (min 10 chars, Argon2id hashed), `dob` (age gate ≥ 13 years; ≥ 18 for Advertiser onboarding), and explicit consent flags (`terms_accepted`, `privacy_accepted`, `ad_personalization_consent` — aligned with Google UMP / iOS ATT).
   - API requires `Idempotency-Key` header on `POST /api/v1/auth/register`.
   - Backend validates uniqueness, creates `users` row in `PENDING_VERIFICATION`, hashes password with **Argon2id** (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`), generates a 6-digit CSPRNG OTP stored as `SHA-256(otp + pepper)` in Redis (`ttl = 600s`, max 5 attempts), and enqueues transactional delivery via BullMQ `notifications.otp`.
3. **OTP Verification & Session Minting**:
   - `POST /api/v1/auth/verify-otp` checks constant-time hash (`crypto.timingSafeEqual`).
   - On match, atomically transitions `users.status = 'ACTIVE'`, sets `email_verified_at` / `phone_verified_at`, inserts `user_sessions` + `refresh_token_families`, records `consent_audit_logs`, and returns session tokens (cookies on web, JSON payload on mobile) transitioning to `E06` (Signed-in Welcome).

### 2.3 Login, Refresh Token Rotation & Reuse Detection (`E04`)
1. **Credential Check**: `POST /api/v1/auth/login` accepts `identifier` (`email`, `phone_e164`, or `username`) + `password` + `device_fingerprint`.
   - Always runs Argon2id verify (with dummy hash on unknown user to prevent timing enumeration).
   - Rate limits: Redis sliding window — max 5 failed attempts per IP+identifier per 15 minutes → exponential lockout (`429 RATE_LIMITED`) + security audit log.
2. **Session & Family Rotation**:
   - Every login creates a `family_id` in `refresh_token_families` and stores `SHA-256(refresh_token)` in `refresh_tokens` with `generation = 1`.
   - On `POST /api/v1/auth/refresh`, if a **previously rotated (used)** refresh token is presented again (reuse detected), the backend **immediately revokes the entire `family_id`** and invalidates active access token `jti`s in Redis (`revoked_jti:<jti>`), forcing re-authentication across that device lineage.
3. **Surface Separation Enforcement**:
   - `apps/super-admin` login hits `POST /api/v1/admin/auth/login`, rejects non-admin roles (`403`), and requires step-up TOTP verification (`POST /api/v1/admin/auth/mfa/verify`) before issuing full-scope `zf_adm_at`.
   - `apps/advertiser-dashboard` login hits `POST /api/v1/advertiser/auth/login`, requiring `advertiser_accounts` association.

### 2.4 Account Recovery & Password Reset (`E05`)
1. `POST /api/v1/auth/password/forgot` always returns `202 Accepted` (anti-enumeration) and dispatches a 6-digit OTP / signed single-use reset token (`15m` TTL).
2. `POST /api/v1/auth/password/reset` verifies token in constant time, updates `password_hash`, **revokes all active `refresh_token_families`** for `user_id`, blacklists active `jti`s in Redis, and sends a security alert email/push.

---

## 3. REST API Contract (`/api/v1/auth/*`)

| Method & Path | Auth | Idempotency | Request / Key Fields | Response / Status |
|---|---|---|---|---|
| `POST /api/v1/auth/register` | Public | Required (`Idempotency-Key`) | `username`, `email`/`phoneE164`, `password`, `dob`, `locale`, `countryCode`, `consents` | `201` `{ userId, verificationChannel, expiresInSec }` |
| `POST /api/v1/auth/verify-otp` | Public | Optional | `identifier`, `purpose` (`REGISTER`\|`LOGIN`\|`RESET`), `otp`, `deviceInfo` | `200` `{ user, accessToken?, expiresInSec }` (cookies on Web) |
| `POST /api/v1/auth/resend-otp` | Public | No | `identifier`, `purpose` | `202` `{ cooldownSec: 60 }` |
| `POST /api/v1/auth/login` | Public | No | `identifier`, `password`, `surface` (`CUSTOMER`\|`ADVERTISER`), `deviceInfo` | `200` `{ user, accessToken?, mfaRequired? }` |
| `POST /api/v1/auth/refresh` | Refresh Token / Cookie | No | `refreshToken` (mobile) or `zf_*_rt` cookie (web) | `200` `{ accessToken?, expiresInSec }` |
| `POST /api/v1/auth/logout` | Bearer / Cookie | No | `allDevices?: boolean` | `204` No Content (clears cookies & revokes session/family) |
| `POST /api/v1/auth/password/forgot` | Public | No | `identifier` | `202` `{ message }` |
| `POST /api/v1/auth/password/reset` | Public | No | `identifier`, `resetToken`, `newPassword` | `200` `{ revokedSessionsCount }` |
| `GET /api/v1/auth/sessions` | Bearer / Cookie | No | `cursor?`, `limit?` | `200` `{ items: SessionSummary[], nextCursor }` |
| `DELETE /api/v1/auth/sessions/:sessionId` | Bearer / Cookie | No | `sessionId` UUID | `204` No Content |
| `POST /api/v1/admin/auth/login` | Public (Admin origin) | No | `email`, `password` | `200` `{ mfaChallengeToken }` |
| `POST /api/v1/admin/auth/mfa/verify` | MFA Challenge | No | `mfaChallengeToken`, `totpCode` | `200` `{ adminUser }` (`zf_adm_at`, `zf_adm_rt` cookies) |

All errors follow the canonical envelope:
`{ "error": { "code": "AUTH_INVALID_CREDENTIALS", "message": "...", "correlationId": "req_...", "details": {} } }`

---

## 4. Database Schema & Constraints (PostgreSQL 16+)

```sql
CREATE TABLE users (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username          VARCHAR(30) NOT NULL,
  email             VARCHAR(255),
  phone_e164        VARCHAR(20),
  password_hash     TEXT NOT NULL,
  role              VARCHAR(24) NOT NULL DEFAULT 'MEMBER'
                    CHECK (role IN ('MEMBER', 'ADVERTISER', 'MODERATOR', 'SUPER_ADMIN')),
  status            VARCHAR(24) NOT NULL DEFAULT 'PENDING_VERIFICATION'
                    CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED', 'PENDING_DELETION', 'DELETED')),
  preferred_locale  VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (preferred_locale IN ('en', 'hi', 'ne')),
  country_code      CHAR(2) NOT NULL DEFAULT 'NP' CHECK (country_code IN ('IN', 'NP')),
  dob               DATE NOT NULL,
  mfa_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_enc    TEXT,
  email_verified_at TIMESTAMPTZ,
  phone_verified_at TIMESTAMPTZ,
  suspended_until   TIMESTAMPTZ,
  deletion_due_at   TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_user_contact_present CHECK (email IS NOT NULL OR phone_e164 IS NOT NULL)
);

CREATE UNIQUE INDEX uq_users_username_lower ON users (LOWER(username)) WHERE status <> 'DELETED';
CREATE UNIQUE INDEX uq_users_email_lower    ON users (LOWER(email)) WHERE email IS NOT NULL AND status <> 'DELETED';
CREATE UNIQUE INDEX uq_users_phone_e164     ON users (phone_e164) WHERE phone_e164 IS NOT NULL AND status <> 'DELETED';

CREATE TABLE refresh_token_families (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  surface         VARCHAR(20) NOT NULL CHECK (surface IN ('MOBILE', 'CUSTOMER_WEB', 'ADVERTISER_WEB', 'SUPER_ADMIN')),
  device_id       VARCHAR(128) NOT NULL,
  device_name     VARCHAR(128),
  ip_address      INET,
  revoked_at      TIMESTAMPTZ,
  revoke_reason   VARCHAR(64),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE refresh_tokens (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id       UUID NOT NULL REFERENCES refresh_token_families(id) ON DELETE CASCADE,
  token_hash      CHAR(64) NOT NULL UNIQUE,
  generation      INTEGER NOT NULL CHECK (generation >= 1),
  used_at         TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE consent_audit_logs (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  terms_version             VARCHAR(24) NOT NULL,
  privacy_version           VARCHAR(24) NOT NULL,
  ad_personalization_status VARCHAR(24) NOT NULL CHECK (ad_personalization_status IN ('GRANTED', 'DENIED', 'UMP_PENDING')),
  att_status                VARCHAR(24) NOT NULL DEFAULT 'NOT_APPLICABLE',
  ip_address                INET,
  recorded_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## 5. Security Controls & Guardrails

1. **Zero Client Secret Exposure**: JWT signing keys (`EdDSA` / `RS256` asymmetric keys), OTP peppers, and MFA AES-256-GCM encryption keys live strictly in server environment/KMS; fail closed (`503`) if missing at boot.
2. **Web Cookie Isolation**: `apps/customer-web`, `apps/advertiser-dashboard`, and `apps/super-admin` MUST use distinct origins/ports and distinct cookie names (`zf_cust_*`, `zf_adv_*`, `zf_adm_*`) so a session on Customer Web cannot authenticate an Admin or Advertiser route.
3. **Constant-Time Verification**: OTP hashes, password reset tokens, and CSRF tokens use `crypto.timingSafeEqual`.
4. **No Fake Verified Badges**: Account status flags never expose decorative "verified" checkmarks next to usernames (per design guidelines).
5. **Age & Compliance**: Registration rejects `dob` under 13 (`422 AGE_REQUIREMENT_NOT_MET`) and records UMP/ATT consent timestamps for AdMob auditability.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `E01 Splash & Language Choice` (`241ea9aca7654a09a7ce9e2280c07b9c`): Language selector (`English`, `हिन्दी`, `नेपाली`) using chips (`12px` radius Light / `8px` radius Dark, `#EAF1FF` selected Light / `#172554` selected Dark) + `Zoomle Fly` wordmark.
  - `E03 Registration & Ad Consent` (`ee70d4ddc3244a678716a4f70e0d1771`): `48px` height inputs, `1px` `#E3E8EF` (Light) / `#273244` (Dark) borders, `48px × 48px` touch targets for checkboxes, clear non-dark-pattern ad consent toggle.
  - `E04 Secure Login & States` (`5bacf59413894c7ab8bf7a0faffbb0e8`): Inline validation errors (`#BA1A1A` Light / `#EF4444` or `#FFB4AB` Dark), lockout countdown state, `Inter` + `Noto Sans Devanagari` rendering for `hi`/`ne`.
  - `E05 Recovery & Reset States` (`a2b76073c60945c098ea64dd0749e615`), `E06 Signed-in Welcome` (`8324189e3f744156bdc32873a839b7b8`).
- **Gap Screens Required**: Generate Dark mode variants for `E01`, `E03`, `E04`, `E05`, `E06` and responsive Desktop (`640px` centered column on `#F6F8FB` Light / `#0F1419` Dark canvas) + `ADM_LOGIN` / `ADV_LOGIN` web screens.
- **Editorial Restraints**: Flat tonal surfaces, zero gradients, zero glassmorphism, zero drop shadows on auth cards; primary CTA `#1756D1` (Light) / `#3B82F6` (Dark).
