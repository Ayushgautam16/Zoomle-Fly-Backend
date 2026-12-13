# Stories Architecture (24h Ephemeral Media) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — 24h Stories, Creation/Preview (`S01`), Viewer/Controls (`S02`), Privacy, Views, Reactions

---

## 1. Purpose & Functional Scope

Ephemeral 24-hour vertical media stories (photo up to 15s display, or short video up to 30s) displayed in the Stories Tray at the top of `M01 Home` / `W01 Desktop Home`.
- **Audience Controls**: `FOLLOWERS` (default for private accounts, or public followers), `PUBLIC`, or `CLOSE_FRIENDS` (curated list).
- **Interactions**: View tracking (deduplicated per viewer), quick reactions / reply-to-DM (routes into 1-to-1 Messaging if recipient's `dm_policy` allows), mute story author, report story.

---

## 2. State Machine & Expiration Lifecycle

```mermaid
stateDiagram-v2
    [*] --> PROCESSING: Upload story media (S01)
    PROCESSING --> ACTIVE: Media ready (expires_at = published_at + 24h)
    PROCESSING --> FAILED: Transcode / safety scan failed
    ACTIVE --> EXPIRED: now() >= expires_at (filtered immediately + BullMQ archive)
    ACTIVE --> DELETED: Author deletes or Admin removes
    EXPIRED --> PURGED: 7d retention window elapsed (media GC)
```

### Key Behavioral Rules
1. **Immediate Query Cutoff**: All story queries enforce `expires_at > now() AND status = 'ACTIVE'`, so an expired story vanishes instantaneously at the 24-hour mark even before the BullMQ sweeper archives it.
2. **Tray Ordering**:
   - Own active story ring first (or `+ Add Story` trigger).
   - Unseen active stories ordered by most recent `latest_story_at DESC` for followed users (excluding muted `mute_stories = true` and blocked users).
   - Seen story rings sorted after unseen rings with muted ring border (`#E3E8EF` Light / `#273244` Dark) vs active blue ring (`#1756D1` Light / `#3B82F6` Dark).
3. **Story Reply → 1-to-1 DM**: Replying to a story creates a standard 1-to-1 chat message carrying `story_reference_id` snapshot metadata so even after 24h expiration, the chat shows an "Expired story" placeholder without leaking media.

---

## 3. REST & Realtime API Contract

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/stories/tray` | Required | No | `limit=30` | `200` `{ ownStory: StoryGroupDto?, groups: StoryGroupDto[] }` |
| `GET /api/v1/stories/users/:userId` | Required | No | — | `200` `{ items: StoryItemDto[] }` |
| `POST /api/v1/stories` | Required | Required | `mediaId`, `mediaType` (`IMAGE`\|`VIDEO`), `caption?`, `audience` (`PUBLIC`\|`FOLLOWERS`\|`CLOSE_FRIENDS`), `textOverlayMeta?` | `201` `StoryItemDto` |
| `POST /api/v1/stories/:storyId/view` | Required | No | — | `204` No Content (idempotent upsert) |
| `GET /api/v1/stories/:storyId/viewers` | Required (Owner only) | No | `cursor?`, `limit=30` | `200` Paginated `StoryViewerDto[]` |
| `POST /api/v1/stories/:storyId/react` | Required | Required | `reactionType` (`HEART`\|`FIRE`\|`CLAP`\|`LAUGH`\|`SAD`), `replyText?` | `201` `{ deliveredToDm: boolean }` |
| `DELETE /api/v1/stories/:storyId` | Required (Owner/Mod) | No | — | `204` No Content |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE stories (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_id          UUID NOT NULL,
  media_type        VARCHAR(10) NOT NULL CHECK (media_type IN ('IMAGE', 'VIDEO')),
  duration_ms       INTEGER NOT NULL DEFAULT 5000 CHECK (duration_ms BETWEEN 1000 AND 30000),
  caption           VARCHAR(300),
  text_overlay_json JSONB,
  audience          VARCHAR(16) NOT NULL DEFAULT 'FOLLOWERS'
                    CHECK (audience IN ('PUBLIC', 'FOLLOWERS', 'CLOSE_FRIENDS')),
  status            VARCHAR(16) NOT NULL DEFAULT 'PROCESSING'
                    CHECK (status IN ('PROCESSING', 'ACTIVE', 'FAILED', 'EXPIRED', 'DELETED')),
  views_count       INTEGER NOT NULL DEFAULT 0 CHECK (views_count >= 0),
  published_at      TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_stories_active_author
  ON stories (author_id, expires_at DESC)
  WHERE status = 'ACTIVE';

CREATE TABLE story_views (
  story_id   UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  viewer_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_id)
);

CREATE TABLE close_friends (
  owner_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, friend_id),
  CONSTRAINT chk_no_self_close_friend CHECK (owner_id <> friend_id)
);
```

---

## 5. Security, Storage & Cleanup

1. **Signed Ephemeral Playback**: Story media URLs are short-lived signed URLs (`15m` TTL) issued only after checking audience eligibility (`PUBLIC` / active `FOLLOWERS` / `CLOSE_FRIENDS`) and bidirectional block absence.
2. **Viewer List Privacy**: `GET /api/v1/stories/:storyId/viewers` strictly verifies `story.author_id === req.user.id` (`403` otherwise) and filters out users who later blocked the author.
3. **Scheduled Purger**: BullMQ cron `stories.expire` runs every 5 minutes to mark `status = 'EXPIRED'` for rows past `expires_at`; `stories.gc` purges expired media objects after 7 days (unless attached to an open `moderation_reports` evidence hold).

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `S01 Story Creation & Preview` (`1a1fa2e6f72d4dc4ac9b500e9885101d`): Camera/gallery picker, caption/text overlay controls, audience pill (`Followers` / `Public` / `Close Friends`), `48px` primary publish button (`#1756D1` Light / `#3B82F6` Dark).
  - `S02 Story Viewer & Controls` (`09e9402158214a81934906b747465bea`): Full-bleed `0px` radius vertical media, segmented progress bars at top, tap left/right/hold-to-pause gestures, viewer count trigger for owner, reply bar for viewers.
- **Parity Rules**: Story viewer canvas uses `#0F1419` dark backdrop around 9:16 media even in Light theme for immersive legibility, while bottom viewer sheet & audience picker sheets obey Light (`#FFFFFF` / `#E3E8EF`) vs Dark (`#1E2733` / `#273244`) tokens.
- **Gap Screens**: Dark mode variants of `S01` and `S02`, plus Desktop modal viewer (`W_STORY`).
