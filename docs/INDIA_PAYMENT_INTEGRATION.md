# India Payment Integration (`INR`)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Zoomle Fly Revised Quotation (`₹3,80,000`, 10 Dec 2026) — India Payment Gateway (`INR`)  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/api`, `apps/worker`, `packages/providers`), `Zoomle-Fly-Web` (`apps/customer-web`, `apps/advertiser-dashboard`, `apps/super-admin`)

---

## 1. Purpose & Scope Boundaries

This document defines the server-authoritative integration architecture for processing **Indian Rupee (`INR`)** payments in Zoomle Fly using **Razorpay** (primary) and **Cashfree** (secondary/configurable adapter behind a unified provider interface).

### 1.1 Supported Payment Use Cases
1. **Customer Web & Eligible Direct Subscription Purchases**: Premium Monthly (`INR`) and Premium Yearly (`INR`) plans initiated from `apps/customer-web`.
   - *Store Compliance Boundary*: On iOS (`Zoomle-Fly-Mobile`) and Android (`Zoomle-Fly-Mobile`), digital subscription purchases inside the native app MUST use Apple StoreKit 2 and Google Play Billing respectively (see [GOOGLE_PLAY_BILLING_INTEGRATION.md](./GOOGLE_PLAY_BILLING_INTEGRATION.md), [APPLE_STOREKIT_INTEGRATION.md](./APPLE_STOREKIT_INTEGRATION.md), and [STORE_POLICY_READINESS.md](./STORE_POLICY_READINESS.md)). India gateway checkouts are strictly for `apps/customer-web` and approved advertiser invoices.
2. **Custom Advertising Campaign Payments**: Manual campaign invoice settlement by Indian advertisers via `apps/advertiser-dashboard` or Super Admin payment link generation in `apps/super-admin`.

### 1.2 Explicit Exclusions
- **No Internal Cash Wallet or Payouts**: Zoomle Fly does **not** maintain transferable cash balances, creator payouts, or user withdrawal flows (`CR01–CR04` out of scope).
- **Strict Currency Isolation**: India gateway transactions MUST exclusively record `currency = 'INR'` with integer minor-unit amounts (`paise`, `1 INR = 100 paise`). Never mix `INR` and `NPR` totals in queries, dashboards, or ledger rollups.

---

## 2. Provider Architecture (`packages/providers`)

Zoomle Fly abstracts regional payment gateways behind an internal `PaymentGatewayAdapter` contract inside `Zoomle-Fly-Backend/packages/providers/payments/`:

```typescript
export type SupportedCurrency = 'INR' | 'NPR';

export interface CreateOrderInput {
  internalOrderId: string;       // UUIDv7 from payment_orders.id
  idempotencyKey: string;        // Client/request Idempotency-Key
  amountMinor: bigint;           // Paise (INR * 100), strictly > 0
  currency: 'INR';
  purpose: 'SUBSCRIPTION' | 'AD_CAMPAIGN_INVOICE';
  customer: {
    userId: string;
    email?: string;
    phone?: string;
    name?: string;
  };
  metadata: Record<string, string>;
}

export interface CreateOrderResult {
  provider: 'RAZORPAY' | 'CASHFREE';
  providerOrderId: string;
  checkoutSessionToken?: string; // Cashfree payment_session_id or Razorpay order_id
  amountMinor: bigint;
  currency: 'INR';
  expiresAt: Date;
}
```

### 2.1 Primary Gateway: Razorpay (Orders + Standard Checkout + Webhooks)
- **Authentication**: HTTP Basic Auth (`RAZORPAY_KEY_ID` : `RAZORPAY_KEY_SECRET`), stored strictly server-side; only `RAZORPAY_KEY_ID` (public key ID) may be returned in checkout initialization payloads.
- **Supported Methods**: UPI (Intent / Collect / QR), Cards (Visa, Mastercard, RuPay), Netbanking, Indian Wallets.
- **Amount Format**: Integer paise (`amount: Number(amountMinor)`).
- **Capture Mode**: Automatic capture (`payment_capture: 1`) for one-time invoices, or explicit server-side capture validation with fallback reconciliation job.

### 2.2 Secondary / Failover Adapter: Cashfree Payment Gateway (v2023-08-01+)
- **Authentication**: `x-client-id` (`CASHFREE_APP_ID`), `x-client-secret` (`CASHFREE_SECRET_KEY`), `x-api-version: 2023-08-01`.
- **Amount Format**: Cashfree expects decimal rupees (`order_amount: Number(amountMinor) / 100`, formatted to 2 decimal places) with `order_currency: "INR"`. Conversion from `BIGINT` paise occurs solely at the adapter serialization boundary using integer division/modulo to avoid IEEE-754 floating-point drift.
- **Checkout Flow**: Backend creates Cashfree order, receives `payment_session_id`, and returns session token to `Zoomle-Fly-Web`.

---

## 3. End-to-End Checkout & Verification Sequence

```
Customer Web / Advertiser Dashboard       Zoomle-Fly-Backend (NestJS API)          Razorpay / Cashfree
             |                                       |                                     |
  1. POST /api/v1/payments/india/orders              |                                     |
     Header: Idempotency-Key: <uuid>                 |                                     |
     Body: { planId | invoiceId, provider } -------->|                                     |
             |                            2. Resolve authoritative price                   |
             |                               from DB (never trust client price)            |
             |                            3. INSERT payment_orders (PENDING)               |
             |                            4. Create Provider Order ----------------------->|
             |                                                                             |
             |<-- 5. Return { orderId, providerOrderId, publicKey/sessionId, amountMinor } |
             |                                                                             |
  6. User completes UPI/Card checkout ---------------------------------------------------->|
             |                                                                             |
  7. Redirect / Callback / Checkout Handler          |                                     |
     POST /api/v1/payments/india/verify ------------>|                                     |
     Body: { orderId, providerPaymentId, sig }       |                                     |
             |                            8. Verify HMAC signature +                       |
             |                               Server-to-Server Fetch Payment Status ------->|
             |                            9. Execute Atomic Ledger + Entitlement Tx        |
             |<-- 10. 200 OK { status: 'CAPTURED', entitlement }                           |
             |                                                                             |
             |                           11. Async Webhook (payment.captured / PAID) <-----|
             |                               Verify Webhook HMAC-SHA256                    |
             |                               Idempotent upsert (no double-credit!)         |
```

### 3.1 Server-Authoritative Pricing Enforcement
- Client requests MUST pass only the target resource identifier (`planId` or `adInvoiceId`) and optional coupon/promo code (if enabled), **never** an amount or currency override.
- Backend computes `amountMinor` directly from `subscription_plans.price_minor` (where `currency = 'INR'`) or `custom_ad_invoices.amount_minor` (`currency = 'INR'`).

---

## 4. Webhook Handling & Signature Verification

### 4.1 Endpoints
- Razorpay Webhook: `POST /api/v1/webhooks/payments/razorpay`
- Cashfree Webhook: `POST /api/v1/webhooks/payments/cashfree`

### 4.2 Raw Body Verification Rules
1. NestJS MUST retain the raw `Buffer` body (`rawBody: true`) on webhook routes before JSON parsing.
2. **Razorpay**:
   - Header: `x-razorpay-signature`
   - Secret: `RAZORPAY_WEBHOOK_SECRET` (distinct from `RAZORPAY_KEY_SECRET`)
   - Compute `HMAC-SHA256(rawBodyBuffer, RAZORPAY_WEBHOOK_SECRET)` as hex and compare with `crypto.timingSafeEqual`.
   - Deduplicate using `x-razorpay-event-id` persisted in `payment_webhook_events(provider, event_id)` with a `UNIQUE` constraint.
3. **Cashfree**:
   - Headers: `x-webhook-signature`, `x-webhook-timestamp`
   - Signed payload: `${timestamp}${rawBodyUtf8}`
   - Compute `HMAC-SHA256(signedPayload, CASHFREE_SECRET_KEY)` encoded in **Base64** and compare with `crypto.timingSafeEqual`.
   - Reject timestamps skewed by more than ±5 minutes (`300s`) if replay protection is enabled, while preserving idempotency key tracking.

### 4.3 Supported Webhook Events
| Gateway | Event | Backend State Transition |
|---|---|---|
| Razorpay | `payment.authorized` | Record attempt `AUTHORIZED` (do not grant entitlement yet) |
| Razorpay | `payment.captured` / `order.paid` | Mark `payment_orders` `PAID`, post double-entry ledger, activate subscription or mark ad invoice paid |
| Razorpay | `payment.failed` | Mark attempt `FAILED` with gateway error code/description (no PII leaked) |
| Razorpay | `refund.processed` | Post reversal ledger entry, revoke/downgrade linked entitlement |
| Cashfree | `PAYMENT_SUCCESS_WEBHOOK` | Verify `order_amount` and `order_currency === 'INR'`, mark `PAID`, post ledger & grant entitlement |
| Cashfree | `PAYMENT_FAILED_WEBHOOK` | Mark attempt `FAILED` |
| Cashfree | `REFUND_STATUS_WEBHOOK` | On `SUCCESS`, post refund ledger entry and revoke entitlement |

---

## 5. Reconciliation, Timeouts & Refunds

1. **Pending Order Sweeper (BullMQ Scheduled Job)**:
   - Runs every 5 minutes for `payment_orders` in `PENDING` / `PROCESSING` older than 5 minutes (and under 48 hours) where no final webhook arrived.
   - Polls Razorpay `GET /v1/orders/{order_id}/payments` or Cashfree `GET /pg/orders/{order_id}/payments`.
   - If provider reports `captured` / `SUCCESS`, triggers the exact same idempotent settlement service used by webhooks.
   - Marks orders older than 24 hours with no payment as `EXPIRED`.
2. **Refund Initiation (`apps/super-admin`)**:
   - Only `SUPER_ADMIN` or `FINANCE_ADMIN` may initiate refunds via `POST /api/v1/admin/payments/india/:orderId/refund`.
   - Full or partial refunds require an `Idempotency-Key` and mandatory audit reason; partial refunds are disallowed for subscription plan activations unless explicitly paired with immediate subscription revocation.
3. **GST & Tax Metadata**:
   - Store `tax_breakdown_json` (e.g., CGST/SGST/IGST rate metadata if configured by client accounting) on `payment_orders` and `financial_ledger_entries` without altering minor-unit arithmetic integrity.

---

## 6. Database Entities & Indexing

- `payment_orders`: `id (UUIDv7)`, `user_id`, `gateway ('RAZORPAY' | 'CASHFREE')`, `gateway_order_id (UNIQUE per gateway)`, `currency ('INR')`, `amount_minor (BIGINT)`, `status`, `purpose`, `reference_id`, `idempotency_key (UNIQUE scoped)`, `created_at`, `expires_at`.
- `payment_transactions`: `id`, `order_id (FK)`, `gateway_payment_id (UNIQUE per gateway)`, `method` (`upi`, `card`, `netbanking`, `wallet`), `status`, `raw_status`, `captured_at`.
- `payment_webhook_events`: `id`, `gateway`, `event_id`, `event_type`, `signature_valid (BOOLEAN)`, `payload_hash (SHA-256)`, `processed_at`, `processing_error`.

---

## 7. Failure Modes & Operational Safeguards

| Failure Scenario | Mitigation |
|---|---|
| Client closes browser after UPI approval before `/verify` runs | Webhook `payment.captured` + 5-min BullMQ reconciliation job both settle the order idempotently |
| Duplicate webhook + synchronous `/verify` race | PostgreSQL `SELECT ... FOR UPDATE` on `payment_orders.id` + `UNIQUE(gateway, gateway_payment_id)` guarantees exactly-once ledger posting and entitlement grant |
| Provider returns unexpected currency (`!= 'INR'`) or lesser amount | Reject settlement immediately, raise `P1` alert (`CURRENCY_OR_AMOUNT_MISMATCH`), keep order in `DISPUTED_REVIEW` |
| Gateway outage (Razorpay down) | Super Admin feature flag (`india_primary_gateway`) switches new orders to Cashfree without touching existing pending Razorpay orders |
