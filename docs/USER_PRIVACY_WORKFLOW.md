# User Privacy, Profiles, Social Graph & Safety Workflow — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Profiles, Privacy Controls, Follow/Unfollow, Block/Mute, Reporting, Account Deletion  
**Excluded Scope**: Dedicated Creator Profiles, Separate Creator Analytics, Local Business Profiles

---

## 1. Purpose & Core Capabilities

Every user on Zoomle Fly shares a **single unified Member Profile** (`MEMBER` role). There are no creator-only or business-only profile tiers. This module governs:
- Profile viewing, editing (`display_name`, `bio`, `avatar`, `cover`, `location_city`, `preferred_locale`).
- Privacy controls (`is_private_account`, `allow_dm_from`, `show_activity_status`, `allow_mentions_from`, `searchable_by_phone_or_email`).
- Social graph (`FOLLOWING`, `FOLLOW_REQUESTED`, `BLOCKED`, `MUTED`).
- User & content safety reporting (`POST`, `COMMENT`, `STORY`, `REEL`, `VIDEO`, `CHANNEL`, `MESSAGE`, `USER`, `COMMUNITY`, `EVENT`) routed to Super Admin moderation queues.

---

## 2. State Machines & Workflows

### 2.1 Follow & Privacy Relationship State Machine

```mermaid
stateDiagram-v2
    [*] --> NONE
    NONE --> FOLLOWING: Follow public profile
    NONE --> PENDING_REQUEST: Follow private profile
    PENDING_REQUEST --> FOLLOWING: Target approves request
    PENDING_REQUEST --> NONE: Target declines OR requester cancels
    FOLLOWING --> NONE: Unfollow
    NONE --> BLOCKED_BY_ME: Block user
    FOLLOWING --> BLOCKED_BY_ME: Block user (auto-removes both follow edges)
    PENDING_REQUEST --> BLOCKED_BY_ME: Block user
    BLOCKED_BY_ME --> NONE: Unblock user (does NOT auto-restore follow)
```

### 2.2 Bidirectional Block Enforcement Rules
When User `A` blocks User `B`:
1. **Transactional Graph Purge**: Delete any `(A -> B)` and `(B -> A)` rows in `user_follows` and `follow_requests`, and atomically decrement `follower_count` / `following_count` inside the same PostgreSQL transaction.
2. **Visibility Isolation**:
   - `B` cannot view `A`'s profile, posts, threads, stories, reels, videos, or channel (returns `404 PROFILE_NOT_FOUND` to prevent confirmation of block).
   - `A` does not see `B`'s content in feeds, search results, comment threads, or story trays.
   - Active 1-to-1 chat thread `A <-> B` blocks new message delivery (`403 CHAT_BLOCKED`) and emits a Socket.IO `conversation:locked` state update without deleting historical local context unless reported/cleared.
3. **Mute Semantics**: Unilateral (`user_mutes`). `B` is unaware; `A`'s home feed, stories, and notifications suppress `B`, while `B` can still see `A` unless blocked.

### 2.3 Content & User Moderation Report Workflow
1. Reporter submits `POST /api/v1/reports` with `targetType`, `targetId`, `reasonCode` (`SPAM`, `HARASSMENT`, `HATE_SPEECH`, `NUDITY`, `MISINFORMATION`, `COPYRIGHT`, `IMPERSONATION`, `SELF_HARM`), optional `notes`, and `Idempotency-Key`.
2. Backend prevents duplicate open reports from the same `(reporter_id, target_type, target_id)` (`409 REPORT_ALREADY_EXISTS`).
3. If reporter optionally checks `alsoBlockUser = true`, the block executes atomically in the same request.
4. High-severity thresholds (e.g., ≥ 5 unique reporters within 1 hour on the same `target_id`) auto-flag `moderation_priority = 'URGENT'` and optionally auto-hide unreviewed content pending Super Admin review (`F05` Removal Placeholder).

---

## 3. REST API Contract

| Method & Path | Auth | Purpose | Key Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/users/me` | Required | Own profile + privacy summary | — | `200` `UserSelfProfileDto` |
| `PATCH /api/v1/users/me` | Required | Update profile (`P01`) | `displayName`, `bio`, `avatarMediaId?`, `coverMediaId?`, `city?`, `countryCode?` | `200` `UserSelfProfileDto` |
| `GET /api/v1/users/me/privacy` | Required | Fetch privacy settings | — | `200` `PrivacySettingsDto` |
| `PATCH /api/v1/users/me/privacy` | Required | Update privacy settings | `isPrivate`, `dmPolicy`, `mentionPolicy`, `showOnlineStatus`, `discoverableByContact` | `200` `PrivacySettingsDto` |
| `GET /api/v1/users/:username` | Optional/Req | View member profile (`P02`/`M05`) | — | `200` `PublicProfileDto` (or `404` if blocked) |
| `POST /api/v1/users/:userId/follow` | Required | Follow or request follow | `Idempotency-Key` | `200` `{ relationStatus: 'FOLLOWING' \| 'PENDING' }` |
| `DELETE /api/v1/users/:userId/follow` | Required | Unfollow or cancel request | — | `204` No Content |
| `GET /api/v1/users/me/follow-requests` | Required | List pending incoming requests | `cursor?`, `limit?` | `200` Paginated `FollowRequestDto[]` |
| `POST /api/v1/users/me/follow-requests/:requesterId/accept` | Required | Approve follow request | — | `200` `{ status: 'FOLLOWING' }` |
| `DELETE /api/v1/users/me/follow-requests/:requesterId` | Required | Decline follow request | — | `204` No Content |
| `GET /api/v1/users/:userId/followers` | Required | List followers (privacy gated) | `cursor?`, `limit?` | `200` Paginated `UserSummaryDto[]` |
| `GET /api/v1/users/:userId/following` | Required | List following (privacy gated) | `cursor?`, `limit?` | `200` Paginated `UserSummaryDto[]` |
| `POST /api/v1/users/:userId/block` | Required | Block user | `alsoReport?: boolean` | `204` No Content |
| `DELETE /api/v1/users/:userId/block` | Required | Unblock user | — | `204` No Content |
| `GET /api/v1/users/me/blocked` | Required | List blocked accounts | `cursor?`, `limit?` | `200` Paginated `UserSummaryDto[]` |
| `POST /api/v1/users/:userId/mute` | Required | Mute user | `muteStories?: boolean`, `mutePosts?: boolean` | `204` No Content |
| `DELETE /api/v1/users/:userId/mute` | Required | Unmute user | — | `204` No Content |
| `POST /api/v1/reports` | Required | Report user or content (`F05`) | `targetType`, `targetId`, `reasonCode`, `notes?` | `201` `{ reportId, status: 'OPEN' }` |
| `POST /api/v1/users/me/deactivate` | Required | Soft deactivate (30d grace) | `password` | `200` `{ deactivatedAt }` |
| `POST /api/v1/users/me/delete-request` | Required | Schedule PII deletion (14d) | `password`, `reason?` | `202` `{ deletionDueAt }` |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE user_profiles (
  user_id         UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  display_name    VARCHAR(80) NOT NULL,
  bio             VARCHAR(300) NOT NULL DEFAULT '',
  avatar_media_id UUID,
  cover_media_id  UUID,
  city            VARCHAR(80),
  region          VARCHAR(80),
  website_url     VARCHAR(255),
  followers_count INTEGER NOT NULL DEFAULT 0 CHECK (followers_count >= 0),
  following_count INTEGER NOT NULL DEFAULT 0 CHECK (following_count >= 0),
  posts_count     INTEGER NOT NULL DEFAULT 0 CHECK (posts_count >= 0),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_privacy_settings (
  user_id                 UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  is_private_account      BOOLEAN NOT NULL DEFAULT FALSE,
  dm_policy               VARCHAR(20) NOT NULL DEFAULT 'EVERYONE'
                          CHECK (dm_policy IN ('EVERYONE', 'FOLLOWERS_ONLY', 'NOBODY')),
  mention_policy          VARCHAR(20) NOT NULL DEFAULT 'EVERYONE'
                          CHECK (mention_policy IN ('EVERYONE', 'FOLLOWING', 'NOBODY')),
  show_online_status      BOOLEAN NOT NULL DEFAULT TRUE,
  discoverable_by_contact BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE user_follows (
  follower_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  following_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        VARCHAR(16) NOT NULL CHECK (status IN ('ACTIVE', 'PENDING')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at   TIMESTAMPTZ,
  PRIMARY KEY (follower_id, following_id),
  CONSTRAINT chk_no_self_follow CHECK (follower_id <> following_id)
);
CREATE INDEX idx_user_follows_following_status ON user_follows (following_id, status, created_at DESC);

CREATE TABLE user_blocks (
  blocker_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT chk_no_self_block CHECK (blocker_id <> blocked_id)
);

CREATE TABLE user_mutes (
  muter_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mute_posts   BOOLEAN NOT NULL DEFAULT TRUE,
  mute_stories BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (muter_id, muted_id),
  CONSTRAINT chk_no_self_mute CHECK (muter_id <> muted_id)
);

CREATE TABLE moderation_reports (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type     VARCHAR(24) NOT NULL CHECK (target_type IN (
                    'USER','POST','COMMENT','STORY','REEL','VIDEO','CHANNEL','MESSAGE','COMMUNITY','EVENT'
                  )),
  target_id       UUID NOT NULL,
  reason_code     VARCHAR(32) NOT NULL,
  notes           VARCHAR(1000),
  status          VARCHAR(24) NOT NULL DEFAULT 'OPEN'
                  CHECK (status IN ('OPEN', 'IN_REVIEW', 'ACTION_TAKEN', 'DISMISSED')),
  priority        VARCHAR(16) NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'HIGH', 'URGENT')),
  reviewed_by     UUID REFERENCES users(id),
  resolution_note TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at     TIMESTAMPTZ
);
CREATE UNIQUE INDEX uq_open_report_per_reporter ON moderation_reports (reporter_id, target_type, target_id)
  WHERE status IN ('OPEN', 'IN_REVIEW');
```

---

## 5. Security & Caching Rules

1. **Privacy Gate Enforcement**: All profile sub-queries (followers list, posts tab, tagged mentions, story rings) evaluate `(viewer_id, target_id)` block symmetry AND `is_private_account` acceptance **server-side** before returning data. Never rely on UI hiding.
2. **PII Isolation**: `email`, `phone_e164`, and `dob` are NEVER returned in `PublicProfileDto` or search indexes. Contact discovery (`discoverable_by_contact`) compares hashed phone numbers only when explicitly opted in.
3. **Redis Graph Cache**: Maintain per-user `blocked_set:<userId>` (`TTL 10m`, invalidated immediately on block/unblock) to fast-filter feed queries, comments, and search results in memory before DB fallback.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `M05 Profile` (`574e425cd919484e8537b8381b6bf1158`) & `M05 Profile (Dark)` (`7c8469b7e55d499c86377ddafc165ccb`) — Light & Dark parity already designed.
  - `P01 Edit Profile` (`2539f6fafad641408e39e176b0499665`), `P02 Other Member & States` (`3e3e92c10a2146d8a02236fc007eff38` — Private lock state, Follow/Requested/Following/Blocked states), `P06 All Tools & Settings` (`c0aae7ee7efc405fbfd9cb42a61c0031`), `F05 Report Flow & Removal Placeholder` (`9c13b1501adb49088a737ea4a9c2570b`).
- **Gap Screens**: `P03 Followers/Following & Blocked Accounts List` (both Light & Dark) + Dark variants for `P01`, `P02`, `P06`, `F05`.
- **Design Tokens**: Surface `#FFFFFF` (Light) / `#161D26` (Dark), hairline `1px` `#E3E8EF` / `#273244` row dividers, `48px` row touch targets, zero fake verified badges next to display names, Devanagari script support in `display_name` and `bio`.
