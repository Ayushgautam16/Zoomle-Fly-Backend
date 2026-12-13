# Authentication & Application Security Architecture

> **Status**: Phase 1 Architecture & Specification  
> **Standards**: OWASP ASVS v4.0.3 Level 2, OWASP MASVS Level 1/2  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web` (all 3 apps), `Zoomle-Fly-Mobile`

---

## 1. Isolated Authentication Boundaries (4 Client Surfaces)

Zoomle Fly strictly separates authentication sessions, cookie names, JWT audiences (`aud`), and signing keys/claims across its independent applications:

| Surface | App | Audience (`aud`) | Session Transport | Access TTL | Refresh TTL |
|---|---|---|---|---|---|
| **Mobile App** | `Zoomle-Fly-Mobile` (Android/iOS) | `zoomlefly-mobile` | `Authorization: Bearer <JWT>` stored in `expo-secure-store` | `15 min` | `30 days` (rotating) |
| **Customer Web** | `Zoomle-Fly-Web/apps/customer-web` | `zoomlefly-web` | `HttpOnly; Secure; SameSite=Lax` cookies (`zf_web_access`, `zf_web_refresh`) | `15 min` | `14 days` (rotating) |
| **Advertiser Dashboard** | `Zoomle-Fly-Web/apps/advertiser-dashboard` | `zoomlefly-advertiser` | `HttpOnly; Secure; SameSite=Lax` cookies (`zf_adv_access`, `zf_adv_refresh`) | `15 min` | `7 days` (rotating) |
| **Super Admin Panel** | `Zoomle-Fly-Web/apps/super-admin` | `zoomlefly-admin` | `HttpOnly; Secure; SameSite=Strict` cookies (`zf_adm_access`, `zf_adm_refresh`) + Mandatory MFA | `10 min` | `12 hours` (rotating) |

**Cross-Surface Token Rejection**: `JwtAuthGuard` verifies both cryptographic signature (`EdDSA`/`RS256` asymmetric keys) AND `aud` claim against the route group's expected audience. A `zoomlefly-web` token is rejected with `401` on `/api/v1/admin/*` and `/api/v1/advertiser/*`.

---

## 2. Credential Hashing, OTP & Session Lifecycle

### 2.1 Passwords (OWASP ASVS V2.4)
- **Algorithm**: `Argon2id` (`memoryCost: 65536` KiB, `timeCost: 3`, `parallelism: 1`) via Node native/verified binding.
- **Policy**: Minimum 10 characters (14+ for `SUPER_ADMIN` / `FINANCE_ADMIN`), checked against top-10,000 breached password bloom/list at registration & password reset; no arbitrary character-class truncation (`<= 128` chars supported).

### 2.2 Email / Phone OTP & Passwordless Verification
- 6-digit CSPRNG OTP (`crypto.randomInt(100000, 1000000)`), stored in Redis as `HMAC-SHA256(otp, OTP_PEPPER)` with **5-minute TTL** and **max 5 verification attempts** (invalidated immediately upon 5th failure).
- Resend cooldown: `60 seconds` per identifier + IP sliding-window cap (`10/hour`).

### 2.3 Refresh Token Rotation & Reuse Detection
- Refresh tokens are 256-bit opaque random strings (`crypto.randomBytes(32).toString('base64url')`), persisted in `user_sessions` solely as `SHA-256` hashes along with `family_id`, `device_id`, `ip_hash`, and `expires_at`.
- **Automatic Reuse Detection**: Every `/auth/refresh` call rotates the refresh token within the same `family_id`. If an already-rotated (revoked) refresh token is presented again, the backend assumes token theft and **revokes the entire `family_id`** immediately, forcing re-authentication and issuing a security alert.

### 2.4 Logout & Immediate Revocation
- Logout revokes the session row in PostgreSQL and pushes the current access token `jti` into Redis revocation set (`revoked:jti:{jti}`, TTL = remaining access token lifetime <= 15m) so even short-lived JWTs stop working immediately.

---

## 3. Messaging Lock & Mobile Security (OWASP MASVS)

### 3.1 Messaging Lock (1-to-1 Chat Privacy Feature)
- Users can enable **Messaging Lock** (PIN + optional OS Biometrics via `expo-local-authentication`).
- **Storage**: The 4–6 digit Messaging Lock PIN is NEVER stored in plaintext or AsyncStorage.
  - Device biometric unlock gates an encrypted lock secret in `expo-secure-store` (Keychain `WHEN_UNLOCKED_THIS_DEVICE_ONLY` / Android Keystore), AND/OR
  - Server-synced PIN hash (`Argon2id` on `users.messaging_lock_pin_hash`) enables cross-device verification with rate-limiting (`5` attempts -> exponential lockout `5m / 15m / 60m`).
- Locked chats hide message previews in push notifications (`FCM`/`APNs` sends generic `"New message"` payload without sender/body text when Messaging Lock is enabled).

### 3.2 Mobile Storage & Transport Controls
- **No Secrets in AsyncStorage**: Access/refresh tokens live strictly in `expo-secure-store`.
- **No Hardcoded Secrets**: Mobile bundle contains zero API secrets, admin credentials, or gateway secret keys.
- **Certificate / Network Security**: Android `network_security_config` disables cleartext HTTP (`cleartextTrafficPermitted="false"`) in production; iOS ATS enforces HTTPS TLS 1.2+.
- **Socket.IO Auth**: WebSocket handshakes pass short-lived JWT in `auth: { token }`, validated on connection and periodically re-checked on `revoked:jti` events (disconnecting banned/logged-out sockets within seconds).

---

## 4. Web Security Controls (OWASP ASVS V3/V4/V14)

- **CSRF Protection**: All state-changing web requests on cookie-authenticated apps (`customer-web`, `advertiser-dashboard`, `super-admin`) combine `SameSite=Lax`/`Strict` cookies with a custom request header check (`X-CSRF-Token` double-submit or `Origin` + `Sec-Fetch-Site` strict allowlist validation).
- **Security Headers**: `Strict-Transport-Security` (`max-age=31536000; includeSubDomains`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` / `frame-ancestors 'none'`, strict `Content-Security-Policy` (no `unsafe-eval` in prod), `Referrer-Policy: strict-origin-when-cross-origin`.
- **Admin Login Hardening**: `apps/super-admin` requires TOTP MFA (`speakeasy`/`otplib` RFC 6238 with encrypted secret + single-use hashed backup codes) and IP rate-limiting (`5 failed logins / 15 min -> lockout`). Never link `/admin` in `apps/customer-web` headers or footers.
