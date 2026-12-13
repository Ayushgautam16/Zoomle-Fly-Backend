# Ad-Free Reels Entitlements (`Rewarded Progression & Expiry`)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Business Rules, Progression Mechanics, Stacking/Cooldown Limits, and Entitlement Sync for Ad-Free Reels  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/api`, `apps/worker`), `Zoomle-Fly-Mobile`, `Zoomle-Fly-Web` (`apps/super-admin`)

---

## 1. Product Model (Proposed Default Progression)

Users who do not hold a Paid Premium subscription can voluntarily watch **Google AdMob Rewarded Ads** to unlock temporary **Ad-Free Reels** windows (suppressing Reels Interstitials and Reels Sponsored Custom Ads).

### 1.1 Default Configurable Reward Tiers
Managed dynamically in `apps/super-admin` (`admob_reward_tiers` / `admob_configs`):

| Tier Code | Rewarded Ads Required | Ad-Free Reels Duration |
|---|---|---|
| `TIER_10M` | **2** verified SSV ads | **10 minutes** |
| `TIER_20M` | **3** verified SSV ads | **20 minutes** |
| `TIER_30M` | **5** verified SSV ads | **30 minutes** |

*(Admins may adjust ad counts and durations within guarded operational bounds, e.g., 1–10 ads and 5–120 minutes, without altering client binaries.)*

---

## 2. Progression & Selection Semantics

To prevent ambiguity and user frustration, Zoomle Fly supports **Target-Tier Selection with Rolling Session Progress**:

1. **Selecting a Target Tier**:
   - In the "Unlock Ad-Free Reels" sheet, the user chooses their goal (`10 min for 2 ads`, `20 min for 3 ads`, or `30 min for 5 ads`).
   - Example: User picks `TIER_20M` (needs 3 ads). After watching ad #1 (`SSV` verified), progress reads `1 / 3`. After ad #2, `2 / 3`. After ad #3, the **20-minute Ad-Free Reels** window activates immediately and progress resets to `0`.
2. **Progress Expiry & Anti-Abuse**:
   - Uncompleted ad-watch progress (`rewarded_ad_progress`) expires after **2 hours** of inactivity (`progress_expires_at`) so stale partial progress from days ago doesn't accumulate unexpectedly—OR admins may configure a 24h rolling window. Default: `120 minutes` per active unlock attempt.
   - **Maximum Daily Rewarded Unlocks / Stacking Cap**:
     - If a user unlocks a new tier while an existing `ad_free_reels_entitlements` window is still active, the remaining time is extended (`newExpiresAt = GREATEST(existingExpiresAt, now()) + durationMinutes`), capped at a Super Admin configurable max banked window (default **60 minutes** max active buffer) and max rewarded grants per user per 24h (default **12 grants / day**) to prevent bot farming.

---

## 3. Data Model (`packages/database`)

```sql
CREATE TABLE ad_free_reels_progress (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  selected_tier_code VARCHAR(24) NOT NULL,
  completed_ads_count INT NOT NULL DEFAULT 0 CHECK (completed_ads_count >= 0),
  required_ads_count INT NOT NULL CHECK (required_ads_count > 0),
  progress_expires_at TIMESTAMPTZ NOT NULL,
  daily_grants_count INT NOT NULL DEFAULT 0,
  daily_window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ad_free_reels_entitlements (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_tier_code VARCHAR(24) NOT NULL,
  ads_watched INT NOT NULL,
  duration_minutes INT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_ad_free_reels_active ON ad_free_reels_entitlements(user_id, expires_at)
  WHERE revoked_at IS NULL;
```

### 3.1 Redis Fast-Path Projection
- Key: `entitlement:ad_free_reels:{userId}` -> `{ expiresAtMs }` (TTL matching remaining seconds, max `3600s`).
- Invalidated/updated immediately on SSV credit or Super Admin revocation.

---

## 4. Client & Server Synchronization

1. **Real-Time Delivery**:
   - Upon SSV credit, `Zoomle-Fly-Backend` pushes Socket.IO event `ads:ssv_progress` (`{ completedAds, requiredAds, unlocked, adFreeUntil }`) to the user's connected mobile socket.
   - Mobile client also polls `GET /api/v1/ads/rewarded/status` as fallback every `1.5s` for up to `15s` after `EARNED_REWARD` if WebSocket is momentarily reconnecting.
2. **Countdown & Seamless Expiry**:
   - While `adFreeUntil > serverTimeNow()`, Reels displays a subtle, non-intrusive badge (`Ad-Free • 14:32 left`) and pauses the ~210s Reels Interstitial active timer at `0`.
   - When `adFreeUntil` expires, the Reels Interstitial active timer starts counting from `0s` cleanly—never immediately popping an interstitial at the exact second of expiry.
3. **Server Time Authority**:
   - API responses include `serverTime` so mobile clients compute remaining seconds using `serverOffset = serverTime - Date.now()`, neutralizing local device clock tampering.

---

## 5. Interaction with Paid Subscriptions

- If a user holds an active `PREMIUM_MONTHLY` or `PREMIUM_YEARLY` subscription, the **"Watch Ads for Ad-Free Reels"** UI is hidden because all ads are already suppressed.
- If a user purchases Premium while holding an active temporary Ad-Free Reels window, Premium suppression takes precedence seamlessly; no monetary refund or carry-over credit is owed for unused free reward minutes.
