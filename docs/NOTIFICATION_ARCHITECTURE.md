# Notification Architecture (Push, In-App & WebSocket) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Real-Time Notifications, Preferences (`P05`), FCM/APNs Push Delivery, Transactional Outbox Fan-out

---

## 1. Purpose & Delivery Channels

Delivers timely, preference-respecting notifications across **three channels**:
1. **In-App Notification Center (`P05`)**: Cursor-paginated persistent feed with unread badge count, mark-read, and category preferences.
2. **Real-Time WebSocket (`Socket.IO`)**: Instant badge increment & toast delivery when user is actively connected on Web or Mobile foreground.
3. **Mobile Push (`FCM` for Android & `APNs` via FCM/direct APNs for iOS)**: Delivered asynchronously via BullMQ `notifications.push` worker when user is offline/backgrounded.

### Supported Event Categories
- `SOCIAL`: `FOLLOW_NEW`, `FOLLOW_REQUEST`, `FOLLOW_ACCEPTED`, `POST_LIKED`, `POST_COMMENTED`, `COMMENT_REPLIED`, `POST_REPOSTED`, `MENTIONED`
- `MESSAGING`: `DM_NEW_MESSAGE`, `DM_MESSAGE_REQUEST` *(subject to Messaging Lock privacy masking!)*
- `COMMUNITIES`: `COMMUNITY_JOIN_APPROVED`, `COMMUNITY_POST_APPROVED`, `COMMUNITY_ROLE_CHANGED`
- `LEARNING`: `COURSE_QUIZ_PASSED`, `LMS_CERTIFICATE_ISSUED`
- `EVENTS`: `EVENT_RSVP_CONFIRMED`, `EVENT_REMINDER_24H`, `EVENT_CANCELLED`, `EVENT_UPDATED`
- `CHALLENGES`: `CHALLENGE_BADGE_UNLOCKED`, `STREAK_MILESTONE`
- `MONETIZATION_SYSTEM`: `SUBSCRIPTION_RENEWED`, `SUBSCRIPTION_EXPIRING`, `AD_CAMPAIGN_APPROVED`, `AD_CAMPAIGN_REJECTED`, `SECURITY_ALERT`, `MODERATION_NOTICE`

---

## 2. Transactional Outbox & Aggregation Workflow

```mermaid
stateDiagram-v2
    [*] --> OUTBOX_PENDING: Domain mutation writes outbox_events in same PG tx
    OUTBOX_PENDING --> DISPATCHED: Outbox relay publishes to BullMQ
    DISPATCHED --> AGGREGATED: Dedupe / batch window (e.g., likes within 2m)
    AGGREGATED --> DELIVERED_IN_APP: Insert notifications row + Socket.IO emit
    DELIVERED_IN_APP --> PUSH_SENT: Push enabled & no active foreground socket
    DELIVERED_IN_APP --> PUSH_SUPPRESSED: Muted / quiet prefs / blocked actor
```

### Key Delivery Rules
1. **Transactional Outbox Pattern**: Domain services (Posts, Events, Messaging, Subscriptions) write to `outbox_events` inside the **same PostgreSQL transaction** as the business mutation. Zero lost notifications even if Redis temporarily restarts.
2. **Like & Comment Aggregation**: Repeated likes on the same post within a 120-second window aggregate into a single notification row (`"Aarav and 4 others liked your post"`) via `group_key = 'POST_LIKE:<postId>:<bucket>'` instead of spamming 50 separate pushes.
3. **Block & Mute Suppression**: Before persisting or pushing, worker re-checks `user_blocks` and `user_mutes`; if actor was blocked between mutation and dispatch, notification is dropped silently.
4. **Messaging Lock Push Redaction**: If `recipient` has `messaging_locks.enabled = true` AND `hide_previews = true`, push payload for `DM_NEW_MESSAGE` sends generic body `"You have a new message"` with **zero** sender name, **zero** avatar URL, and **zero** message snippet.

---

## 3. REST & Socket.IO Contract

### 3.1 REST Endpoints (`/api/v1/notifications/*`)
| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/notifications` | Required | No | `category?`, `unreadOnly?`, `cursor?`, `limit=25` | `200` `{ items: NotificationDto[], unreadCount, nextCursor }` |
| `POST /api/v1/notifications/:id/read` | Required | No | — | `200` `{ unreadCount }` |
| `POST /api/v1/notifications/read-all` | Required | No | `beforeTimestamp?` | `200` `{ unreadCount: 0 }` |
| `GET /api/v1/notifications/preferences` | Required | No | — | `200` `NotificationPreferencesDto` |
| `PATCH /api/v1/notifications/preferences` | Required | No | `pushEnabled`, `likes`, `comments`, `follows`, `messages`, `communities`, `events`, `challenges`, `quietHours?` | `200` `NotificationPreferencesDto` |
| `POST /api/v1/notifications/devices` | Required | Required | `deviceId`, `platform` (`ANDROID`\|`IOS`\|`WEB`), `pushToken`, `locale` | `200` `{ registered: true }` |
| `DELETE /api/v1/notifications/devices/:deviceId` | Required | No | — | `204` No Content (called on logout) |

### 3.2 Socket.IO Events
- Server emits `notification:new` (`{ notification, unreadCount }`) and `notification:unread_count` (`{ unreadCount }`) to room `user:<userId>`.

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE notification_preferences (
  user_id             UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push_enabled        BOOLEAN NOT NULL DEFAULT TRUE,
  in_app_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  likes_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  comments_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
  follows_enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  messages_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
  communities_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  events_enabled      BOOLEAN NOT NULL DEFAULT TRUE,
  challenges_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
  quiet_hours_start   TIME,
  quiet_hours_end     TIME,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE push_device_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id    VARCHAR(128) NOT NULL,
  platform     VARCHAR(16) NOT NULL CHECK (platform IN ('ANDROID', 'IOS', 'WEB')),
  push_token   TEXT NOT NULL,
  is_active    BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_id)
);

CREATE TABLE notifications (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id        UUID REFERENCES users(id) ON DELETE SET NULL,
  category        VARCHAR(24) NOT NULL,
  template_key    VARCHAR(64) NOT NULL,
  params_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  deep_link_path  VARCHAR(255) NOT NULL,
  group_key       VARCHAR(120),
  is_read         BOOLEAN NOT NULL DEFAULT FALSE,
  read_at         TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_recipient_feed ON notifications (recipient_id, created_at DESC, id DESC);
CREATE INDEX idx_notifications_unread_count ON notifications (recipient_id) WHERE is_read = FALSE;

CREATE TABLE outbox_events (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregate_type VARCHAR(40) NOT NULL,
  aggregate_id   UUID NOT NULL,
  event_type     VARCHAR(64) NOT NULL,
  payload_json   JSONB NOT NULL,
  published_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_outbox_unpublished ON outbox_events (created_at ASC) WHERE published_at IS NULL;
```

---

## 5. Security & Hygiene Rules

1. **Deep-Link Validation**: `deep_link_path` is strictly an internal relative route (e.g., `/posts/<uuid>`, `/events/<uuid>`) validated on client before navigation to prevent open-redirect / malicious URI schemes.
2. **Stale Token Pruning**: When FCM/APNs returns `UNREGISTERED` or `InvalidRegistration`, worker marks `push_device_tokens.is_active = false` immediately; logout deletes the device token row.
3. **Strict PII Hygiene**: Push notifications never include email addresses, phone numbers, or payment card details.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**: `P05 Notifications & Preferences` (`6d525a3a7e8540d1adeb3250a0f83f79`).
- **Parity Rules**:
  - Unread notification rows use subtle tint `#EAF1FF` (Light) / `#172554` (Dark) vs read `#FFFFFF` / `#161D26`, separated by `1px` `#E3E8EF` / `#273244` hairline rules.
  - Preference toggles use `48px × 48px` touch targets with `#1756D1` (Light) / `#3B82F6` (Dark) active track.
  - **Gap Screens**: Dark mode variant of `P05` and Desktop Web Notification Drawer/Page (`W_NOTIFICATIONS`).
