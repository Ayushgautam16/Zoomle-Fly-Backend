# Reels Architecture (Short Vertical Video & Ad Integration) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Reels & Short Videos (`S03`–`S05`, `M02`), AdMob Reels Interstitial (~210s active timer), Rewarded Ad-Free Reels (`AF01`–`AF04`), Watch/Engagement Tracking  
**Excluded Scope**: Dedicated Creator Analytics Dashboards, Creator Monetization / Tips / Payouts (`CR01`–`CR04` excluded)

---

## 1. Purpose & Functional Scope

Zoomle Fly Reels delivers vertical 9:16 short-form video (duration `3s` to `90s`, HLS adaptive streaming) across `Zoomle-Fly-Mobile` (`M02 Reels`) and `Zoomle-Fly-Web`, tightly integrated with:
- **Standard Member Profiles & Channels**: Any active user (`MEMBER`) can publish Reels directly or associate them with one of their Channels.
- **Reels Interstitial Ad Timer (~210s)**: Active watch-time accumulator triggers Google AdMob Interstitial ads approximately every `210s` of active Reels playback (pauses when backgrounded, modal sheets open, or scrolling stops).
- **Rewarded Ad-Free Reels (`AF01`–`AF04`)**: Non-premium users may voluntarily watch `2`, `3`, or `5` AdMob Rewarded Ads (verified via Google SSV ECDSA P-256 SHA-256) to unlock `10`, `20`, or `30` minutes of Ad-Free Reels playback (admin-configurable parameters).
- **Premium Subscription Waiver**: Users with an active Premium Subscription automatically receive zero Reels Interstitials and zero Banner/Native ads.

---

## 2. Workflows & State Machines

### 2.1 Reel Publishing & Transcoding State Machine

```mermaid
stateDiagram-v2
    [*] --> UPLOADING: Client requests presign (S03)
    UPLOADING --> QUEUED_TRANSCODE: Upload finalized (POST /media/complete)
    QUEUED_TRANSCODE --> PROCESSING: FFmpeg media-worker / Stream picks job (S04)
    PROCESSING --> PUBLISHED: HLS ladder + poster + waveform ready
    PROCESSING --> FAILED: Corrupt container / duration > 90s / safety reject
    FAILED --> QUEUED_TRANSCODE: User taps Retry (S04)
    PUBLISHED --> HIDDEN: Moderation action
    PUBLISHED --> DELETED: Author / Admin delete
```

### 2.2 Active Watch-Time Ad Timer & Ad-Free Entitlement Flow (`AF01`–`AF04`)
1. **Session Init (`GET /api/v1/reels/feed`)**:
   - Returns cursor-paginated Reels (`hlsManifestUrl`, `posterUrl`, `aspectRatio`, `audioTrackMeta`, `likesCount`, `commentsCount`, `sharesCount`) + `adPolicy` object:
     - `isAdFree: boolean` (`true` if active Premium Subscription OR active `rewarded_ad_free_grants.expires_at > now()`)
     - `adFreeExpiresAt: ISO8601 | null`
     - `interstitialIntervalSec: number` (default `210`, sourced from `ad_configs`)
     - `rewardTiers: [{ adsRequired: 2, durationMin: 10 }, { adsRequired: 3, durationMin: 20 }, { adsRequired: 5, durationMin: 30 }]`
2. **Client Active Timer**:
   - Mobile/Web player tracks **active playback milliseconds** (`isPlaying && isFocused && !isCommentDrawerOpen`).
   - When `activeWatchMs >= interstitialIntervalSec * 1000` AND `!adPolicy.isAdFree`, client checks server/local cooldown and shows the preloaded AdMob Interstitial between reel swipes, resetting `activeWatchMs = 0` upon dismissal and logging `POST /api/v1/ads/events`.
3. **Ad-Free Opt-In (`AF01` → `AF03`)**:
   - User taps "Go Ad-Free" pill → selects `2 ads = 10 min`, `3 ads = 20 min`, or `5 ads = 30 min` (`AF01`).
   - Each rewarded ad includes `custom_data` JSON `{ userId, grantRequestId, tierId }` signed/issued by `POST /api/v1/ads/rewarded/sessions`.
   - Google AdMob calls backend SSV callback (`GET /api/v1/ads/admob/ssv`); backend verifies ECDSA P-256 signature against cached `https://www.gstatic.com/admob/reward/verifier-keys.json`.
   - Once `completed_ads == ads_required`, backend atomically inserts/extends `rewarded_ad_free_grants.expires_at` and pushes `reels:ad_free_updated` via Socket.IO + REST polling, switching player into `AF03 Ad-Free Reels Player State`.

---

## 3. REST API Contract

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/reels/feed` | Required | No | `cursor?`, `limit=10`, `channelId?`, `locale?` | `200` `{ items: ReelDto[], adPolicy: ReelsAdPolicyDto, nextCursor }` |
| `GET /api/v1/reels/:reelId` | Required | No | — | `200` `ReelDto` |
| `POST /api/v1/reels` | Required | Required | `mediaId`, `caption`, `channelId?`, `allowComments`, `localeHint?` | `201` `ReelDto` (`PROCESSING` or `PUBLISHED`) |
| `DELETE /api/v1/reels/:reelId` | Required (Owner/Mod) | No | — | `204` No Content |
| `POST /api/v1/reels/:reelId/like` | Required | No | — | `200` `{ liked, likesCount }` |
| `DELETE /api/v1/reels/:reelId/like` | Required | No | — | `200` `{ liked, likesCount }` |
| `GET /api/v1/reels/:reelId/comments` | Required | No | `cursor?`, `limit=20` | `200` Paginated `CommentDto[]` |
| `POST /api/v1/reels/:reelId/comments` | Required | Required | `bodyText`, `parentCommentId?` | `201` `CommentDto` |
| `POST /api/v1/reels/:reelId/watch-telemetry` | Required | No | `{ watchedMs, completed: boolean, looped: boolean }` | `202` `{ accepted: true }` |
| `GET /api/v1/reels/ad-free/status` | Required | No | — | `200` `ReelsAdPolicyDto` |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE reels (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel_id      UUID REFERENCES channels(id) ON DELETE SET NULL,
  media_id        UUID NOT NULL,
  caption         VARCHAR(2200) NOT NULL DEFAULT '',
  duration_ms     INTEGER NOT NULL CHECK (duration_ms BETWEEN 1000 AND 90000),
  hls_master_key  TEXT,
  poster_key      TEXT,
  allow_comments  BOOLEAN NOT NULL DEFAULT TRUE,
  locale_hint     VARCHAR(5),
  status          VARCHAR(20) NOT NULL DEFAULT 'PROCESSING'
                  CHECK (status IN ('PROCESSING', 'FAILED', 'PUBLISHED', 'HIDDEN', 'DELETED')),
  views_count     BIGINT NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  likes_count     INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  comments_count  INTEGER NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  shares_count    INTEGER NOT NULL DEFAULT 0 CHECK (shares_count >= 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reels_published_feed ON reels (status, created_at DESC, id DESC) WHERE status = 'PUBLISHED';

CREATE TABLE reel_likes (
  reel_id     UUID NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (reel_id, user_id)
);

CREATE TABLE reel_comments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reel_id           UUID NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
  author_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_comment_id UUID REFERENCES reel_comments(id) ON DELETE CASCADE,
  body_text         VARCHAR(1500) NOT NULL CHECK (LENGTH(TRIM(body_text)) > 0),
  status            VARCHAR(16) NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('PUBLISHED', 'HIDDEN', 'DELETED')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## 5. Security & Performance Checks

1. **Client Timer Tamper Resistance**: Server tracks cumulative `watch-telemetry` timestamps per `user_id` and validates ad-free state on every `reels/feed` page fetch; `adFreeExpiresAt` comes strictly from server `rewarded_ad_free_grants` or `subscriptions` tables.
2. **Block & Private Isolation**: Reels from blocked users or private accounts not followed by viewer are excluded from `reels/feed` and return `404` on direct link fetch.
3. **Pre-fetching**: Mobile client preloads only the next 2 HLS manifests (`n+1`, `n+2`) with bounded cache size to protect data usage on 3G/4G networks in Nepal and India.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `M02 Reels` (`30cc46433341459e83f79677c097c623` Light / `6cca84b425fa415188d2827ff68d1efe` Dark).
  - `S03 Short-Video Picker & Reel Preview` (`778504dba3864c8dbccb72f4ac193aad`), `S04 Reel Upload, Processing & Retry` (`c864f7aa63e74741b90f90be9f1991e5`), `S05 Reels Extended & Comment Drawer` (`a9d025cea7e74809a4ef62ee3aac7ee0`).
  - `AF01`–`AF04` (both Light and Dark variants exist in Stitch!): `AF01` (`83b0ac83415947f1a18a520b2d2cc81e` / `3585192d6f734027a5cc40da950dcb4a`), `AF02` (`af8294d2f1154797af5f590a65d91a85` / `f9ad8b4fccb2473ba433d56aadb41bc8`), `AF03` (`4307a19acfa0449eb64c78bf4025f90d` / `dbd215ec0a3440858ff5406bef627afe`), `AF04` (`e7ed7019d8f24511be7daa6b0d92cf4d` / `8367350866ba4b84a7f1b4179bf8c55c`).
  - **Excluded**: `CR01`–`CR04` (Creator Monetization Hub / Tips / Payouts) are explicitly excluded and MUST NOT be built.
- **Gap Screens**: Dark mode variants for `S03`, `S04`, `S05` and Desktop Web Reels player (`W_REELS`).
