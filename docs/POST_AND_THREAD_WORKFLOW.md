# Post, Repost, Comment & Thread Workflow — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Text/Image/Video Posts, Likes, Comments, Reposts, Threads (`F01`–`F05`)  
**Excluded Scope**: Automatic UGC Translation (posts render in author's original text)

---

## 1. Purpose & Content Types

Supports creation, interaction, moderation, and deletion of:
- **Standard Posts**: Text-only, single/multi-image (up to 4 images), or feed video (up to 10 min; longer videos route to Long Video Library).
- **Threads**: Multi-part sequential posts authored together (`thread_root_id`, `thread_position >= 1`) or threaded comment replies (`parent_comment_id`).
- **Reposts & Quote Reposts**: Pure repost (`repost_of_post_id` with null body) or Quote Repost (`repost_of_post_id` + body/media).

---

## 2. State Machines & Workflows

### 2.1 Post Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> DRAFT: Client composer save (optional)
    DRAFT --> PROCESSING_MEDIA: Submit post with unready video/images
    [*] --> PROCESSING_MEDIA: Direct submit with video upload
    [*] --> PUBLISHED: Direct submit text/ready images
    PROCESSING_MEDIA --> PUBLISHED: Media transcode & safety scan OK
    PROCESSING_MEDIA --> FAILED_MEDIA: Virus scan / transcode failure (F02 retry)
    FAILED_MEDIA --> PROCESSING_MEDIA: User retries upload
    PUBLISHED --> HIDDEN_BY_MODERATION: Super Admin / auto-threshold hide (F05)
    HIDDEN_BY_MODERATION --> PUBLISHED: Appeal approved
    PUBLISHED --> DELETED: Author or Admin hard/soft delete
    HIDDEN_BY_MODERATION --> DELETED: Admin confirms removal
```

### 2.2 Composer & Media Upload Workflow (`F01` → `F02`)
1. Client selects media → requests pre-signed S3/R2 upload URL (`POST /api/v1/media/presign`) with SHA-256 checksum, MIME type, and byte length.
2. Client uploads directly to object storage (`media-quarantine` prefix) with resumable progress (`F02`).
3. Client calls `POST /api/v1/posts` with `Idempotency-Key`, `bodyText`, `mediaIds[]`, `threadItems[]` (for multi-post threads), `communityId?`, and `visibility` (`PUBLIC` | `FOLLOWERS` | `COMMUNITY`).
4. Backend validates:
   - Mentioned `@usernames` exist and do not have `mention_policy = 'NOBODY'` or block against author.
   - If `communityId` is set, viewer is an active non-banned member of that community (and respects `posting_policy`).
   - All `mediaIds` belong to `author_id` and have `status IN ('UPLOADED', 'READY')`.
5. If video media is still `'PROCESSING'`, post enters `PROCESSING_MEDIA` and transitions to `PUBLISHED` automatically via BullMQ `media.ready` event; client receives WebSocket `post:status` update.

### 2.3 Likes, Bookmarks, Reposts & Threaded Comments (`F03`, `F04`)
- **Likes (`POST /api/v1/posts/:id/like`)**: Idempotent upsert into `post_likes` + atomic increment of `posts.likes_count` inside a transaction; enqueues `POST_LIKED` notification (batched/debounced to avoid spam).
- **Reposts (`POST /api/v1/posts/:id/repost`)**: Pure repost enforces unique `(user_id, repost_of_post_id) WHERE body_text IS NULL` to prevent spam-reposting the same post twice. Quote reposts create a new post node referencing `repost_of_post_id`. Cannot repost private-account or `COMMUNITY`-restricted posts outside their audience boundary.
- **Comments (`F03`)**: Supports 2-level materialized display (`root` comment + nested replies via `root_comment_id` and `parent_comment_id`, max depth guard `depth <= 5` in DB to prevent recursive rendering bombs).

---

## 3. REST API Contract

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `POST /api/v1/posts` | Required | Required | `bodyText?`, `mediaIds?`, `visibility`, `communityId?`, `repostOfPostId?`, `threadItems?` | `201` `PostDto` (or array for thread) |
| `GET /api/v1/posts/:postId` | Optional/Req | No | — | `200` `PostDetailDto` (includes parent/quote/thread context) |
| `PATCH /api/v1/posts/:postId` | Required (Owner) | No | `bodyText` (editable within 15 min window; marks `editedAt`) | `200` `PostDto` |
| `DELETE /api/v1/posts/:postId` | Required (Owner/Mod) | No | — | `204` No Content |
| `POST /api/v1/posts/:postId/like` | Required | No | — | `200` `{ liked: true, likesCount }` |
| `DELETE /api/v1/posts/:postId/like` | Required | No | — | `200` `{ liked: false, likesCount }` |
| `POST /api/v1/posts/:postId/repost` | Required | Required | `quoteText?`, `mediaIds?` | `201` `PostDto` |
| `DELETE /api/v1/posts/:postId/repost` | Required | No | — | `204` No Content (removes pure repost) |
| `POST /api/v1/posts/:postId/bookmark` | Required | No | — | `200` `{ bookmarked: true }` |
| `GET /api/v1/posts/:postId/comments` | Optional/Req | No | `parentCommentId?`, `sort=TOP\|NEWEST`, `cursor?` | `200` Paginated `CommentDto[]` |
| `POST /api/v1/posts/:postId/comments` | Required | Required | `bodyText`, `parentCommentId?`, `mediaId?` | `201` `CommentDto` |
| `DELETE /api/v1/comments/:commentId` | Required (Owner/PostOwner/Mod) | No | — | `204` No Content |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE posts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id      UUID,
  thread_root_id    UUID REFERENCES posts(id) ON DELETE SET NULL,
  thread_position   SMALLINT CHECK (thread_position IS NULL OR thread_position >= 1),
  repost_of_post_id UUID REFERENCES posts(id) ON DELETE SET NULL,
  body_text         VARCHAR(3000),
  locale_hint       VARCHAR(5),
  visibility        VARCHAR(16) NOT NULL DEFAULT 'PUBLIC'
                    CHECK (visibility IN ('PUBLIC', 'FOLLOWERS', 'COMMUNITY')),
  status            VARCHAR(24) NOT NULL DEFAULT 'PUBLISHED'
                    CHECK (status IN ('DRAFT', 'PROCESSING_MEDIA', 'FAILED_MEDIA', 'PUBLISHED', 'HIDDEN', 'DELETED')),
  likes_count       INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  comments_count    INTEGER NOT NULL DEFAULT 0 CHECK (comments_count >= 0),
  reposts_count     INTEGER NOT NULL DEFAULT 0 CHECK (reposts_count >= 0),
  edited_at         TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at        TIMESTAMPTZ,
  CONSTRAINT chk_post_has_content CHECK (
    COALESCE(LENGTH(TRIM(body_text)), 0) > 0 OR repost_of_post_id IS NOT NULL OR status = 'PROCESSING_MEDIA'
  )
);

CREATE UNIQUE INDEX uq_pure_repost_per_user
  ON posts (author_id, repost_of_post_id)
  WHERE repost_of_post_id IS NOT NULL AND body_text IS NULL AND status <> 'DELETED';

CREATE TABLE post_media (
  post_id     UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  media_id    UUID NOT NULL,
  sort_order  SMALLINT NOT NULL CHECK (sort_order BETWEEN 0 AND 3),
  PRIMARY KEY (post_id, media_id)
);

CREATE TABLE post_likes (
  post_id     UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);

CREATE TABLE post_comments (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id           UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  root_comment_id   UUID REFERENCES post_comments(id) ON DELETE CASCADE,
  parent_comment_id UUID REFERENCES post_comments(id) ON DELETE CASCADE,
  depth             SMALLINT NOT NULL DEFAULT 0 CHECK (depth BETWEEN 0 AND 5),
  body_text         VARCHAR(1500) NOT NULL CHECK (LENGTH(TRIM(body_text)) > 0),
  likes_count       INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  replies_count     INTEGER NOT NULL DEFAULT 0 CHECK (replies_count >= 0),
  status            VARCHAR(16) NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('PUBLISHED', 'HIDDEN', 'DELETED')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_post_comments_post_root ON post_comments (post_id, root_comment_id, created_at ASC);
```

---

## 5. Security & Moderation Checks

1. **XSS & Sanitization**: `body_text` is stored as plain UTF-8 text; hashtags (`#topic`) and mentions (`@user`) are parsed into structured entity spans server-side. Never render raw HTML from UGC.
2. **Privacy Boundary on Reposts & Quotes**: If post `P` has `visibility = 'FOLLOWERS'` (or `COMMUNITY`), any attempt to repost/quote `P` returns `403 REPOST_NOT_ALLOWED`. If `P` is later hidden or deleted, any Quote Repost referencing `P` renders the `F05` "Content unavailable / removed" tombstone placeholder instead of leaking `P`'s body.
3. **Rate Limits**: Max `30` posts/hour and `60` comments/hour per user (Redis token bucket) to throttle spam bots.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `M03 Create` (`4455e8bef8d74c85b9e7a369b7e96678` Light / `fa8d3f4701e147ddbf767613b0cb656e` Dark) — creation launcher.
  - `F01 Post Composer & Variants` (`d0b90909f9e84d59b944d6b1add36f12`), `F02 Upload Progress & Failure States` (`3acd979a9cca45ddb2be08ce238e716a`), `F03 Post Detail & Threaded Replies` (`e2a797e78455434f8939c6fa53e49a413`), `F04 Repost & Share Sheet` (`e9e4b0e7bf754b4f8d9ec5f2bcdc8600`), `F05 Report Flow & Removal Placeholder` (`9c13b1501adb49088a737ea4a9c2570b`).
- **Parity Rules**:
  - Media frames inside posts and quote previews use `0px` corner radius.
  - Thread connector lines use `2px` `#E3E8EF` (Light) / `#273244` (Dark).
  - Bottom sheets (`F04` Share/Repost, `F05` Report) use `#FFFFFF` (Light) / `#1E2733` (Dark) with `16px` top radius and `1px` top border, `48px` minimum row height.
  - Gap screens: Dark mode variants for `F01–F05` and Desktop modal/drawer equivalents.
