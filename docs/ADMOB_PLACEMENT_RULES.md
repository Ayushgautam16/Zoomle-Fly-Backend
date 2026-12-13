# AdMob Placement Rules & Suppression Matrix

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Placement Cadence, Active Reels Timer, Suppression Rules, and AdMob UX Guardrails  
> **Applies To**: `Zoomle-Fly-Mobile`, `Zoomle-Fly-Backend` (`apps/api`), `Zoomle-Fly-Web` (`apps/super-admin`)

---

## 1. Global Suppression Hierarchy (Evaluated Before Every Ad Load)

Before requesting or rendering any AdMob unit (or Custom Ad), `Zoomle-Fly-Mobile` evaluates the following strict priority rules:

1. **Consent Gate (Mandatory)**: If Google UMP `canRequestAds === false`, render **0** AdMob ads.
2. **Premium Subscription (`subscription_entitlements.isPremium === true`)**: Suppress **all** AdMob formats (`Native Feed`, `Reels Interstitial`, `Adaptive Top Banner`, and `Rewarded` prompt banners) and **all** Custom Ads.
3. **Active Ad-Free Reels Entitlement (`ad_free_reels_entitlements.expiresAt > now()`)**: Suppress **Reels Interstitial** and **Reels Sponsored Custom Ads** for the duration of the unlocked window. Feed Native Ads and Top Banners outside Reels remain active unless the user is Premium.
4. **Remote Kill-Switch (`Super Admin`)**: Each format has an independent boolean flag (`nativeFeedEnabled`, `reelsInterstitialEnabled`, `topBannerEnabled`, `rewardedReelsEnabled`). Disabling any flag immediately stops client ad requests on next config refresh (`TTL <= 5 min`).
5. **Sensitive / Restricted Screen Blacklist**: Never render banners or interstitials on Auth/OTP/PIN screens, Payment/IAP checkout sheets, Messaging Lock PIN entry, Settings/Privacy consent dialogs, or Report/Safety submission flows.

---

## 2. Placement Specifications

### 2.1 Native Feed Ads (Positions 5 & 10 Rule)
- **Target Screens**: Home Feed & Explore/Topic Feed.
- **Exact Slot Rule**:
  - Within each loaded feed page/stream session, Native AdMob cards are injected at **1-based post positions 5 and 10** (0-based indices `4` and `9`, configurable via Super Admin `nativeFeedPositions`, default `[5, 10]`).
  - **Pagination Cursor Safety**: Feed cursor pagination (`GET /api/v1/feed?cursor=...`) operates purely on organic post IDs/timestamps. Ad slots are merged client-side (for AdMob Native) or injected as non-cursor overlay items (for Custom Ads at spaced indices >= 15) so pagination never skips or duplicates organic posts.
- **AdMob Native Policy Compliance**:
  - Visual styling uses Stitch Light/Dark card surface tokens with a clear **"Ad" / "Sponsored"** badge (`>= 12sp`, high contrast) in the top corner.
  - Media container uses `0px` border radius (matching Stitch spec) and enforces a minimum `12dp` buffer around the `MediaView` and `CallToAction` button to prevent accidental clicks.
  - Never mimic organic Like/Comment/Repost icon rows on a Native Ad card.

### 2.2 Reels Interstitial Ads (~210s Active Timer)
- **Trigger Mechanism**: **Active Reels Watch-Time Accumulator** (`REELS_INTERSTITIAL_ACTIVE_SECONDS`, default `210` seconds = 3.5 minutes, configurable in Super Admin within safe bounds `120s–600s`).
- **What Counts as Active Watch Time**:
  - Increments **only** while:
    1. The Reels screen is focused (`useIsFocused() === true`),
    2. AppState is `'active'` (pauses immediately on background/lock screen),
    3. A Reel video is actively playing (not paused by user, not scrubbed/stalled, not inside comments sheet or share modal),
    4. User is NOT Premium and has NO active Ad-Free Reels entitlement.
- **Transition Rule (No Mid-Playback Jarring Interruptions)**:
  - When the accumulator reaches `>= 210s`, mark `interstitialDue = true`.
  - Preload the next `InterstitialAd` in the background while the user finishes watching.
  - Display the interstitial **strictly on the next vertical swipe transition** between two Reels (pause underlying video player completely before `interstitial.show()`, resume next Reel on `AdEventType.CLOSED`), never mid-frame while watching a Reel.
  - Reset accumulator to `0` after `AdEventType.OPENED` / `CLOSED` (or if load fails, retry preload after 30s backoff without blocking swipe).

### 2.3 Anchored Adaptive Top Banners
- **Target Screens**: Eligible non-immersive top-level tabs/lists (e.g., Communities directory, Events list, Courses catalog, Long Video browse list).
- **Excluded Screens**: Reels full-screen player, Stories viewer, 1-to-1 Chat conversation view (keeps keyboard/input unobstructed), Checkout/IAP flows, Auth screens.
- **Sizing & CLS Prevention**:
  - Uses `BannerAdSize.ANCHORED_ADAPTIVE_BANNER` with width equal to safe viewport width.
  - Reserves deterministic banner container height before/during load only when `topBannerEnabled && !isPremium`, collapsing cleanly (`height: 0`) on `onAdFailedToLoad` so UI remains usable.
  - Strictly separated from header navigation buttons by a `>= 8px` hairline spacer to satisfy AdMob accidental-click policy.

### 2.4 Rewarded Ads (Ad-Free Reels Unlock)
- **Entry Point**: Non-intrusive **"Watch Ads for Ad-Free Reels"** pill/banner inside the Reels header or pre-interstitial prompt sheet (plus inside Subscription/Settings info card).
- **Default Configurable Tiers**:
  - **2 Rewarded Ads** -> **10 minutes** Ad-Free Reels
  - **3 Rewarded Ads** -> **20 minutes** Ad-Free Reels
  - **5 Rewarded Ads** -> **30 minutes** Ad-Free Reels
- **User Choice**: Rewarded ads are strictly **opt-in** per AdMob Rewarded policy; users are never forced to watch a Rewarded ad to enter Reels.

---

## 3. Frequency Caps & Invalid Traffic Protection

- **Minimum Interstitial Cooldown**: Regardless of Super Admin config, enforce a hard floor of `>= 120s` between two Reels interstitial impressions to prevent accidental double-triggers on rapid swipes.
- **Preload Cache Expiry**: Discard preloaded Interstitial/Rewarded ad objects older than `55 minutes` (AdMob creative expiry limit is ~60 min) and silently reload a fresh unit.
- **Zero Auto-Click / Zero Hidden Views**: Ad views are never rendered off-screen (`opacity: 0`, `1x1` container, or covered by touchable overlays).
