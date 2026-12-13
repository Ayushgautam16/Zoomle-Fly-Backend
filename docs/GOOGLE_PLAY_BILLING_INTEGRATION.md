# Google Play Billing Integration (`Play Billing v9.1+` & `expo-iap`)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Android In-App Subscriptions (`Premium Monthly`, `Premium Yearly`) via Google Play Console  
> **Applies To**: `Zoomle-Fly-Mobile` (Android, Custom Dev Build / EAS, `expo-iap`), `Zoomle-Fly-Backend` (`apps/api`, `apps/worker`)

---

## 1. Platform & Store Compliance Overview

- **Play Console Account**: Client-owned Google Play Developer Account (`$25` one-time registration fee borne by Patkar Infotech per revised ₹3,80,000 quotation).
- **Package Name**: `com.zoomlefly.app` (proposed, pending final registration confirmation).
- **SDK**: `expo-iap` wrapping **Google Play Billing Library v9.1+** (requires Expo Custom Dev Build via EAS; **never** supported in Expo Go).
- **Mandatory Policy Rule**: All digital subscription entitlements unlocked inside the Android mobile app MUST use Google Play Billing (no external Razorpay/eSewa buttons inside Android native checkout flows).

---

## 2. Play Console Product & Base Plan Setup

| Internal Plan Code | Play Subscription ID | Base Plan ID | Billing Period | Offers / Grace |
|---|---|---|---|---|
| `PREMIUM_MONTHLY` | `zoomle_fly_premium` | `monthly-base` | `P1M` | Grace Period enabled (e.g., 3–7 days per Play Console config), Account Hold enabled |
| `PREMIUM_YEARLY` | `zoomle_fly_premium` | `yearly-base` | `P1Y` | Grace Period enabled, Account Hold enabled, Upgrade/Downgrade proration (`CHARGE_PRORATED_PRICE` or `DEFERRED` configured per policy) |

*(Using a single subscription ID `zoomle_fly_premium` with base plans `monthly-base` and `yearly-base` follows modern Play Billing v5+–v9.1+ best practices.)*

---

## 3. End-to-End Purchase & Server Verification Flow

```
Zoomle-Fly-Mobile (Android)               Google Play Billing              Zoomle-Fly-Backend
           |                                       |                                |
 1. POST /api/v1/subscriptions/precheck ------------------------------------------->| (Check no Web/Apple active sub)
 2. requestSubscription(sku, offerToken,           |                                |
    obfuscatedAccountId = sha256(userId)) -------->|                                |
           |                                       |                                |
 3. User completes Play sheet payment <------------|                                |
           |                                       |                                |
 4. Receive Purchase { purchaseToken, productId,   |                                |
    orderId }                                      |                                |
           |                                       |                                |
 5. POST /api/v1/iap/google/verify ------------------------------------------------>|
    Header: Idempotency-Key                        |                                |
    Body: { purchaseToken, productId, basePlanId } |                                |
           |                                       |  6. Google Play Developer API  |
           |                                       |  purchases.subscriptionsv2.get |
           |                                       |<-------------------------------|
           |                                       |  (Returns subscriptionState,   |
           |                                       |   lineItems[], expiryTime,     |
           |                                       |   acknowledgementState)        |
           |                                       |                                |
           |                                       |  7. If ACKNOWLEDGEMENT_PENDING:|
           |                                       |  purchases.subscriptions.ack   |
           |                                       |<-------------------------------|
           |                                       |  8. Atomic DB upsert + Ledger  |
           |<-- 9. 200 OK { entitlement } ------------------------------------------|
           |                                       |                                |
 10. finishTransaction(purchase)                   |                                |
```

### 3.1 Critical Acknowledgement Rule (`3-Day Auto-Refund Guard`)
Google Play automatically cancels and refunds any subscription not acknowledged within **3 days (72 hours)** of purchase.
- **Server-First Acknowledgement**: `Zoomle-Fly-Backend` calls `purchases.subscriptions.acknowledge` **only after** persisting the verified purchase in PostgreSQL and activating the user's `subscription_entitlements`.
- Client calls `finishTransaction` on `expo-iap` only after receiving `200 OK` from `/api/v1/iap/google/verify`.

---

## 4. Real-Time Developer Notifications (RTDN via Google Cloud Pub/Sub)

### 4.1 Transport & Authentication
- Endpoint: `POST /api/v1/webhooks/iap/google-play`
- Google Cloud Pub/Sub push subscription delivers Base64-encoded `SubscriptionNotification` JSON with an **OIDC Bearer JWT** signed by a configured Google service account.
- **Verification**:
  1. Verify the `Authorization: Bearer <token>` OIDC JWT signature against Google's JWKS, verifying `aud` matches the exact backend webhook URL, `iss` matches `https://accounts.google.com`, and `email_verified === true` matching the configured Pub/Sub push invoker service account.
  2. Never accept unauthenticated Pub/Sub push payloads.

### 4.2 Supported RTDN Notification Types (`notificationType`)
| Code | Event | Backend Action |
|---|---|---|
| `1` | `SUBSCRIPTION_RECOVERED` | Fetch `subscriptionsv2.get` -> update `status = ACTIVE`, extend `current_period_end`, post renewal ledger if new `orderId` |
| `2` | `SUBSCRIPTION_RENEWED` | Fetch `subscriptionsv2.get` -> extend `current_period_end`, post `IAP_RENEWAL` ledger entry |
| `3` | `SUBSCRIPTION_CANCELED` | Fetch `subscriptionsv2.get` -> set `auto_renew_enabled = false`, keep `ACTIVE` until `current_period_end` |
| `4` | `SUBSCRIPTION_PURCHASED` | Fetch `subscriptionsv2.get` -> idempotent activation (handles edge case where client crashed before calling `/verify`) |
| `5` | `SUBSCRIPTION_ON_HOLD` | Set `status = ON_HOLD`, revoke Premium access immediately |
| `6` | `SUBSCRIPTION_IN_GRACE_PERIOD` | Set `status = GRACE_PERIOD`, preserve Premium access until grace expiry |
| `7` | `SUBSCRIPTION_RESTARTED` | Set `status = ACTIVE`, `auto_renew_enabled = true` |
| `10` | `SUBSCRIPTION_PAUSED` | Set `status = PAUSED` (`ON_HOLD` in entitlement projection), suspend access |
| `12` | `SUBSCRIPTION_REVOKED` | Set `status = REVOKED`, immediately revoke Premium access, post `IAP_REFUND_REVOCATION` ledger entry |
| `13` | `SUBSCRIPTION_EXPIRED` | Set `status = EXPIRED`, remove Premium entitlement |

### 4.3 Note on `testNotification` & `voidedPurchaseNotification`
- `testNotification` logs receipt and returns HTTP `200 OK`.
- `voidedPurchaseNotification` triggers revocation + fraud audit flag.
- Periodically, a BullMQ job also polls Google Play **Voided Purchases API** (`purchases.voidedpurchases.list`) daily to catch any missed chargebacks/refunds.

---

## 5. Purchase Token Ownership & Restore Purchases

- `purchaseToken` is SHA-256 hashed (`purchase_token_hash`) and stored with a `UNIQUE` index on `iap_transactions`.
- `obfuscatedExternalAccountId` is set to a salted/hashed representation of `userId` at purchase time so RTDN events for headless purchases (`SUBSCRIPTION_PURCHASED`) can still map back to the originating `user_id` if the client disconnected before calling `/verify`.
- **Restore Purchases Flow**:
  - When a user taps "Restore Purchases" on Android (`expo-iap` `getAvailablePurchases()`), the app submits active `purchaseToken`s to `POST /api/v1/iap/google/restore`.
  - Backend verifies via `subscriptionsv2.get`. If the token belongs to the same `user_id`, entitlement is synced. If the token is already bound to a *different* `user_id`, backend rejects cross-account hijacking (`409 PURCHASE_OWNED_BY_ANOTHER_ACCOUNT`) unless the previous account is deleted.
