# Nepal Payment Integration (`NPR`)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Zoomle Fly Revised Quotation (`₹3,80,000`, 10 Dec 2026) — Nepal Payment Gateway (`NPR`)  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/api`, `apps/worker`, `packages/providers`), `Zoomle-Fly-Web` (`apps/customer-web`, `apps/advertiser-dashboard`, `apps/super-admin`)

---

## 1. Purpose & Scope Boundaries

This document defines the server-authoritative integration architecture for processing **Nepalese Rupee (`NPR`)** payments in Zoomle Fly using **eSewa (ePay v2)** and **Khalti (KPG-2 / ePayment v2)**.

### 1.1 Supported Payment Use Cases
1. **Customer Web & Eligible Direct Subscription Purchases (`NPR`)**: Premium Monthly (`NPR`) and Premium Yearly (`NPR`) plans on `apps/customer-web`.
   - *Store Policy Boundary*: Native Android (`Zoomle-Fly-Mobile`) and iOS (`Zoomle-Fly-Mobile`) in-app digital subscription purchases MUST use Google Play Billing and Apple StoreKit 2 respectively. Nepal gateways are used on `apps/customer-web` and for Advertiser Dashboard campaign invoice payments.
2. **Custom Advertising Campaign Payments (`NPR`)**: Manual campaign invoice settlement by Nepal-based advertisers (including client Mr. Lokesh Rawal's domestic advertiser base) via `apps/advertiser-dashboard`.

### 1.2 Explicit Exclusions & Currency Rule
- **No Cash Wallet / Withdrawals**: Zoomle Fly has no internal cash wallet, balance transfers, or payout rails.
- **Strict `NPR` vs `INR` Separation**: All Nepal gateway orders MUST enforce `currency = 'NPR'` and store amounts as integer minor units (`paisa`, `BIGINT`, `1 NPR = 100 paisa`). `NPR` totals are NEVER summed with `INR` totals in APIs, ledger aggregations, or Admin/Advertiser reports.

---

## 2. Provider Architecture (`packages/providers/payments/nepal/`)

### 2.1 eSewa (ePay v2)
- **Protocol**: Form POST initiation to eSewa ePay v2 endpoint (`ESEWA_BASE_URL/api/epay/main/v2/form`) + Server-to-Server Transaction Status Verification (`ESEWA_STATUS_URL/api/epay/transaction/status/`).
- **Amount Format**: Decimal rupees string (e.g., `"1000.00"` or `"1000"`), converted cleanly from `BIGINT` paisa (`amountMinor`).
- **HMAC-SHA256 Request Signature**:
  - `signed_field_names`: `"total_amount,transaction_uuid,product_code"`
  - Input string: `total_amount=${totalAmount},transaction_uuid=${transactionUuid},product_code=${ESEWA_PRODUCT_CODE}`
  - Signature: Base64-encoded `HMAC-SHA256(input, ESEWA_SECRET_KEY)`.
- **Callback & Verification**:
  - eSewa redirects the browser back to `success_url` with `?data=<base64_json>` or `failure_url`.
  - **Never trust the Base64 `data` payload alone**, even after verifying its embedded HMAC signature!
  - Backend MUST:
    1. Decode Base64 `data` JSON (`transaction_code`, `status`, `total_amount`, `transaction_uuid`, `product_code`, `signed_field_names`, `signature`).
    2. Verify the response HMAC-SHA256 signature using `crypto.timingSafeEqual` over the exact `signed_field_names` order.
    3. Execute a mandatory server-to-server `GET` status check to eSewa's Transaction Status API with `product_code`, `total_amount`, and `transaction_uuid`.
    4. Confirm `status === 'COMPLETE'` and `total_amount` matches `payment_orders.amount_minor` exactly before settling.

### 2.2 Khalti (ePayment v2 / KPG-2)
- **Protocol**: Server-to-server `POST /api/v2/epayment/initiate/` using `Authorization: Key ${KHALTI_SECRET_KEY}`, returning `pidx` and `payment_url`.
- **Amount Format**: Integer **paisa** (`amount: Number(amountMinor)`, where `100` paisa = `NPR 1`). Minimum transaction amount enforced per Khalti gateway policy (typically `1000` paisa = NPR 10).
- **Callback & Verification**:
  - User completes payment on Khalti and is redirected to `return_url` with query params (`pidx`, `transaction_id`, `tidx`, `amount`, `mobile`, `purchase_order_id`, `status`).
  - **Never trust redirect query parameters directly.**
  - Backend MUST call server-to-server `POST /api/v2/epayment/lookup/` with `{ pidx }` using `Authorization: Key ${KHALTI_SECRET_KEY}`.
  - Settle ONLY when the lookup API returns `status === 'Completed'` AND `total_amount === Number(payment_orders.amount_minor)` AND `pidx` matches the persisted `payment_orders.gateway_order_id`.

---

## 3. End-to-End Checkout Flow (eSewa & Khalti)

```
Customer Web / Advertiser Dashboard       Zoomle-Fly-Backend (NestJS API)          eSewa v2 / Khalti v2
             |                                       |                                     |
  1. POST /api/v1/payments/nepal/orders              |                                     |
     Header: Idempotency-Key: <uuid>                 |                                     |
     Body: { planId | invoiceId, gateway } --------->|                                     |
             |                            2. Lookup authoritative NPR price                |
             |                            3. INSERT payment_orders (PENDING, NPR)          |
             |                            4. Sign eSewa form OR call Khalti /initiate/ --->|
             |<-- 5. Return { orderId, redirectUrl | formParams }                          |
             |                                                                             |
  6. Browser redirects / posts to eSewa or Khalti ---------------------------------------->|
             |                                                                             |
  7. Gateway redirects back to /payments/nepal/callback?orderId=...                        |
     Web invokes POST /api/v1/payments/nepal/verify                                        |
     Body: { orderId, pidx | esewaDataBase64 } ----->|                                     |
             |                            8. Lock order row (FOR UPDATE)                   |
             |                            9. Server-to-server status/lookup API ---------->|
             |                           10. Verify status=COMPLETE/Completed + amount     |
             |                           11. Post Ledger (NPR) + Activate Entitlement      |
             |<-- 12. 200 OK { status: 'PAID', entitlement }                               |
```

---

## 4. Concurrency, Reconciliation & Failure Recovery

### 4.1 Dropped Redirect Recovery (Critical for Nepal Gateways)
In Nepal mobile-data and wallet flows, users frequently complete payment in the eSewa/Khalti app or browser tab and lose connectivity before returning to `Zoomle-Fly-Web`'s `return_url`/`success_url`.
- **Reconciliation Worker (BullMQ)**:
  - Queries `payment_orders` where `currency = 'NPR'` and `status IN ('PENDING', 'PROCESSING')` and `created_at` is between 2 minutes and 48 hours old.
  - Polls Khalti `/epayment/lookup/` (by `pidx`) or eSewa `/api/epay/transaction/status/` (by `transaction_uuid` + `total_amount`).
  - If `Completed` / `COMPLETE`, executes the idempotent settlement service immediately.
  - Also exposes a "Check Payment Status" action in `apps/customer-web` and `apps/advertiser-dashboard` (`POST /api/v1/payments/nepal/:orderId/reconcile`, rate-limited to 1 req / 10s per order) so users can manually re-trigger verification without re-paying.

### 4.2 Idempotency & Duplicate Prevention
- `payment_orders.gateway_order_id` (`transaction_uuid` for eSewa, `pidx` for Khalti) has a `UNIQUE(gateway, gateway_order_id)` index.
- Settlement runs inside a PostgreSQL transaction acquiring `SELECT ... FOR UPDATE` on `payment_orders`.
- If status is already `PAID`, the endpoint returns HTTP `200 OK` with the existing settlement state and writes **zero** new ledger entries.

### 4.3 Refunds & Cancellations
- Khalti and eSewa refund APIs vary by merchant onboarding tier; therefore, `Zoomle-Fly-Backend` supports:
  1. Automated Khalti refund API call if enabled for merchant account, OR
  2. Manual Refund Reconciliation workflow in `apps/super-admin` where `FINANCE_ADMIN` / `SUPER_ADMIN` records verified bank/merchant portal refund reference IDs, posting a compensating `NPR` `REFUND` ledger entry and revoking the linked subscription/invoice entitlement atomically.

---

## 5. Security Controls Specific to Nepal Gateways

1. **Zero Secret Exposure**: `ESEWA_SECRET_KEY` and `KHALTI_SECRET_KEY` never leave `Zoomle-Fly-Backend`. eSewa form signatures are computed exclusively on the backend and returned as opaque signed parameters for the HTML form POST.
2. **Strict Host Validation**: Sandbox vs Production base URLs (`rc-epay.esewa.com.np` vs `epay.esewa.com.np`; `a.khalti.com` vs `khalti.com`) are selected strictly via validated server environment config (`NODE_ENV` / `NEPAL_GATEWAY_ENV`), never accepted from client payloads.
3. **Amount Tampering Detection**: Any mismatch between `payment_orders.amount_minor` and the provider's verified `total_amount` transitions the order to `AMOUNT_MISMATCH_HOLD`, blocks entitlement activation, and emits a high-severity security audit log.
4. **Input Sanitization**: `transaction_uuid` MUST be generated by the server using cryptographically random UUIDv4/v7 strings (`[a-zA-Z0-9-]+`), never user-supplied text.
