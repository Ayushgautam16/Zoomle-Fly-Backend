# Social Feed & Search Architecture — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Home Feed, Following Feed, Explore/Search, AdMob Native Feed Slots (5 & 10), Custom Ad Injection

---

## 1. Purpose & Design Goals

The Social Feed is the primary discovery surface across `Zoomle-Fly-Mobile` (`M01 Home`) and `Zoomle-Fly-Web` (`W01 Desktop Home`). It blends organic posts (text, image, video, reposts, thread roots, community highlights) with **monetization slots** while enforcing strict privacy, block/mute filtering, and zero duplicate items across cursor pages.

### Feed Surfaces
1. **Home ("For You" / Ranked Blend)**: Combines followed accounts, joined communities, language-matched regional content (`en` / `hi` / `ne`, `IN` / `NP`), and freshness-decayed engagement.
2. **Following (Chronological)**: Strict reverse-chronological posts & reposts from followed users and subscribed channels (`user_follows.status = 'ACTIVE'`).
3. **Explore & Search (`P04`)**: Trending hashtags, category filters, and unified full-text / trigram search across People, Posts, Channels, Communities, Courses, and Events.

---

## 2. Ranking, Ad Interleaving & Cursor Pagination Workflow

### 2.1 Feed Hydration Pipeline (`GET /api/v1/feed/home`)
1. **Request Context**: Authenticated `user_id`, `tab` (`FOR_YOU` | `FOLLOWING`), `cursor` (opaque Base64 `{ score, createdAt, id }`), `limit` (default `20`, max `30`), `adFreeActive` (derived server-side from Subscriptions OR active Rewarded Ad-Free Reels window — note: Ad-Free Reels waives Reels ads, while Premium Subscription waives **all** Feed/Banner/Interstitial ads).
2. **Candidate Generation**:
   - **Following**: Pull from Redis ZSET `feed:following:<userId>` (fan-out-on-write for users with < 10k followers; fan-out-on-read merged for high-follower accounts) with PostgreSQL keyset fallback.
   - **For You**: Blend Redis regional ranked pool (`feed:pool:<country>:<locale>`) + recent posts from `user_follows` + joined `community_members`.
3. **Hard Safety Filters**:
   - Exclude authors in `user_blocks` (bidirectional) and `user_mutes` (`mute_posts = true`).
   - Exclude `status <> 'PUBLISHED'` and private authors where viewer is not an active follower.
   - Exclude posts already reported by the viewer (`moderation_reports`).
4. **Ad Slot Interleaving (Server-Controlled Slot Manifest)**:
   - **Strict AdMob Native Feed Rule (Quotation Requirement)**: On organic feed positions **`5` and `10`** (and repeating cadence per feed page only if configured by Super Admin `ad_configs`, minimum 5/10 anchors on page 1), the backend emits deterministic ad-slot markers in the feed response metadata (`adSlots: [{ afterIndex: 4, slotType: 'ADMOB_NATIVE' | 'CUSTOM_AD', customAd?: CustomAdCreativeDto }]`).
   - If the user holds an active **Premium Subscription**, `adSlots` is empty (`[]`) — zero ads injected.
   - If a **Custom Ad** (location/category targeted, active manual campaign) wins the slot allocation rule (configurable priority between Custom Ads vs AdMob mediation in `ad_configs`), the API returns the signed Custom Ad creative payload directly; otherwise the client renders Google AdMob Native Ad at slot 5 & 10.

### 2.2 Search Workflow (`P04 Search & Explore`)
- Uses PostgreSQL `pg_trgm` + `tsvector` (`simple` dictionary so English, Hindi Devanagari, and Nepali Devanagari tokenize cleanly without stemming corruption) with cursor pagination.
- Enforces block filtering and private-account boundary checks on every result row.

---

## 3. REST API Contract

| Method & Path | Auth | Query / Body | Response |
|---|---|---|---|
| `GET /api/v1/feed/home` | Required | `tab=FOR_YOU\|FOLLOWING`, `cursor?`, `limit=20` | `200` `{ items: FeedItemDto[], adSlots: FeedAdSlotDto[], nextCursor }` |
| `GET /api/v1/feed/explore` | Required | `category?`, `locale?`, `cursor?`, `limit=20` | `200` `{ items: FeedItemDto[], trendingTopics: TopicDto[], nextCursor }` |
| `GET /api/v1/search` | Required | `q` (min 2 chars), `type=ALL\|USERS\|POSTS\|CHANNELS\|COMMUNITIES\|COURSES\|EVENTS`, `cursor?` | `200` `{ users?, posts?, channels?, communities?, courses?, events?, nextCursor }` |
| `POST /api/v1/feed/impressions` | Required | `{ postIds: UUID[], surface: 'HOME'\|'EXPLORE' }` | `202` `{ accepted: number }` (async BullMQ aggregation) |

---

## 4. Database & Redis Architecture

```sql
-- Materialized / maintained feed index table for keyset pagination & ranking
CREATE TABLE feed_entries (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id         UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id    UUID,
  country_code    CHAR(2) NOT NULL,
  locale          VARCHAR(5) NOT NULL,
  visibility      VARCHAR(16) NOT NULL CHECK (visibility IN ('PUBLIC', 'FOLLOWERS', 'COMMUNITY')),
  base_score      DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL,
  CONSTRAINT uq_feed_entry_post UNIQUE (post_id)
);

CREATE INDEX idx_feed_entries_public_rank
  ON feed_entries (country_code, locale, base_score DESC, created_at DESC, id DESC)
  WHERE visibility = 'PUBLIC';

CREATE INDEX idx_feed_entries_author_chrono
  ON feed_entries (author_id, created_at DESC, id DESC);
```

- **Redis Keys**:
  - `feed:following:<userId>` — ZSET (`postId -> epochMs`), capped at `1000` entries via `ZREMRANGEBYRANK`, TTL `7d`.
  - `feed:hot:<country>:<locale>` — ZSET refreshed every `60s` by BullMQ worker `feed-ranker` using time-decay score: `(likes*1 + comments*2.5 + reposts*3) / pow(ageHours + 2, 1.5)`.
  - `search:ratelimit:<userId>` — max `60` search requests / min.

---

## 5. Security & Performance Guardrails

1. **No Private Leakage in Fan-Out**: When a user switches `is_private_account` from `false` to `true`, `feed_entries.visibility` updates to `'FOLLOWERS'` and a BullMQ job purges their posts from `feed:hot:*` within seconds.
2. **Server-Authoritative Ad Suppression**: Premium ad-free status is verified exclusively from active `subscriptions` rows in PostgreSQL/Redis cache, never from a client query flag like `?adFree=true`.
3. **N+1 Prevention**: Feed hydration batches author profiles, viewer like/repost/bookmark booleans, and media signed URLs in 4 constant-time `WHERE id = ANY($1)` queries regardless of page size.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - Mobile: `M01 Home` (`dcce292c1b5c47a5b03de6b7e42393e6`) & `M01 Home (Dark)` (`3455177850af4fe995bf8a916783a28a`).
  - Desktop Web: `W01 Desktop Home` (`43aa8fbef0c84c55bd3c19122f8d514b`) & `W01 Desktop Home (Dark)` (`09dbb4313caa4b51b1d603f36823cf56`).
  - Search & Explore: `P04 Search & Explore` (`bb4a73da184c4bc2b9f07f8fcb99bcf6`).
- **Layout & Component Parity**:
  - Desktop (`≥ 1024px`) centers the primary feed within a `640px` max-width reading column over `#F6F8FB` (Light) / `#0F1419` (Dark).
  - Posts render as full-width `#FFFFFF` / `#161D26` rows separated by `1px solid #E3E8EF` / `#273244` hairlines — no floating drop-shadow cards.
  - Media inside feed items uses `0px` border radius with `12px` vertical spacing to `16px/24px` caption and `12px/16px` metadata.
  - Native AdMob / Custom Ad slots at index 5 and 10 must carry a clear `Sponsored` / `Ad` pill in `label-sm` (`12px/16px`), matching the flat hairline aesthetic in both Light and Dark themes.
- **Gap Screens**: Dark mode variant of `P04 Search & Explore`, plus Desktop (`W02` Search/Explore) web layouts.
