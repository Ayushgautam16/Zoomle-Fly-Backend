# Rewarded Ad Verification (Google AdMob SSV)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Cryptographic Server-Side Verification (SSV) for AdMob Rewarded Ads Unlocking Ad-Free Reels  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/api`, `packages/providers`), `Zoomle-Fly-Mobile`

---

## 1. Security Mandate

Client-side `RewardedAdEventType.EARNED_REWARD` callbacks in React Native **MUST NEVER** grant Ad-Free Reels entitlements directly. Every rewarded ad completion is treated as untrusted until Google AdMob's servers deliver a cryptographically verified **Server-Side Verification (SSV)** callback to `Zoomle-Fly-Backend`.

---

## 2. Pre-Watch Challenge & Custom Data Binding

Before displaying a Rewarded Ad on `Zoomle-Fly-Mobile`:
1. Client requests a short-lived reward session nonce from backend:
   `POST /api/v1/ads/rewarded/sessions` -> returns `{ sessionNonce, targetTierId, expiresAt }` (TTL `15 minutes`, stored in Redis + `rewarded_ad_sessions`).
2. Client configures `RewardedAd` `serverSideVerificationOptions`:
   - `userId`: Authenticated Zoomle Fly `user.id` (UUID).
   - `customData`: Compact signed or opaque token `v1:<sessionNonce>:<tierCode>` (<= 255 chars).
3. Client shows the Rewarded Ad. Upon `EARNED_REWARD`, client enters a brief polling/Socket.IO listener state (`GET /api/v1/ads/rewarded/status`) waiting for the backend SSV callback to settle (typically `< 2s`).

---

## 3. Google SSV Callback Endpoint & Exact Verification Algorithm

### 3.1 Endpoint
`GET /api/v1/ads/admob/ssv/callback` (configured in Google AdMob Console -> Ad Unit -> Server-Side Verification).

*(Note: Google AdMob SSV always sends an HTTP `GET` request with query parameters, ending with `&signature=...&key_id=...`.)*

### 3.2 Google Verifier Public Keys & `<= 24h` Cache
- **Official Source URL**: `https://www.gstatic.com/admob/reward/verifier-keys.json`
- **Response Schema**:
  ```json
  {
    "keys": [
      {
        "keyId": 3335741209,
        "pem": "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE...\n-----END PUBLIC KEY-----",
        "base64": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE..."
      }
    ]
  }
  ```
- **Caching Strategy**:
  1. Cache parsed `{ [keyId]: pem }` map in Redis (`admob:ssv:verifier_keys`) and in-process memory with a **TTL of at most 24 hours (`<= 86,400 seconds`)**, respecting HTTP `Cache-Control: max-age` clamped to `min(maxAge, 86400)`.
  2. **Unknown `key_id` Refresh with Abuse Protection**: If an incoming callback carries a `key_id` not present in the cached map, trigger a single forced refresh from `https://www.gstatic.com/admob/reward/verifier-keys.json` (protected by a Redis refresh lock / cooldown of `1 refresh per 60 seconds` to prevent cache-busting DoS attacks). If the `key_id` is still absent after refresh, reject with `400 Bad Request`.
  3. **Fetch Security**: Enforce HTTPS, strict hostname (`www.gstatic.com`), and `5s` request timeout. Never disable TLS certificate verification.

### 3.3 Raw Query Parsing Before `&signature=` (Critical Implementation Detail)
Per Google's official AdMob SSV specification, Google computes the ECDSA signature over the UTF-8 bytes of the **query string immediately preceding `&signature=`**. Using a framework's re-serialized `req.query` object corrupts parameter ordering, encoding (`%20` vs `+`, percent-encoding case), and breaks signature validation.

**Mandatory Parsing Algorithm (`apps/api`)**:
1. Read raw URL string directly from Node/Fastify/Express request (`req.originalUrl` or `req.url`).
2. Extract raw query string after the first `?`:
   ```typescript
   const qIndex = rawUrl.indexOf('?');
   if (qIndex === -1) throw new BadRequestException('MISSING_QUERY');
   const rawQuery = rawUrl.slice(qIndex + 1);
   ```
3. Locate the exact `&signature=` delimiter:
   ```typescript
   const sigMarker = '&signature=';
   const sigIndex = rawQuery.indexOf(sigMarker);
   if (sigIndex === -1) throw new BadRequestException('MISSING_SIGNATURE');

   // Exact signed payload bytes (everything before '&signature=')
   const contentToVerify = rawQuery.slice(0, sigIndex);
   ```
   *(Important: Google requires `signature` and `key_id` to be the final two parameters; extract `signature` and `key_id` using `URLSearchParams(rawQuery)` without modifying `contentToVerify`. Note also: per Google's official SSV specification, `contentToVerify` is verified as UTF-8 bytes of the un-decoded raw query string—except if a specific proxy rewrites encoding, ensure Nginx/Ingress forwards `$request_uri` verbatim without normalizing query escaping.)*
4. Decode `signature` from **URL-safe Base64** (or standard Base64) to raw DER signature `Buffer`:
   ```typescript
   const normalizedSig = signatureParam.replace(/-/g, '+').replace(/_/g, '/');
   const signatureBuffer = Buffer.from(normalizedSig, 'base64');
   ```
5. Verify **ECDSA P-256 (`prime256v1`) with SHA-256**:
   ```typescript
   const verifier = crypto.createVerify('SHA256');
   verifier.update(contentToVerify, 'utf8');
   verifier.end();
   const isValid = verifier.verify(publicKeyPem, signatureBuffer);
   ```
6. If `isValid !== true`, log security warning (`ADMOB_SSV_INVALID_SIGNATURE`, without leaking secret state) and return `403 Forbidden`.

---

## 4. Payload Validation, Concurrency & Deduplication

Once cryptographic signature verification succeeds, validate business invariants:
1. **Required Fields**: `transaction_id`, `user_id`, `ad_unit`, `timestamp`, `reward_amount`, `reward_item`.
2. **Ad Unit Allowlist**: Verify `ad_unit` matches a configured active Rewarded Ad Unit ID in `admob_configs`.
3. **Timestamp Freshness**: Log extreme clock skew (`|now - timestamp| > 24h`) while still relying on `transaction_id` uniqueness for replay protection (Google may retry SSV callbacks for hours on transient `5xx` errors).
4. **User & Session Binding**:
   - Confirm `user_id` exists and is active (`!deleted_at`, `!banned`).
   - Parse `custom_data` (`v1:<sessionNonce>:<tierCode>`). If `sessionNonce` is present, verify it belongs to `user_id` and mark `rewarded_ad_sessions` consumed; if missing/expired due to edge timing, still respect `user_id` ownership if `user_id` matches a valid user, or require valid `sessionNonce` when `STRICT_SSV_SESSION_BINDING=true` (recommended default `true`).

### 4.1 Concurrency & Exactly-Once Deduplication
Google AdMob may retry SSV requests concurrently or repeatedly until it receives HTTP `200 OK`.

```sql
CREATE TABLE admob_ssv_events (
  id UUID PRIMARY KEY,
  transaction_id VARCHAR(128) NOT NULL UNIQUE, -- Google's unique SSV transaction_id
  user_id UUID NOT NULL REFERENCES users(id),
  ad_unit VARCHAR(64) NOT NULL,
  reward_item VARCHAR(64) NOT NULL,
  reward_amount INT NOT NULL,
  key_id BIGINT NOT NULL,
  custom_data VARCHAR(255),
  ssv_timestamp_ms BIGINT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

**Atomic Settlement Flow**:
1. Acquire short Redis lock `lock:ssv:tx:{transaction_id}` (TTL `10s`) to collapse concurrent retries cleanly.
2. Inside PostgreSQL transaction (`REPEATABLE READ` or row lock on `user_reward_progress`):
   - Execute `INSERT INTO admob_ssv_events (...) VALUES (...) ON CONFLICT (transaction_id) DO NOTHING RETURNING id`.
   - **If `0` rows returned (duplicate `transaction_id`)**: Commit immediately and return **`HTTP 200 OK`** (`{ status: 'ALREADY_PROCESSED' }`). Returning `200 OK` is critical so Google stops retrying.
   - **If `1` row inserted**: Increment the user's Rewarded Ad progress counter and, if the target tier threshold (`2`, `3`, or `5`) is met, grant/extend `ad_free_reels_entitlements` (`10`, `20`, or `30` minutes) atomically inside the **same** PostgreSQL transaction.
3. Emit internal event -> Socket.IO pushes `ads:reward_progress` / `ads:ad_free_unlocked` to the user's active mobile connection.
4. Return **`HTTP 200 OK`** to Google AdMob.

---

## 5. Error Handling & Google Retry Behavior

| Condition | HTTP Status Returned to Google | Google Retry Behavior |
|---|---|---|
| Valid signature, new `transaction_id`, credited | `200 OK` | Complete (no retry) |
| Valid signature, duplicate `transaction_id` | `200 OK` | Complete (no retry) |
| Invalid signature / unknown `key_id` / malformed query | `403 Forbidden` / `400 Bad Request` | Stops / fails verification |
| Transient PostgreSQL / Redis outage | `503 Service Unavailable` | Google retries with backoff |
