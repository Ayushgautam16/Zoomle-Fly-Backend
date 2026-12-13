# Apple StoreKit 2 Integration (`expo-iap` & App Store Server API)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: iOS In-App Subscriptions (`Premium Monthly`, `Premium Yearly`) via Apple App Store  
> **Applies To**: `Zoomle-Fly-Mobile` (iOS, Custom Dev Build / EAS, `expo-iap`), `Zoomle-Fly-Backend` (`apps/api`, `apps/worker`)

---

## 1. Platform & Store Compliance Overview

- **Apple Developer Account**: Client-owned Apple Developer Program account (`$99` Year-1 fee borne by Patkar Infotech per revised ₹3,80,000 quotation).
- **Bundle Identifier**: `com.zoomlefly.app` (proposed, pending final registration confirmation).
- **SDK**: `expo-iap` configured for **StoreKit 2** (iOS 15+ modern JWS-signed transaction model; legacy StoreKit 1 `/verifyReceipt` is **deprecated by Apple** and MUST NOT be used).
- **App Store Guideline 3.1.1**: All digital subscription upgrades inside the iOS app MUST execute through StoreKit 2 IAP. Do not link out to Web Razorpay/Cashfree/eSewa/Khalti checkouts from inside iOS binary screens.

---

## 2. App Store Connect Subscription Configuration

- **Subscription Group**: `Zoomle Fly Premium`
- **Products**:
  - `com.zoomlefly.premium.monthly` (`PREMIUM_MONTHLY`, 1 Month auto-renewable)
  - `com.zoomlefly.premium.yearly` (`PREMIUM_YEARLY`, 1 Year auto-renewable)
- **Billing Features**: Billing Grace Period enabled, Family Sharing disabled (`false`, single-account entitlement), App Store Server Notifications **Version 2** configured for both Sandbox and Production URLs.

---

## 3. End-to-End Purchase & JWS Verification Flow

```
Zoomle-Fly-Mobile (iOS)                    Apple StoreKit 2               Zoomle-Fly-Backend
           |                                       |                                |
 1. POST /api/v1/subscriptions/precheck ------------------------------------------->|
 2. requestSubscription(sku,                       |                                |
    appAccountToken = user.iapAppAccountUuid) ---->|                                |
           |                                       |                                |
 3. User confirms Face ID / Touch ID / Apple Pay <-|                                |
           |                                       |                                |
 4. Receive StoreKit 2 Transaction                 |                                |
    (jwsRepresentation / transactionId)            |                                |
           |                                       |                                |
 5. POST /api/v1/iap/apple/verify ------------------------------------------------->|
    Header: Idempotency-Key                        |                                |
    Body: { transactionId, signedTransactionInfo } |                                |
           |                                       | 6. Verify JWS x5c cert chain     |
           |                                       |    against Apple Root CA - G3    |
           |                                       |    OR call App Store Server API  |
           |                                       |    GET /inApps/v1/transactions/  |
           |                                       |<-------------------------------|
           |                                       | 7. Verify bundleId, environment, |
           |                                       |    appAccountToken, productId,   |
           |                                       |    revocationDate === null       |
           |                                       | 8. Atomic DB upsert + Ledger     |
           |<-- 9. 200 OK { entitlement } ------------------------------------------|
           |                                       |                                |
 10. finishTransaction(transaction)                |                                |
```

### 3.1 Cryptographic Verification (JWS + App Store Server API)
`Zoomle-Fly-Backend` MUST verify StoreKit 2 signed payloads (`JWSTransaction` / `JWSRenewalInfo`) using Apple's official cryptographic model:
1. **x5c Certificate Chain Validation**:
   - Parse JWS header `x5c` certificate array (`leaf`, `intermediate`, `root`).
   - Verify signature algorithm (`ES256` / ECDSA P-256 SHA-256).
   - Validate certificate chain up to pinned **Apple Root CA - G3** (bundled securely in `packages/providers/apple/certs/AppleRootCA-G3.cer`), checking certificate validity window and Apple OID extensions (`1.2.840.113635.100.6.11.1` etc.).
   - Verify `bundleId === APP_STORE_BUNDLE_ID` (`com.zoomlefly.app`) and `environment === EXPECTED_APPLE_ENV` (`Production` in prod, rejecting `Sandbox` receipts on production API unless explicit TestFlight/App Review fallback rules apply—see §3.2).
2. **Server-to-Server Confirmation**:
   - Use **App Store Server API** (`ES256` JWT signed with App Store Connect In-App Purchase `.p8` key, `issuerId`, `keyId`) to call `GET /inApps/v1/subscriptions/{originalTransactionId}` when state ambiguity exists or during reconciliation.

### 3.2 Apple App Review Sandbox-in-Production Rule
Per Apple Technical Note TN2413 / StoreKit 2 behavior, Apple App Reviewers test production-signed binaries against Apple's **Sandbox** environment.
- When `NODE_ENV === 'production'` and a valid Apple-signed JWS carries `environment: 'Sandbox'`, `Zoomle-Fly-Backend` MUST NOT blindly trust unverified requests, **but** if the JWS cryptographically chains to Apple Root CA - G3 and passes App Store Server **Sandbox** API verification (when `ALLOW_APPLE_SANDBOX_FALLBACK=true` for App Review builds), it may tag the subscription `is_sandbox = true` (excluded from real financial revenue ledger totals!).

---

## 4. App Store Server Notifications V2 (ASSN v2)

- **Endpoint**: `POST /api/v1/webhooks/iap/apple`
- Receives `{ "signedPayload": "<JWS>" }` containing `notificationType`, `subtype`, `notificationUUID`, and `data.signedTransactionInfo` + `data.signedRenewalInfo`.
- **Deduplication**: `notificationUUID` stored in `payment_webhook_events(provider='APPLE_APP_STORE', event_id=notificationUUID)` with `UNIQUE` constraint.

### 4.1 ASSN v2 Event Mapping
| `notificationType` / `subtype` | Backend Entitlement Action |
|---|---|
| `SUBSCRIBED` (`INITIAL_BUY` / `RESUBSCRIBE`) | Activate `PREMIUM_*`, record `originalTransactionId`, post `IAP_PURCHASE` ledger (if `Production`) |
| `DID_RENEW` (or `BILLING_RECOVERY`) | Extend `current_period_end`, set `ACTIVE`, post `IAP_RENEWAL` ledger |
| `DID_CHANGE_RENEWAL_STATUS` (`AUTO_RENEW_DISABLED`) | Set `auto_renew_enabled = false`; keep `ACTIVE` until `expiresDate` |
| `DID_FAIL_TO_RENEW` (`GRACE_PERIOD`) | Set `status = GRACE_PERIOD`, preserve access until `gracePeriodExpiresDate` |
| `DID_FAIL_TO_RENEW` (no subtype) | Set `status = ON_HOLD` (Billing Retry without grace), suspend access |
| `EXPIRED` | Set `status = EXPIRED`, remove Premium entitlement |
| `REFUND` / `REVOKE` | Set `status = REVOKED`, immediately remove Premium entitlement, post `IAP_REFUND_REVOCATION` ledger |
| `CONSUMPTION_REQUEST` | Respond via App Store Server API `PUT /inApps/v1/transactions/consumption/{transactionId}` with honest anonymized usage/account-tenure signals (reduces refund abuse) |
| `TEST` | Verify JWS signature and return `200 OK` |

---

## 5. `appAccountToken` Binding & Account Deletion Compliance

- Every Zoomle Fly user has a deterministic or generated UUIDv4 `iap_app_account_token` stored on `users.iap_app_account_token` (never exposing raw internal PK if desired, mapped 1:1 to `user_id`).
- Passing `appAccountToken` in StoreKit 2 `Product.purchase(options:)` binds the Apple `originalTransactionId` to the Zoomle Fly user so ASSN v2 notifications resolve directly to `user_id`.
- **Restore Purchases**: `POST /api/v1/iap/apple/restore` verifies `AppStore.currentEntitlements` JWS tokens and enforces single-account binding (`409` if actively owned by a different non-deleted Zoomle Fly account).
- **App Store Account Deletion (Guideline 5.1.1(v))**: Deleting a Zoomle Fly user account revokes local entitlements and reminds the user via UI that Apple auto-renewing subscriptions must still be cancelled in iOS Settings -> Subscriptions (deep link `https://apps.apple.com/account/subscriptions`).
