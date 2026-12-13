# Subscription Architecture

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Zoomle Fly Consumer Subscriptions (Free, Premium Monthly, Premium Yearly) across Web, Google Play Billing, and Apple StoreKit 2  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`

---

## 1. Scope & Product Tiers

Zoomle Fly provides a **unified consumer subscription system** with three tiers:

| Tier Code | Plan Name | Billing Cadence | Supported Purchase Channels |
|---|---|---|---|
| `FREE` | Free | None | Default for all users |
| `PREMIUM_MONTHLY` | Premium Monthly | Monthly (auto-renew on IAP; term/renew on Web) | Google Play Billing (Android), Apple StoreKit 2 (iOS), India/Nepal Gateways (Web) |
| `PREMIUM_YEARLY` | Premium Yearly | Yearly (auto-renew on IAP; term/renew on Web) | Google Play Billing (Android), Apple StoreKit 2 (iOS), India/Nepal Gateways (Web) |

### 1.1 Explicit Scope Exclusions
- **No Creator Subscriptions** (`CR01–CR04` excluded).
- **No Local Business Subscriptions** (Local Business Ecosystem excluded).
- **No Internal Wallet Billing**: Subscriptions cannot be paid from an internal cash wallet.

### 1.2 Premium Benefits Matrix
Active `PREMIUM_MONTHLY` or `PREMIUM_YEARLY` entitlements grant:
1. **Zero AdMob Ads**: Suppresses Native Feed ads (indices 5 & 10), Reels Interstitial ads (~210s active timer), Adaptive Top Banners, and eliminates the need for Rewarded Ad-Free Reels unlocks.
2. **Custom Ad Suppression**: Suppresses custom advertiser feed/reels placements for ad-free Premium members (custom ad impressions are not billed/served to Premium users).
3. **Premium Profile Badge & Feature Quotas**: Higher Dalle AI daily message quota and any configured Premium-only learning/profile perks managed via feature config.

---

## 2. Unified Entitlement State Machine

Regardless of whether a user purchased via Google Play, Apple StoreKit 2, Razorpay/Cashfree (`INR`), or eSewa/Khalti (`NPR`), backend feature checks query a single authoritative projection: `subscription_entitlements`.

```
                  [ Purchase Verified / Activated ]
                                  |
                                  v
                            +-----------+
             +------------->|  ACTIVE   |<--------------+
             |              +-----------+               |
             |                    |                     |
   (Payment Recovered)    (Billing Failure)    (Reactivated / Renewed)
             |                    v                     |
             |              +-----------+               |
             +--------------| GRACE_PD  |               |
             |              +-----------+               |
             |                    |                     |
             |         (Grace Period Expired)           |
             |                    v                     |
             |              +-----------+               |
             +--------------| ON_HOLD   |---------------+
                            +-----------+
                                  |
                  (Hold Expired / User Cancelled at Period End / Refunded)
                                  v
                      +-----------------------+
                      | EXPIRED / REVOKED     |
                      +-----------------------+
```

### 2.1 State Definitions & Access Rules
| Status | Access Granted (`isPremium`)? | Description |
|---|---|---|
| `ACTIVE` | **Yes** | Paid and within `current_period_end` (includes cancelled auto-renew still inside paid period). |
| `GRACE_PERIOD` | **Yes** | Store billing retry window (Play/Apple Grace Period); user retains Premium while store retries card. |
| `ON_HOLD` | **No** | Store Account Hold or Paused subscription; access suspended until payment method recovered. |
| `EXPIRED` | **No** | `current_period_end` passed without renewal. |
| `REVOKED` | **No** | Immediate termination due to refund, chargeback, or Super Admin manual revocation. |

---

## 3. Data Model (`packages/database`)

### 3.1 `subscription_plans`
- `id (UUID)`, `code ('FREE' | 'PREMIUM_MONTHLY' | 'PREMIUM_YEARLY')`, `display_name_key` (i18n key for `en`/`hi`/`ne`), `duration_days`, `google_play_product_id`, `google_play_base_plan_id`, `apple_product_id`, `price_inr_minor (BIGINT)`, `price_npr_minor (BIGINT)`, `is_active (BOOLEAN)`.

### 3.2 `user_subscriptions` (Provider-Specific Subscription Records)
- `id (UUIDv7)`
- `user_id (UUID FK -> users.id)`
- `plan_id (UUID FK -> subscription_plans.id)`
- `provider ('GOOGLE_PLAY' | 'APPLE_APP_STORE' | 'RAZORPAY' | 'CASHFREE' | 'ESEWA' | 'KHALTI' | 'ADMIN_GRANT')`
- `external_subscription_id` (Play `purchaseToken` hash / Apple `originalTransactionId` / Web `orderId`)
- `status` (`ACTIVE`, `GRACE_PERIOD`, `ON_HOLD`, `PAUSED`, `EXPIRED`, `REVOKED`)
- `auto_renew_enabled (BOOLEAN)`
- `current_period_start (TIMESTAMPTZ)`
- `current_period_end (TIMESTAMPTZ)`
- `grace_period_end (TIMESTAMPTZ NULL)`
- `canceled_at (TIMESTAMPTZ NULL)`
- `revoked_at (TIMESTAMPTZ NULL)`
- `currency (CHAR(3) NULL)`

### 3.3 `subscription_entitlements` (Fast Authoritative Read Cache / Table)
- `user_id (UUID PK)`
- `tier ('FREE' | 'PREMIUM_MONTHLY' | 'PREMIUM_YEARLY')`
- `status`
- `effective_until (TIMESTAMPTZ NULL)`
- `active_provider`
- `source_subscription_id (UUID FK)`
- `updated_at (TIMESTAMPTZ)`

**Redis Entitlement Cache**:
- Key: `entitlement:sub:{userId}` -> `{ isPremium, tier, effectiveUntil }` (TTL `300s`), **immediately invalidated** on every subscription state mutation (purchase, renewal, revocation, admin override) and emitted via internal event bus so API & Socket.IO sessions reflect changes instantly.

---

## 4. Cross-Platform Conflict Prevention & Resolution

1. **Preventing Accidental Double-Subscription**:
   - Before generating a Web checkout order (`INR`/`NPR`) or initiating an IAP purchase check (`POST /api/v1/subscriptions/precheck`), the backend inspects `subscription_entitlements` for `user_id`.
   - If the user already has an `ACTIVE` or `GRACE_PERIOD` subscription on **another** provider (e.g., active Apple IAP while trying to buy on Web Razorpay), the API returns `409 Conflict (ACTIVE_SUBSCRIPTION_ON_OTHER_PLATFORM)` with `activeProvider` metadata so the UI directs the user to manage their existing subscription rather than double-paying.
2. **Simultaneous Active Records Tie-Breaker**:
   - If an external store restore or edge race ever produces two active `user_subscriptions` rows for one user, `EntitlementResolverService` selects the entitlement with the latest `effective_until` (`ACTIVE` > `GRACE_PERIOD`), while flagging the duplicate in `audit_logs` for Support review.
3. **Ad-Free Reels Reward Override Interaction**:
   - When `subscription_entitlements.isPremium === true`, ad suppression is unconditionally active; existing temporary Ad-Free Reels reward timers are preserved as-is or paused/ignored without granting cash compensation (see [AD_FREE_REELS_ENTITLEMENTS.md](./AD_FREE_REELS_ENTITLEMENTS.md)).

---

## 5. API Surface (`/api/v1/subscriptions/*`)

- `GET /api/v1/subscriptions/plans` — Returns active plans with localized keys and currency-appropriate pricing (`INR` / `NPR` for web, store SKU IDs for mobile).
- `GET /api/v1/subscriptions/me` — Returns current `subscription_entitlements`, `activeProvider`, `autoRenewEnabled`, `currentPeriodEnd`, and manage-subscription deep link (Play Store / Apple Subscriptions / Web Portal).
- `POST /api/v1/subscriptions/precheck` — Checks eligibility before client launches IAP sheet or Web payment order.
- `POST /api/v1/admin/subscriptions/:userId/grant` — Super Admin manual promotional grant/revoke with mandatory audit reason (`ADMIN_GRANT`).

---

## 6. Expiry Sweeper & Lifecycle Jobs (BullMQ)

- **Web / Non-Auto-Renew Expiry Sweeper**: Runs every 1 minute to transition `RAZORPAY` / `CASHFREE` / `ESEWA` / `KHALTI` / `ADMIN_GRANT` subscriptions whose `current_period_end < now()` to `EXPIRED` and refresh `subscription_entitlements`.
- **IAP Grace/Sync Reconciler**: Runs hourly for any IAP subscription in `ACTIVE` or `GRACE_PERIOD` whose `current_period_end < now() - 2 hours` (in case a webhook/RTDN was delayed) and queries Google Play Developer API / App Store Server API for ground-truth status.
