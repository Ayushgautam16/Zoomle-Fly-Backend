# Messaging Lock Security Architecture — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Messaging Lock (`C04 Chat Settings & Messaging Lock`)  
**Platforms**: Mobile (`Zoomle-Fly-Mobile` Android & iOS) and Customer Web (`apps/customer-web`)

---

## 1. Purpose & Threat Model

Messaging Lock adds an explicit **application-level security gate** over the user's 1-to-1 Inbox (`C01`–`C03`) so someone holding an unlocked phone or active browser session cannot open private conversations without passing a dedicated **4-to-8 digit Messaging PIN** (with optional device Biometric convenience on Mobile via `expo-local-authentication` unlocking a locally sealed credential, backed by server verification).

### Security Principles
1. **Never Client-Side Only**: UI hiding alone is forbidden. When `messaging_locks.enabled = true`, **every** Messaging REST endpoint (`/api/v1/conversations*`, `/api/v1/messages*`) and Socket.IO message-payload broadcast enforces a valid short-lived **`X-Messaging-Unlock-Token`** minted by the backend.
2. **Notification Privacy Masking**: While locked (or whenever `hide_message_previews = true`), FCM/APNs push notifications and WebSocket toast payloads emit generic text (`"New message on Zoomle Fly"`) instead of sender name or message text.
3. **Brute-Force Resistance**: PINs are hashed with Argon2id + server pepper, rate-limited with progressive cooldowns, and revocable via account password + OTP reset.

---

## 2. State Machine & Unlock Workflow

```mermaid
stateDiagram-v2
    [*] --> DISABLED: Default new user state
    DISABLED --> ENABLED_LOCKED: POST /messaging-lock/setup (PIN set)
    ENABLED_LOCKED --> UNLOCKED_SESSION: POST /messaging-lock/unlock (valid PIN)
    UNLOCKED_SESSION --> ENABLED_LOCKED: Auto-lock TTL expires / manual lock / app backgrounded
    ENABLED_LOCKED --> RATE_LIMITED: >= 5 failed PIN attempts
    RATE_LIMITED --> ENABLED_LOCKED: Cooldown expires (5m / 15m / 1h)
    ENABLED_LOCKED --> DISABLED: POST /messaging-lock/disable (PIN or password+OTP)
```

### 2.1 Unlock & Token Lifecycle
1. **Setup (`POST /api/v1/messaging-lock/setup`)**:
   - User enters a 4–8 digit PIN (`pin`) + `autoLockTimeoutSec` (`0` immediate on leave, `60`, `300`, `900`) + `biometricEnabled` (mobile local preference) + `hideNotificationPreviews` (default `true`).
   - Rejects trivial sequences (`0000`, `1234`, `111111`) (`422 WEAK_PIN`).
   - Stores Argon2id hash in `messaging_locks.pin_hash`.
2. **Unlock (`POST /api/v1/messaging-lock/unlock`)**:
   - Verifies PIN against `pin_hash` (or verifies device-bound biometric assertion key signed in `expo-secure-store` if user opted into biometrics + server challenge).
   - On success, resets failed attempt counter and mints a short-lived signed **`unlockToken`** (`EdDSA` JWT scoped to `{ sub: userId, sessionId, purpose: 'MSG_UNLOCK' }`, TTL = `max(autoLockTimeoutSec, 300s)` sliding up to `900s`, cached in Redis `msg_unlock:<sessionId>`).
   - Client passes `X-Messaging-Unlock-Token` on Messaging REST requests and Socket.IO `messaging:unlock` event.
3. **Immediate Lock (`POST /api/v1/messaging-lock/lock`)**:
   - Deletes `msg_unlock:<sessionId>` in Redis; subsequent messaging API calls immediately return `423 MESSAGING_LOCKED`.
4. **Forgot PIN Recovery (`POST /api/v1/messaging-lock/reset`)**:
   - Requires verified account password **plus** fresh 6-digit email/SMS OTP (`purpose = 'RESET_MSG_PIN'`), resets/replaces PIN, and revokes all existing `msg_unlock:*` tokens.

---

## 3. REST API Contract (`/api/v1/messaging-lock/*`)

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/messaging-lock/status` | Required | No | — | `200` `{ enabled, isCurrentlyUnlocked, autoLockTimeoutSec, hidePreviews, lockedUntil? }` |
| `POST /api/v1/messaging-lock/setup` | Required | Required | `pin`, `autoLockTimeoutSec`, `hidePreviews` | `201` `{ enabled: true }` |
| `POST /api/v1/messaging-lock/unlock` | Required | No | `pin` (or `{ biometricAssertion, challengeId }`) | `200` `{ unlockToken, expiresAt }` |
| `POST /api/v1/messaging-lock/lock` | Required | No | — | `204` No Content |
| `PATCH /api/v1/messaging-lock/settings` | Required + UnlockToken | No | `autoLockTimeoutSec?`, `hidePreviews?`, `newPin?` | `200` `MessagingLockSettingsDto` |
| `POST /api/v1/messaging-lock/disable` | Required + UnlockToken | No | `pin` | `200` `{ enabled: false }` |
| `POST /api/v1/messaging-lock/reset` | Required | No | `accountPassword`, `otp`, `newPin?` | `200` `{ reset: true }` |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE messaging_locks (
  user_id                  UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enabled                  BOOLEAN NOT NULL DEFAULT FALSE,
  pin_hash                 TEXT,
  auto_lock_timeout_sec    INTEGER NOT NULL DEFAULT 60 CHECK (auto_lock_timeout_sec IN (0, 60, 300, 900)),
  hide_previews            BOOLEAN NOT NULL DEFAULT TRUE,
  failed_attempts          SMALLINT NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until             TIMESTAMPTZ,
  biometric_pub_key_pem    TEXT,
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE messaging_lock_audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type  VARCHAR(32) NOT NULL CHECK (event_type IN (
                'SETUP', 'UNLOCK_OK', 'UNLOCK_FAIL', 'LOCKOUT_TRIGGERED', 'MANUAL_LOCK', 'RESET', 'DISABLED'
              )),
  ip_address  INET,
  device_id   VARCHAR(128),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## 5. Security Controls

1. **HTTP `423 Locked` Guard**: A dedicated NestJS `MessagingLockGuard` sits on `ConversationsController` and `MessagesController`. If `messaging_locks.enabled = true` and `X-Messaging-Unlock-Token` is missing, expired, or fails `sessionId` binding, it fails closed with `423 MESSAGING_LOCKED`.
2. **Socket.IO Redaction**: When a user's `messaging_locks.enabled = true` and no active `msg_unlock:<sessionId>` exists in Redis, Socket.IO `message:new` sends **only** `{ conversationId, hasNewMessage: true }` (zero body, zero media URL) until the socket authenticates an unlock token.
3. **Exponential Lockout**: 5 failures → 5-minute lock; 8 failures → 15-minute lock; 10+ failures → 60-minute lock + push/email security alert.
4. **No PIN in LocalStorage/AsyncStorage**: Mobile and Web never persist the raw PIN or unlock token in plaintext `AsyncStorage` or `localStorage`; Mobile holds temporary unlock state in memory (or `expo-secure-store` biometric-gated key), Web keeps unlock token in memory / `HttpOnly` short-lived cookie.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**: `C04 Chat Settings & Messaging Lock` (`15253489b0644382b218d0ae65c79530`).
- **Parity Rules**:
  - PIN keypad buttons maintain `>= 48px × 48px` (`56px` recommended) touch targets with flat `#FFFFFF` / `#161D26` surface and `1px` `#E3E8EF` / `#273244` border.
  - Lock shield icon uses `#1756D1` (Light) / `#3B82F6` (Dark); lockout warning banner uses `#BA1A1A` / `#EF4444`.
  - **Gap Screens**: Dark mode variant of `C04`, PIN keypad modal (`C04_PIN`), and Desktop Web lock overlay.
