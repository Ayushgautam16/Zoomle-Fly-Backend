# Zoomle Fly — API Contract Standard

## 1. Base URL, Versioning & Content Type
- **Base Prefix**: `/api/v1` (e.g., `https://api.zoomlefly.com/api/v1`).
- **Transport**: HTTPS (TLS 1.3), `Content-Type: application/json; charset=utf-8` (except `GET /api/v1/admob/ssv/callback` query-string callback from Google and multipart/presigned direct S3 `PUT`).
- **OpenAPI Source of Truth**: `OPENAPI_SPEC.yaml` (OpenAPI 3.1.0), validated in CI and consumed by `Zoomle-Fly-Web/packages/api-client` and `Zoomle-Fly-Mobile`.

---

## 2. Authentication & Realm Separation

| Realm | Security Scheme | Transport | Token Audience (`aud`) |
| :--- | :--- | :--- | :--- |
| **Customer** (Android, iOS, Customer Web) | `BearerAuth` | `Authorization: Bearer <jwt>` (Mobile uses `expo-secure-store`; Web uses secure cookie/session exchange) | `zoomle-customer` |
| **Super Admin** (`apps/super-admin`) | `AdminCookieAuth` / `BearerAuth` | `HttpOnly; Secure; SameSite=Lax` cookie (`zf_adm_at` / `zf_adm_rt`) + MFA verified | `zoomle-admin` |
| **Advertiser** (`apps/advertiser-dashboard`) | `AdvertiserCookieAuth` / `BearerAuth` | `HttpOnly; Secure; SameSite=Lax` cookie (`zf_adv_at` / `zf_adv_rt`) | `zoomle-advertiser` |
| **Provider Webhooks / SSV** | Signature Header / Query | Razorpay/Cashfree HMAC header, eSewa/Khalti S2S, Google ECDSA P-256 SSV query signature | External |

Cross-realm tokens are rejected with `403 FORBIDDEN` (`AUTH_REALM_MISMATCH`).

---

## 3. Standard Response & Cursor Pagination Envelopes

### 3.1 Success Envelope
Single resource or action responses return `{ "data": { ... }, "meta": { "correlationId": "..." } }`.

### 3.2 Cursor Pagination Envelope
List endpoints (`feed`, `posts`, `comments`, `messages`, `notifications`, `videos`, `courses`, `events`, `challenges`, `search`) MUST use opaque Base64URL-encoded keyset cursors (`created_at` + `id`):

```json
{
  "data": [
    { "id": "01941234-...", "createdAt": "2026-12-13T12:00:00Z" }
  ],
  "pagination": {
    "nextCursor": "eyJjcmVhdGVkQXQiOiIyMDI2LTEyLTEzVDEyOjAwOjAwWiIsImlkIjoiMDE5NDEyMzQifQ",
    "hasMore": true,
    "limit": 20
  },
  "meta": {
    "correlationId": "req_9f82b1c4"
  }
}
```

- Query params: `?cursor=<opaque>&limit=<1..50>` (default `limit=20`, max `limit=50`).

### 3.3 Uniform Error Envelope
Every `4xx` and `5xx` error returns:

```json
{
  "error": {
    "code": "EVENT_CAPACITY_FULL",
    "message": "This event has reached maximum capacity.",
    "correlationId": "req_9f82b1c4",
    "details": [
      { "field": "eventId", "issue": "0 seats remaining" }
    ]
  }
}
```

---

## 4. Standard Error Codes

| HTTP Status | Canonical `error.code` | Usage |
| :-: | :--- | :--- |
| `400` | `VALIDATION_ERROR` | DTO / Zod schema failure, invalid cursor, bad payload |
| `401` | `UNAUTHORIZED` / `TOKEN_EXPIRED` | Missing, malformed, expired, or revoked JWT |
| `403` | `FORBIDDEN` / `USER_BLOCKED` / `MESSAGING_LOCKED` / `AUTH_REALM_MISMATCH` | Block isolation, private account, Messaging Lock, RBAC failure |
| `404` | `RESOURCE_NOT_FOUND` | Missing or soft-deleted entity |
| `409` | `CONFLICT` / `EVENT_CAPACITY_FULL` / `DUPLICATE_IDEMPOTENCY_CONFLICT` | Duplicate handle, sold-out event, mismatched idempotency body |
| `422` | `BUSINESS_RULE_VIOLATION` | Invalid campaign state transition, invalid coupon/challenge attempt |
| `429` | `RATE_LIMIT_EXCEEDED` / `AI_QUOTA_EXCEEDED` | Redis rate-limit trip or daily Dalle AI cap reached |
| `500` | `INTERNAL_SERVER_ERROR` | Unhandled server error (stack trace masked, logged with `correlationId`) |
| `503` | `UPSTREAM_UNAVAILABLE` | Payment gateway, LLM provider, or S3 outage |

---

## 5. Mandatory Idempotency Header (`Idempotency-Key`)
The following write endpoints require (or honor when supplied) `Idempotency-Key: <uuid-v4>`:
- `POST /api/v1/conversations/:id/messages` (plus `clientMessageId` body check)
- `POST /api/v1/payments/orders`
- `POST /api/v1/subscriptions/iap/verify`
- `POST /api/v1/events/:id/register`
- `POST /api/v1/challenges/:id/submit`
- `POST /api/v1/admob/reward-sessions`

Idempotency keys are scoped per `(userId, method, path, key)` with a 24-hour TTL in Redis backed by PostgreSQL unique constraints for financial/capacity operations. Replaying the exact same payload returns the cached status and body (`X-Idempotency-Replayed: true`); reusing the same key with a different payload hash returns `409 DUPLICATE_IDEMPOTENCY_CONFLICT`.
