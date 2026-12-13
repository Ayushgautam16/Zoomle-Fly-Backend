# Zoomle Fly — Payment Provider Comparison (India `INR` & Nepal `NPR`)

> **Document Status**: Phase 1 Engineering, Compliance & Integration Comparison  
> **Scope Alignment**: Revised ₹3,80,000 Quotation (`10 Dec 2026`) — Web Consumer Subscriptions (`apps/customer-web`) & Custom Advertising Invoices (`apps/advertiser-dashboard` / `apps/super-admin`).  
> **App Store Compliance Boundary**: Digital subscriptions inside `Zoomle-Fly-Mobile` MUST use **Google Play Billing v9.1+** (Android) and **Apple StoreKit 2** (iOS), never these web gateways.

---

## 1. Executive Eligibility & Regulatory Summary (India vs. Nepal)

Because Zoomle Fly serves both **India (`INR`)** and **Nepal (`NPR`)** — with client leadership based in Nepal (Mr. Lokesh Rawal) and target audiences across both countries — gateway selection is governed first by **jurisdictional merchant eligibility**, not merely API ergonomics:

1. **Can a Nepal-registered entity directly onboard onto Razorpay or Cashfree for `INR` collection?**
   - **No (Not directly without an Indian entity/bank account).** Both **Razorpay** and **Cashfree** are regulated by the **Reserve Bank of India (RBI)** as Payment Aggregators. Standard domestic `INR` merchant onboarding (supporting domestic UPI, RuPay, Indian Netbanking, and INR settlement) requires an **Indian-registered legal entity** (Proprietorship, Partnership, LLP, or Pvt. Ltd.), **Indian PAN**, **Indian current bank account**, and applicable **GSTIN / business registration**.
   - **Operational Implication**: To activate live `INR` collections via Razorpay or Cashfree, the client must onboard using an **Indian partner/subsidiary entity** (or approved Indian merchant account). Until Indian entity KYC completes, Zoomle Fly keeps Razorpay/Cashfree running in **Sandbox Test Mode** behind feature flags while Nepal `NPR` rails operate natively via eSewa/Khalti.
2. **Can an Indian entity directly onboard onto eSewa or Khalti for `NPR` collection?**
   - **No.** **eSewa** and **Khalti** are licensed Payment Service Providers (PSPs) regulated by **Nepal Rastra Bank (NRB)**. Domestic `NPR` merchant onboarding requires a **Nepal-registered business/entity** (Company Registrar / PAN / VAT registration) and a **Nepalese `NPR` commercial bank account**.
3. **Architectural Consequence (`ADR-005`)**:
   - `INR` and `NPR` are **strictly separated** end-to-end (`currency` column, separate clearing accounts in `ledger_accounts`, `BIGINT` minor units `paise`/`paisa`, and separate settlement tabs in `apps/super-admin`).

---

## 2. Comprehensive 12-Dimension Comparison Matrix

| Dimension | **Razorpay** (India Primary) | **Cashfree** (India Secondary/Failover) | **eSewa (ePay v2)** (Nepal Primary Wallet) | **Khalti (ePayment v2 / KPG-2)** (Nepal Primary API) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Nepal-Based Merchant Eligibility** | **Not eligible directly** for domestic `INR` PA accounts without Indian entity/bank | **Not eligible directly** for domestic `INR` PA accounts without Indian entity/bank | **Fully eligible** (built for Nepal domestic merchants under NRB) | **Fully eligible** (built for Nepal domestic merchants under NRB) |
| **2. Indian Entity Requirements** | **Mandatory**: Indian PAN, Indian bank account, Indian business proof (CIN/GST/Udyam/Shop Act) | **Mandatory**: Indian PAN, Indian bank account, Indian business proof (CIN/GST/MSME) | Not applicable (requires **Nepal** business registration + Nepal PAN/VAT + Nepal bank) | Not applicable (requires **Nepal** business registration + Nepal PAN/VAT + Nepal bank) |
| **3. Supported Currencies** | **`INR`** primary (International USD/multi-currency requires separate export/cross-border approval) | **`INR`** primary (cross-border requires separate approval) | **`NPR`** strictly | **`NPR`** strictly |
| **4. Minor-Unit API Format** | Integer **paise** (`100` = ₹1.00) — matches Zoomle Fly `BIGINT` directly | Decimal **rupees** (`order_amount: 149.00`) — converted strictly at adapter boundary | Decimal **rupees** string (`"240.00"` / `"240"`) — converted at adapter boundary | Integer **paisa** (`100` = NPR 1.00; min typically `1000` paisa = NPR 10) |
| **5. Settlement Cycle** | `T+2` business days standard (`T+1` / Instant available per merchant tier) to Indian bank | `T+1` to `T+2` business days (Instant Settlement add-on available) to Indian bank | Per merchant contract (typically `T+1` to `T+3` business days or manual/auto bank sweep in Nepal) | Per merchant contract (`T+1` to `T+2` business days to linked Nepalese bank) |
| **6. KYC & Onboarding** | Fully digital online KYC (`1–3` days once Indian docs ready); `$0` setup / `$0` AMC | Fully digital online KYC (`1–3` days once Indian docs ready); `$0` setup / `$0` AMC | Offline/hybrid merchant agreement + docs (`1–2` weeks); **NPR 20,000–25,000** setup + `~NPR 10k–15k/yr` AMC | Hybrid/digital merchant agreement + docs (`3–10` days); **~NPR 0–15,000** setup + plan-dependent AMC |
| **7. UPI / QR / Wallets / Banking** | **UPI** (Intent, Collect, QR), Visa/MC/RuPay Cards, 50+ Netbanking banks, Indian Wallets | **UPI** (Intent, Collect, QR), Visa/MC/RuPay Cards, Netbanking, Indian Wallets | **eSewa Wallet** + linked Nepalese mobile/internet banking & ConnectIPS | **Khalti Wallet**, **eBanking**, **Mobile Banking**, **ConnectIPS**, SCT/Visa/MC domestic cards |
| **8. Webhook Signature Verification** | Async server webhooks (`payment.captured`, `order.paid`, `refund.processed`); `x-razorpay-signature` = Hex `HMAC-SHA256(rawBody, RAZORPAY_WEBHOOK_SECRET)` | Async server webhooks (`PAYMENT_SUCCESS_WEBHOOK`, `REFUND_STATUS_WEBHOOK`); `x-webhook-signature` = Base64 `HMAC-SHA256(ts + rawBody, CASHFREE_SECRET_KEY)` + ±5m timestamp check | **No guaranteed push webhook in standard ePay v2** — uses browser redirect `?data=<base64_json>` containing embedded `HMAC-SHA256` signature | **No guaranteed push webhook in standard ePayment v2** — uses browser redirect to `return_url` with `pidx` + status query params |
| **9. S2S Independent Verification** | **Yes**: `GET /v1/orders/{id}/payments` & `GET /v1/payments/{id}` (HTTP Basic Auth) | **Yes**: `GET /pg/orders/{id}/payments` (`x-client-id` + `x-client-secret`) | **Mandatory**: `GET /api/epay/transaction/status/` (`product_code`, `total_amount`, `transaction_uuid`) -> verify `COMPLETE` | **Mandatory**: `POST /api/v2/epayment/lookup/` (`{ pidx }`, `Authorization: Key ...`) -> verify `Completed` & `total_amount` |
| **10. Refunds Support** | **Full & Partial API Refunds**: `POST /v1/payments/{id}/refund` + `refund.processed` webhook | **Full & Partial API Refunds**: `POST /pg/orders/{id}/refunds` + `REFUND_STATUS_WEBHOOK` | Varies by merchant tier; portal-initiated or tier-enabled refund API (Zoomle supports Super Admin manual refund reconciliation fallback) | Refund API available on merchant approval, else portal-initiated + Super Admin manual ledger reconciliation |
| **11. Auto-Renew / Recurring** | **Yes**: Razorpay Subscriptions API + UPI AutoPay / e-Mandate / Card SI (RBI e-mandate compliant) | **Yes**: Cashfree Subscriptions / AutoPay (UPI AutoPay, e-Mandate, Cards) | **Not standard on ePay v2 checkout** — Zoomle uses explicit term purchases + expiry reminder / manual renew on Web | **Not standard on ePayment v2 checkout** — Zoomle uses explicit term purchases + expiry reminder / manual renew on Web |
| **12. Sandbox & Transaction Fees** | **Sandbox**: Instant self-serve `rzp_test_*` keys.<br>**Fees**: **`2.0%` + `18% GST`** on fee (`2.36%` effective) on domestic UPI/Cards/NB | **Sandbox**: Instant self-serve Test App ID/Secret.<br>**Fees**: **`~1.95%–2.0%` + `18% GST`** (`~2.30%–2.36%` effective) | **Sandbox**: Official UAT (`rc-epay.esewa.com.np`, test `EPAYTEST` credentials).<br>**Fees**: **`~1%–3%` TDR** (negotiated by merchant tier) | **Sandbox**: Official Sandbox (`a.khalti.com` / `dev.khalti.com` test keys & MPIN).<br>**Fees**: **`~1.5%–2.0%` TDR** (varies by instrument/tier) |

---

## 3. Architectural & Operational Implications for Zoomle Fly

### 3.1 Why Mandatory S2S Lookup + BullMQ Sweeper Is Non-Negotiable for Nepal
Unlike Razorpay and Cashfree (which reliably deliver signed server-to-server webhooks even if a user closes their browser tab after UPI approval), **eSewa ePay v2** and **Khalti ePayment v2** primarily notify the merchant via **client browser redirects** (`success_url` / `return_url`).
- On mobile data connections across Nepal, users frequently close the wallet app or lose connectivity right after approving payment, never hitting `Zoomle-Fly-Web`'s callback URL.
- **Zoomle Fly Mitigation**:
  1. Never trust redirect query parameters or eSewa Base64 `data` payloads alone.
  2. Always run S2S verification (`eSewa status` / `Khalti /lookup/`).
  3. Run a **5-minute BullMQ Pending Order Sweeper** polling `PENDING`/`PROCESSING` orders (`2m`–`48h` old) and provide a rate-limited **"Check Payment Status"** button (`POST /api/v1/payments/nepal/:orderId/reconcile`) so users never double-pay.

### 3.2 Subscription Billing Behavior Differences (Web vs. Mobile IAP)
- **Mobile (`Play Billing v9.1+` & `StoreKit 2`)**: Native auto-renewing subscriptions with `GRACE_PERIOD`, `ON_HOLD`, RTDN, and ASSN v2 lifecycle events.
- **Nepal Web (`eSewa` / `Khalti`)**: One-time fixed-term purchases (`30 days` Monthly / `365 days` Yearly) with `auto_renew_enabled = false`, pre-expiry reminder notifications (`SUBSCRIPTION_EXPIRING`), and 1-minute BullMQ expiry sweep.
- **India Web (`Razorpay` / `Cashfree`)**: Launch with clean one-time term checkout (or optional UPI AutoPay / Razorpay Subscriptions enabled once Indian merchant e-mandate approval is completed).

### 3.3 Security Checklist Across All 4 Gateways
1. **Server-Authoritative Pricing**: Client sends only `planId` or `adInvoiceId`; backend reads `BIGINT` `price_inr_minor` or `price_npr_minor` from PostgreSQL.
2. **Constant-Time Signature Checks**: All HMAC comparisons (`x-razorpay-signature`, `x-webhook-signature`, eSewa response signature) use `crypto.timingSafeEqual` over exact raw buffers/strings.
3. **Exact Amount & Currency Match Guard**: Any discrepancy between `payment_orders.amount_minor` / `currency` and the gateway's S2S response immediately halts settlement and flags `AMOUNT_MISMATCH_HOLD` for `FINANCE_ADMIN` review.
4. **Atomic Idempotent Settlement**: `SELECT ... FOR UPDATE` on `payment_orders` + `UNIQUE(gateway, gateway_order_id)` guarantees synchronous `/verify`, async webhooks, and the BullMQ sweeper never post duplicate ledger journals.
