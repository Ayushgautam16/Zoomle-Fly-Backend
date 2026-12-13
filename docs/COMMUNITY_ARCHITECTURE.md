# Community Architecture (Groups, Roles & Moderation) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Communities (`M04`, `G01`–`G04`): Public/Private Communities, Roles, Join Requests, Moderation, Community Feeds  
**Excluded Scope**: Group Chat / Group Audio/Video Conferencing, Local Business Directory

---

## 1. Purpose & Functional Scope

Zoomle Fly Communities are topic- or interest-based spaces (e.g., Pokhara Photography, Nepali Tech Learners, Jabalpur Foodies) where members share posts and engage in structured discussions.
- **Privacy Types**: `PUBLIC` (anyone can view and join immediately) or `PRIVATE` (non-members see cover/description/member count only; posts require membership approval).
- **Roles**: `OWNER`, `ADMIN`, `MODERATOR`, `MEMBER`.
- **Moderation**: Pending post approval queue (optional per community), member mute/ban within community, report handling, ownership transfer.

---

## 2. State Machines & Membership Workflows

### 2.1 Community Membership State Machine

```mermaid
stateDiagram-v2
    [*] --> ACTIVE_MEMBER: Join PUBLIC community
    [*] --> PENDING_APPROVAL: Request to join PRIVATE community
    PENDING_APPROVAL --> ACTIVE_MEMBER: Admin/Mod approves request
    PENDING_APPROVAL --> REJECTED: Admin/Mod declines OR user cancels
    ACTIVE_MEMBER --> MUTED_IN_COMMUNITY: Mod mutes member (can read, cannot post/comment)
    MUTED_IN_COMMUNITY --> ACTIVE_MEMBER: Mute expires or Mod unmutes
    ACTIVE_MEMBER --> BANNED_FROM_COMMUNITY: Admin/Mod bans member
    BANNED_FROM_COMMUNITY --> [*]: Admin unbans (returns to non-member)
    ACTIVE_MEMBER --> LEFT: Member leaves community (G04)
```

### 2.2 Community Posting & Moderation Workflow (`G01`–`G03`)
1. **Creation (`G02`)**: Any active member creates a community (`POST /api/v1/communities`) with unique `slug`, `name`, `description`, `category`, `privacy` (`PUBLIC`|`PRIVATE`), `requirePostApproval` (`boolean`), and optional cover/icon media. Creator is atomically inserted into `community_members` with `role = 'OWNER'`.
2. **Community Feed (`G01`)**: Uses `posts` with `community_id = :id` and `visibility = 'COMMUNITY'`, ordered by pinned posts first (`is_pinned_in_community DESC, created_at DESC`), excluding posts from globally blocked users.
3. **Post Approval Queue**: When `require_post_approval = true` and author role is `MEMBER`, newly created posts enter `community_post_status = 'PENDING_MOD'` and only enter the community feed once approved by `MODERATOR`/`ADMIN`/`OWNER`.
4. **Role & Safety Rules (`G03`, `G04`)**:
   - `OWNER` cannot leave (`G04`) until transferring `OWNER` role to another `ADMIN` (`409 TRANSFER_OWNERSHIP_REQUIRED`) or archiving the community.
   - `MODERATOR` can mute/ban `MEMBER`, approve/remove community posts, and approve join requests, but cannot demote `ADMIN`/`OWNER`.

---

## 3. REST API Contract (`/api/v1/communities/*`)

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/communities` | Required | No | `tab=DISCOVER\|JOINED`, `category?`, `q?`, `cursor?` | `200` Paginated `CommunitySummaryDto[]` |
| `POST /api/v1/communities` | Required | Required | `slug`, `name`, `description`, `category`, `privacy`, `requirePostApproval`, `rules[]` | `201` `CommunityDto` |
| `GET /api/v1/communities/:slugOrId` | Required | No | — | `200` `CommunityDetailDto` |
| `PATCH /api/v1/communities/:id` | Required (Owner/Admin) | No | `name?`, `description?`, `privacy?`, `requirePostApproval?`, `rules?` | `200` `CommunityDto` |
| `POST /api/v1/communities/:id/join` | Required | Required | `answersJson?` | `200` `{ membershipStatus: 'ACTIVE' \| 'PENDING' }` |
| `DELETE /api/v1/communities/:id/leave` | Required | No | — | `204` No Content |
| `GET /api/v1/communities/:id/feed` | Required | No | `cursor?`, `limit=20` | `200` Paginated `PostDto[]` |
| `GET /api/v1/communities/:id/members` | Required (Member if Private) | No | `role?`, `status=ACTIVE\|PENDING\|BANNED`, `cursor?` | `200` Paginated `CommunityMemberDto[]` |
| `POST /api/v1/communities/:id/members/:userId/approve` | Required (Mod+) | No | — | `200` `{ status: 'ACTIVE' }` |
| `PATCH /api/v1/communities/:id/members/:userId/role` | Required (Owner/Admin) | No | `role` (`ADMIN`\|`MODERATOR`\|`MEMBER`) | `200` `CommunityMemberDto` |
| `POST /api/v1/communities/:id/members/:userId/moderate` | Required (Mod+) | No | `action` (`MUTE`\|`UNMUTE`\|`BAN`\|`UNBAN`), `durationHours?`, `reason` | `200` `CommunityMemberDto` |
| `POST /api/v1/communities/:id/posts/:postId/pin` | Required (Mod+) | No | `pinned: boolean` | `200` `{ pinned }` |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE communities (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id              UUID NOT NULL REFERENCES users(id),
  slug                  VARCHAR(48) NOT NULL,
  name                  VARCHAR(100) NOT NULL,
  description           VARCHAR(1500) NOT NULL DEFAULT '',
  category              VARCHAR(40) NOT NULL,
  privacy               VARCHAR(16) NOT NULL DEFAULT 'PUBLIC' CHECK (privacy IN ('PUBLIC', 'PRIVATE')),
  require_post_approval BOOLEAN NOT NULL DEFAULT FALSE,
  avatar_media_id       UUID,
  banner_media_id       UUID,
  rules_json            JSONB NOT NULL DEFAULT '[]'::jsonb,
  status                VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
  members_count         INTEGER NOT NULL DEFAULT 1 CHECK (members_count >= 0),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_communities_slug_lower ON communities (LOWER(slug)) WHERE status <> 'ARCHIVED';

CREATE TABLE community_members (
  community_id  UUID NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role          VARCHAR(16) NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('OWNER', 'ADMIN', 'MODERATOR', 'MEMBER')),
  status        VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING', 'ACTIVE', 'MUTED', 'BANNED')),
  muted_until   TIMESTAMPTZ,
  joined_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (community_id, user_id)
);
CREATE INDEX idx_community_members_status ON community_members (community_id, status, role);

CREATE TABLE community_moderation_logs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id  UUID NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  actor_id      UUID NOT NULL REFERENCES users(id),
  target_type   VARCHAR(16) NOT NULL CHECK (target_type IN ('USER', 'POST', 'SETTINGS')),
  target_id     UUID NOT NULL,
  action        VARCHAR(32) NOT NULL,
  reason        VARCHAR(500),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

---

## 5. Security & Boundary Rules

1. **Private Community Leak Prevention**: Posts with `community_id IS NOT NULL` on `PRIVATE` communities are NEVER inserted into public `feed:hot:*` pools and return `403 COMMUNITY_MEMBERSHIP_REQUIRED` on direct `GET /api/v1/posts/:postId` if caller is not an `ACTIVE` or `MUTED` member.
2. **Last-Owner Invariant**: Partial unique index `CREATE UNIQUE INDEX uq_community_owner ON community_members (community_id) WHERE role = 'OWNER'` guarantees every community always has exactly one owner.
3. **Immutable Audit Log**: Every ban, mute, role promotion, and post removal inside a community writes to `community_moderation_logs`.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `M04 Communities` (`cd8cd74b22f24301b51b86fa0b1502a9` Light / `34cdefdaab5a4c07b9b835e12bccb55b` Dark).
  - `G01 Community Detail & Feed` (`0863e30e057e41c08fda9ca4cd481c21`), `G02 Create Community` (`16bcdf5399844527bddf9927c46bfbf9`), `G03 Community Members & Moderation` (`3015357e036d4c9a98632f076748df4b`), `G04 Community Settings & Leave` (`95a467720b734b6faf58d2671df833f7`).
- **Gap Screens**: Dark mode variants for `G01–G04` and Desktop Web Communities hub/detail layouts (`W_COMMUNITIES`).
