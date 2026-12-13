# Financial Ledger Design

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Immutable Double-Entry Accounting for Subscriptions, Custom Ads, Refunds & Reconciliation  
> **Applies To**: `Zoomle-Fly-Backend` (`packages/database`, `apps/api`, `apps/worker`), `Zoomle-Fly-Web` (`apps/super-admin`, `apps/advertiser-dashboard`)

---

## 1. Architectural Mandate

Zoomle Fly's financial subsystem tracks real-money inflows (Subscriptions via India/Nepal gateways, Google Play Billing, Apple StoreKit 2, and Custom Advertiser Campaign invoices) and outflows (Refunds, Chargebacks, Store Fees where reported).

### 1.1 Non-Negotiable Rules
1. **Immutable Append-Only Ledger**: Ledger rows (`ledger_journals` and `ledger_entries`) are **never** `UPDATE`d or `DELETE`d after posting. Corrections, refunds, and chargebacks MUST be recorded as new compensating journal entries.
2. **Double-Entry Balance Invariant**: Within every `ledger_journal` and for a single `currency`, the sum of `DEBIT` entries MUST equal the sum of `CREDIT` entries (`SUM(debit_minor) - SUM(credit_minor) = 0`).
3. **Strict Multi-Currency Isolation (`INR` vs `NPR` vs Store Currencies)**:
   - A single `ledger_journal` MUST have a single `currency` (`CHAR(3)`, e.g., `'INR'`, `'NPR'`, or store settlement currency `'USD'` if applicable).
   - **Never** add `INR` and `NPR` amounts together in SQL queries, TypeScript services, or UI dashboards. Every balance and revenue report MUST group by `currency` (`GROUP BY currency`).
4. **Integer Minor Units Only**: All monetary columns use `BIGINT` representing minor units (`paise` for `INR` and `NPR`, `cents` for `USD`). Floating-point (`FLOAT`, `DOUBLE`, JS `number` decimals) is forbidden in ledger calculations.
5. **No Cash Wallet / No User Payouts**: There are **no** user withdrawable wallet accounts, creator payout liabilities, or peer-to-peer wallet transfers (`CR01–CR04` excluded).

---

## 2. Chart of Accounts (`ledger_accounts`)

Accounts are provisioned per `currency` (`INR`, `NPR`, and optional store currencies for Play/StoreKit gross tracking):

| Account Code | Account Name | Type | Normal Balance | Purpose |
|---|---|---|---|---|
| `1010-{CCY}` | Gateway Clearing — Razorpay | ASSET | DEBIT | Cash pending settlement from Razorpay (`INR`) |
| `1011-{CCY}` | Gateway Clearing — Cashfree | ASSET | DEBIT | Cash pending settlement from Cashfree (`INR`) |
| `1020-{CCY}` | Gateway Clearing — eSewa | ASSET | DEBIT | Cash pending settlement from eSewa (`NPR`) |
| `1021-{CCY}` | Gateway Clearing — Khalti | ASSET | DEBIT | Cash pending settlement from Khalti (`NPR`) |
| `1030-{CCY}` | App Store Clearing — Google Play | ASSET | DEBIT | Verified Play Billing subscription proceeds |
| `1031-{CCY}` | App Store Clearing — Apple StoreKit | ASSET | DEBIT | Verified Apple IAP subscription proceeds |
| `2010-{CCY}` | Deferred Subscription Revenue | LIABILITY | CREDIT | Unearned subscription value (optional recognition schedule) |
| `4010-{CCY}` | Subscription Revenue — Premium | REVENUE | CREDIT | Earned / recognized Premium subscription revenue |
| `4020-{CCY}` | Custom Advertising Revenue | REVENUE | CREDIT | Custom Ad campaign invoice revenue |
| `4090-{CCY}` | Refunds & Chargebacks Contra-Revenue | CONTRA_REVENUE | DEBIT | Reversal of revenue on refund / dispute |
| `2090-{CCY}` | Tax Payable (GST / VAT Metadata) | LIABILITY | CREDIT | Tax component when tax-split is configured |

*(Note: Google AdMob revenue is **not** recorded as transactional ledger cash per impression; AdMob revenue is synced asynchronously from the official Google AdMob Reporting API into `admob_reporting_snapshots` — see [ADVERTISEMENT_REPORTING.md](./ADVERTISEMENT_REPORTING.md).)*

---

## 3. PostgreSQL Schema & Constraints

```sql
CREATE TYPE ledger_direction AS ENUM ('DEBIT', 'CREDIT');
CREATE TYPE journal_source_type AS ENUM (
  'PAYMENT_CAPTURE',
  'PAYMENT_REFUND',
  'CHARGEBACK',
  'IAP_PURCHASE',
  'IAP_RENEWAL',
  'IAP_REFUND_REVOCATION',
  'AD_INVOICE_PAYMENT',
  'MANUAL_RECONCILIATION_ADJUSTMENT'
);

CREATE TABLE ledger_accounts (
  id UUID PRIMARY KEY,
  code VARCHAR(32) NOT NULL UNIQUE,      -- e.g. '1010-INR', '4010-NPR'
  name VARCHAR(128) NOT NULL,
  account_type VARCHAR(24) NOT NULL,     -- ASSET | LIABILITY | REVENUE | CONTRA_REVENUE
  currency CHAR(3) NOT NULL CHECK (currency IN ('INR', 'NPR', 'USD')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ledger_journals (
  id UUID PRIMARY KEY,
  idempotency_key VARCHAR(128) NOT NULL UNIQUE,
  source_type journal_source_type NOT NULL,
  source_id UUID NOT NULL,               -- e.g. payment_orders.id or iap_transactions.id
  currency CHAR(3) NOT NULL CHECK (currency IN ('INR', 'NPR', 'USD')),
  description TEXT NOT NULL,
  actor_id UUID NULL,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY,
  journal_id UUID NOT NULL REFERENCES ledger_journals(id) ON DELETE RESTRICT,
  account_id UUID NOT NULL REFERENCES ledger_accounts(id) ON DELETE RESTRICT,
  currency CHAR(3) NOT NULL CHECK (currency IN ('INR', 'NPR', 'USD')),
  direction ledger_direction NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ledger_entries_account_currency ON ledger_entries(account_id, currency, created_at);
CREATE INDEX idx_ledger_journals_source ON ledger_journals(source_type, source_id);
```

### 3.1 Deferred Constraint Trigger for Zero-Sum Enforcement
A PostgreSQL `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED` runs at transaction `COMMIT` time to verify:
1. Every `ledger_entries.currency` matches its parent `ledger_journals.currency` and `ledger_accounts.currency`.
2. `SUM(CASE WHEN direction='DEBIT' THEN amount_minor ELSE -amount_minor END) = 0` for the committed `journal_id`.
3. At least 2 entries exist per journal.

If any invariant fails, PostgreSQL rolls back the entire transaction—preventing partial or unbalanced postings even under application bugs.

---

## 4. Standard Posting Templates

### 4.1 Web Subscription Purchase (India Razorpay, `INR 199.00` = `19900` paise)
- `DEBIT` `1010-INR` (Razorpay Clearing): `19900`
- `CREDIT` `4010-INR` (Subscription Revenue — Premium): `19900`

### 4.2 Custom Ad Campaign Invoice Paid via Khalti (`NPR 5,000.00` = `500000` paisa)
- `DEBIT` `1021-NPR` (Khalti Clearing): `500000`
- `CREDIT` `4020-NPR` (Custom Advertising Revenue): `500000`

### 4.3 Full Refund of Razorpay Subscription (`INR 199.00` = `19900` paise)
- `DEBIT` `4090-INR` (Refunds & Chargebacks Contra-Revenue): `19900`
- `CREDIT` `1010-INR` (Razorpay Clearing): `19900`

### 4.4 Google Play / Apple StoreKit IAP Purchase
- Recorded in the store-reported currency (`INR`, `NPR`, or `USD`) using the exact verified transaction ID (`store_transaction_id`) as the `idempotency_key` prefix (`iap:GOOGLE_PLAY:{orderId}`).
- Never fabricated or estimated when store price metadata is unavailable; if store webhook lacks price metadata, store price is fetched from Google Play / App Store Server API or stored as `0` only with `price_unavailable` flag outside revenue summation until synced.

---

## 5. Reconciliation & Reporting Queries

- **Daily Revenue Summary (`Super Admin`)**:
  - Returns separate buckets: `{ inr: { grossMinor, refundsMinor, netMinor }, npr: { grossMinor, refundsMinor, netMinor } }`.
  - Never sums `inr` and `npr` into a combined `totalRevenue`.
- **Nightly Ledger Integrity Check (BullMQ Cron)**:
  - Verifies `SUM(debits) == SUM(credits)` globally per currency.
  - Verifies every `payment_orders` row with `status = 'PAID'` has a matching `ledger_journals` row (`source_id = payment_orders.id`).
  - Emits `P1` alert on any orphaned paid order or unbalanced journal.
