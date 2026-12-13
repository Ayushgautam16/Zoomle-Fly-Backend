# Channel Management & Long Video Library — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Channels & Channel Management (`V03`), Long Video Library (`V01`), Video Player & Up Next (`V02`), Video Upload (`V04`), Watch History  
**Excluded Scope**: Dedicated Creator Profiles, Separate Creator Analytics Dashboards, Live Streaming, Creator Monetization/Payouts (`CR01`–`CR04`)

---

## 1. Purpose & Scope Guardrails

Zoomle Fly allows **any normal Member profile** (`role = 'MEMBER'`) to create and manage thematic **Channels** (e.g., community cooking, local news, coding tutorials, travel logs) for publishing Long Videos (`> 90s` up to `60m`) and organizing Reels.
- **Strict Scope Rule**: Channels belong to normal member accounts (`owner_id -> users.id`). There is **NO** separate creator tier, **NO** creator verification badge, and **NO** dedicated creator analytics suite (only basic public view/subscriber counts displayed on the channel and video pages).

---

## 2. Workflows & State Machines

### 2.1 Channel & Video Lifecycle

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: POST /api/v1/channels (max 3 per member)
    ACTIVE --> SUSPENDED: Super Admin moderation action
    SUSPENDED --> ACTIVE: Appeal approved
    ACTIVE --> ARCHIVED: Owner archives channel (videos hidden)
```

### 2.2 Long Video Hub, Playback & Watch History (`V01` → `V02` → `V03`)
1. **Videos Hub (`V01`)**:
   - Displays category filter chips (`All`, `Education`, `Local News`, `Tech`, `Culture`, `Entertainment`, etc.), trending/recommended long videos, and subscribed channels rail.
   - Injects **Adaptive Top Banner Ad** (AdMob) on `V01` for non-Premium users.
2. **Video Player & Up Next (`V02`)**:
   - Plays HLS adaptive stream (`360p`–`1080p` quality selector, playback speed `0.5x`–`2.0x`, captions `.vtt` if uploaded, full-screen orientation toggle).
   - **Watch History & Resume (`video_watch_history`)**: Client reports playback heartbeat every `10s` (`POST /api/v1/videos/:videoId/progress`) storing `last_position_sec` and `completed_pct`. Re-opening a video resumes from `last_position_sec` (if `< 95%` complete).
   - **Up Next Queue**: Computes related videos from the same channel or category, excluding blocked authors.
3. **Channel Page (`V03`)**:
   - Displays channel banner (`0px` radius on video thumbs), handle (`@channel_slug`), description, subscriber count, Subscribe/Unsubscribe toggle, and tabs (`Videos`, `Reels`, `About`).
   - Owner sees inline management actions (`Upload Video -> V04`, `Edit Channel`, `Delete Video`).

---

## 3. REST API Contract

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/channels` | Required | No | `category?`, `q?`, `cursor?` | `200` Paginated `ChannelSummaryDto[]` |
| `POST /api/v1/channels` | Required | Required | `slug`, `name`, `description`, `category`, `avatarMediaId?`, `bannerMediaId?` | `201` `ChannelDto` |
| `GET /api/v1/channels/:slugOrId` | Required | No | — | `200` `ChannelDetailDto` (includes `isSubscribed`, `isOwner`) |
| `PATCH /api/v1/channels/:channelId` | Required (Owner) | No | `name?`, `description?`, `category?`, `avatarMediaId?`, `bannerMediaId?` | `200` `ChannelDto` |
| `POST /api/v1/channels/:channelId/subscribe` | Required | No | — | `200` `{ subscribed: true, subscribersCount }` |
| `DELETE /api/v1/channels/:channelId/subscribe` | Required | No | — | `200` `{ subscribed: false, subscribersCount }` |
| `GET /api/v1/videos` | Required | No | `category?`, `channelId?`, `cursor?` | `200` Paginated `VideoCardDto[]` |
| `POST /api/v1/videos` | Required (Channel Owner) | Required | `channelId`, `mediaId`, `thumbnailMediaId?`, `title`, `description`, `category`, `localeHint` | `201` `VideoDto` |
| `GET /api/v1/videos/:videoId` | Required | No | — | `200` `VideoDetailDto` (`resumePositionSec`, `upNext[]`) |
| `POST /api/v1/videos/:videoId/progress` | Required | No | `positionSec`, `durationSec` | `204` No Content |
| `GET /api/v1/videos/history/me` | Required | No | `cursor?`, `limit=20` | `200` Paginated `WatchHistoryItemDto[]` |
| `DELETE /api/v1/videos/history/me/:videoId?` | Required | No | Removes single entry or clears all history | `204` No Content |
| `POST /api/v1/videos/:videoId/like` | Required | No | — | `200` `{ liked, likesCount }` |
| `POST /api/v1/videos/:videoId/comments` | Required | Required | `bodyText`, `parentCommentId?` | `201` `CommentDto` |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE channels (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug              VARCHAR(40) NOT NULL,
  name              VARCHAR(80) NOT NULL,
  description       VARCHAR(1000) NOT NULL DEFAULT '',
  category          VARCHAR(40) NOT NULL,
  avatar_media_id   UUID,
  banner_media_id   UUID,
  status            VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
  subscribers_count INTEGER NOT NULL DEFAULT 0 CHECK (subscribers_count >= 0),
  videos_count      INTEGER NOT NULL DEFAULT 0 CHECK (videos_count >= 0),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_channels_slug_lower ON channels (LOWER(slug)) WHERE status <> 'ARCHIVED';

CREATE TABLE channel_subscriptions (
  channel_id   UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  notify_all   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE videos (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id      UUID NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_id        UUID NOT NULL,
  thumbnail_id    UUID,
  title           VARCHAR(150) NOT NULL,
  description     VARCHAR(5000) NOT NULL DEFAULT '',
  category        VARCHAR(40) NOT NULL,
  locale_hint     VARCHAR(5) NOT NULL DEFAULT 'en',
  duration_sec    INTEGER NOT NULL CHECK (duration_sec BETWEEN 1 AND 3600),
  hls_master_key  TEXT,
  status          VARCHAR(20) NOT NULL DEFAULT 'PROCESSING'
                  CHECK (status IN ('PROCESSING', 'FAILED', 'PUBLISHED', 'HIDDEN', 'DELETED')),
  views_count     BIGINT NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  likes_count     INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  comments_count  INTEGER NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  published_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_videos_channel_pub ON videos (channel_id, published_at DESC) WHERE status = 'PUBLISHED';

CREATE TABLE video_watch_history (
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  video_id          UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  last_position_sec INTEGER NOT NULL DEFAULT 0 CHECK (last_position_sec >= 0),
  completed_pct     SMALLINT NOT NULL DEFAULT 0 CHECK (completed_pct BETWEEN 0 AND 100),
  last_watched_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, video_id)
);
```

---

## 5. Security & Quota Rules

1. **Channel Quota**: Standard members may create up to `3` active channels (`409 CHANNEL_LIMIT_REACHED`) to prevent slug squatting.
2. **Ownership & Block Isolation**: Only `channel.owner_id === req.user.id` can upload to or edit a channel. Viewers blocked by `channel.owner_id` receive `404 CHANNEL_NOT_FOUND`.
3. **Deduplicated View Counting**: `POST /api/v1/videos/:videoId/progress` increments `videos.views_count` at most once per `(user_id, video_id, 6h window)` tracked in Redis (`video:view:<videoId>:<userId>`).

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `V01 Videos Hub` (`b9fdc492b97549209ce620c183451ec8`), `V02 Video Player & Up Next` (`f5f1b54b33704dcd940f0b1d3e1687a2`), `V03 Channel Page` (`25c013902cec48e898fae6f2d0f55996`), `V04 Video Upload & Metadata` (`092b04c6144c4327a59ee4850b4883e3`).
- **Parity Rules**:
  - Video thumbnails use **`0px` corner radius** (`rounded-none`) with `12px` spacing to `16px/24px` title (`heading-sm`) and `12px/16px` metadata (`metadata-sm`).
  - Watch history progress bar at the bottom edge of video thumbnails uses `#1756D1` (Light) / `#3B82F6` (Dark).
  - No fake verified ticks next to channel names.
  - **Gap Screens**: Dark mode variants for `V01–V04`, Watch History management screen (`V05`), and Desktop Web Video Player layout (`W_VIDEO`).
