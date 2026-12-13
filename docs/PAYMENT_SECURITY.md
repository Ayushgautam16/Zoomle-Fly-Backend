# Payment Security Architecture

> **Status**: Phase 1 Architecture & Specification  
> **Standards**: OWASP ASVS v4.0.3 Level 2, OWASP MASVS, PCI-DSS SAQ-A Alignment  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`

---

## 1. Core Security Principles

Zoomle Fly processes financial transactions across **four payment domains**:
1. India Gateways (`INR` — Razorpay, Cashfree) on Web/Admin
2. Nepal Gateways (`NPR` — eSewa, Khalti) on Web/Admin
3. Google Play Billing (`expo-iap`, Play Billing v9.1+) on Android
4. Apple StoreKit 2 (`expo-iap`, App Store Server API / JWS) on iOS

Every domain adheres to five non-negotiable security invariants:
- **Server-Authoritative Pricing**: Prices, plan durations, taxes, and discounts are resolved exclusively on the backend from database records. Client-submitted prices, totals, or status flags are rejected/ignored.
- **No Raw Card / UPI Credential Handling (PCI-DSS SAQ-A)**: Zoomle Fly NEVER collects, transmits, logs, or stores PAN, CVV, card expiry, UPI PIN, or netbanking passwords. All card/UPI/wallet inputs occur inside provider-hosted SDKs, checkouts, or OS IAP sheets.
- **Fail-Closed Verification**: Missing secrets, invalid HMAC/JWS signatures, untrusted certificates, or mismatched amounts/currencies immediately abort settlement with HTTP `401`/`403`/`422` and zero entitlement mutation.
- **Constant-Time Signature Comparison**: Every HMAC and token comparison MUST use `crypto.timingSafeEqual` on equal-length `Buffer` instances (comparing length first only after HMAC digest output, which has fixed byte length).
- **Idempotency & Concurrency Locking**: Every checkout creation, verification, webhook, and refund uses database uniqueness constraints + row-level locks (`SELECT ... FOR UPDATE`) + `Idempotency-Key` semantics.

---

## 2. Threat Controls by Attack Vector

| Attack Vector | Control Implementation |
|---|---|
| **Client Price / Currency Tampering** | Order creation accepts only `{ planId \| invoiceId, gateway }`. Backend enforces `plan.currency` matching gateway (`INR` for Razorpay/Cashfree, `NPR` for eSewa/Khalti) and reads `price_minor` from `subscription_plans` or `custom_ad_invoices`. |
| **Forged Webhook / Fake Callback** | Raw-body HMAC-SHA256 verification (Razorpay/Cashfree), Base64 HMAC + mandatory S2S status lookup (eSewa/Khalti), Google Pub/Sub OIDC JWT verification (Play RTDN), Apple JWS x5c chain verification against Apple Root CA - G3 (StoreKit 2). |
| **Webhook Replay Attack** | Persist `(provider, provider_event_id)` in `payment_webhook_events` with `UNIQUE` constraint; reject or no-op already-processed event IDs; validate timestamp drift (`<= 300s`) where provider supplies signed timestamps. |
| **Double-Spend / Race Condition** | Simultaneous `/verify` + webhook requests acquire PostgreSQL row lock on `payment_orders.id`; state transition `PENDING -> PAID` happens atomically inside the same transaction as ledger posting and entitlement grant. |
| **Idempotency-Key Collision / Cross-User Abuse** | `idempotency_keys` table is scoped by `(user_id, route, key)` and stores SHA-256 of canonical request body; reusing the same key with a different payload returns `409 Conflict (IDEMPOTENCY_PAYLOAD_MISMATCH)`. |
| **Receipt / Purchase Token Replay (IAP)** | `iap_transactions` enforces `UNIQUE(platform, store_transaction_id)` and `UNIQUE(platform, purchase_token_hash)`. A Play `purchaseToken` or Apple `originalTransactionId` bound to User A cannot be claimed by User B unless explicitly transferred via verified Store restore rules and logged. |
| **Refund / Chargeback Fraud** | Webhook/RTDN/ASSN refund & revocation events automatically revoke the active subscription entitlement and record a negative/compensating ledger entry; high-frequency refunding flags user/advertiser account for `AD_OPS_ADMIN` / `FINANCE_ADMIN` review. |
| **Currency Confusion (`INR` vs `NPR`)** | Database `CHECK` constraints enforce `currency IN ('INR', 'NPR', 'USD')` per provider; APIs validate currency compatibility before calling provider adapters; ledger views forbid cross-currency summation. |

---

## 3. Transport, Network & Secret Isolation

1. **TLS Enforcement**: All outbound provider API calls and inbound webhook endpoints require TLS 1.2+ (TLS 1.3 preferred). Redirect URLs in production MUST use `https://`.
2. **Webhook IP Allowlisting (Defense-in-Depth)**: Where providers publish static egress IPs (e.g., Razorpay/Cashfree documented webhook IPs or Google Pub/Sub OIDC), edge WAF/Nginx enforces optional IP/ASN checks *in addition to* cryptographic signature verification — never *instead of* cryptographic verification.
3. **Environment Secret Separation**:
   - Sandbox and production gateway keys must never coexist in the same runtime environment.
   - `Zoomle-Fly-Backend` validates at boot that `NODE_ENV=production` cannot boot with test key prefixes (e.g., `rzp_test_`, sandbox eSewa `EPAYTEST` product code, or sandbox Khalti keys).
4. **Log Redaction (Pino)**:
   - Pino redaction paths strip `authorization`, `x-razorpay-signature`, `x-webhook-signature`, `purchaseToken`, `signedPayload`, `phone`, `email`, and raw gateway secret headers from structured logs.
   - Only non-sensitive IDs (`orderId`, `gatewayOrderId`, `correlationId`, `currency`, `amountMinor`) are logged.

---

## 4. Rate Limiting & Abuse Prevention

| Endpoint Group | Rate Limit (Redis Sliding Window) |
|---|---|
| `POST /api/v1/payments/*/orders` | 10 requests / min per `userId`, 30 / min per IP |
| `POST /api/v1/payments/*/verify` | 15 requests / min per `userId` |
| `POST /api/v1/payments/nepal/:id/reconcile` | 1 request / 10 sec per `orderId` |
| `POST /api/v1/iap/*/verify` | 10 requests / min per `userId` |
| `POST /api/v1/admin/payments/*/refund` | 20 requests / min per admin + mandatory RBAC (`SUPER_ADMIN` / `FINANCE_ADMIN`) |

---

## 5. Auditability & PCI/Privacy Alignment

- Every payment state change emits an immutable `audit_logs` record containing `actor_id`, `actor_role`, `action`, `resource_type`, `resource_id`, `ip_hash`, `correlation_id`, and `created_at`.
- Raw webhook payloads (with PII fields masked/tokenized if unnecessary) are retained for dispute investigation per [DATA_PRIVACY_AND_RETENTION.md](./DATA_PRIVACY_AND_RETENTION.md), encrypted at rest via PostgreSQL storage encryption and restricted to `FINANCE_ADMIN` / `SUPER_ADMIN` debug access.
- Because Zoomle Fly has **no cash wallet**, there are zero stored payment instruments (no saved card vaults, no UPI mandates stored outside gateway tokenization) managed directly by Zoomle Fly servers.
