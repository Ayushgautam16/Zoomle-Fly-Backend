# 1-to-1 Messaging Architecture — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — One-to-One Real-Time Chat (Socket.IO + Redis Adapter), Message Requests, Media Sharing, Message Search (`C01`–`C03`)  
**Excluded Scope**: Group Messaging, Audio Calling, Video Calling, Group Conferencing

---

## 1. Purpose & Functional Scope

Zoomle Fly Messaging is strictly **1-to-1 direct messaging** between two individual member accounts (`participant_a_id < participant_b_id` canonical pair). Group chats, voice calls, and video calls are **excluded from scope** and MUST NOT be exposed in APIs or UI.

### Key Capabilities
- **Inbox & Message Requests (`C01`, `C03`)**: Conversations with non-followers (when `dm_policy = 'EVERYONE'`) land in `REQUEST_PENDING` until accepted; `dm_policy = 'FOLLOWERS_ONLY'` rejects non-follower initiation; `dm_policy = 'NOBODY'` rejects all new threads.
- **Real-Time Transport**: Socket.IO v4 with `@socket.io/redis-adapter` across horizontally scaled `apps/api` nodes.
- **Message Types**: `TEXT`, `IMAGE`, `VIDEO`, `STORY_REPLY`, `POST_SHARE`, `DELETED_TOMBSTONE`.
- **Delivery & Read Receipts**: `SENT` → `DELIVERED` → `READ`, plus ephemeral typing indicators (`typing:start` / `typing:stop`) and online/last-seen presence (respecting `user_privacy_settings.show_online_status`).
- **Message Search**: Full-text search scoped strictly to a conversation (`GET /api/v1/conversations/:id/messages/search?q=...`) or across unlocked inbox threads.

---

## 2. State Machines & Real-Time Flows

### 2.1 Conversation & Message Request State Machine

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: Initiator follows recipient OR recipient follows initiator
    [*] --> REQUEST_PENDING: Non-follower initiates (dm_policy = EVERYONE)
    REQUEST_PENDING --> ACTIVE: Recipient taps Accept (C03)
    REQUEST_PENDING --> DECLINED: Recipient taps Decline / Delete
    ACTIVE --> ARCHIVED: Participant archives locally
    ACTIVE --> BLOCKED: Either participant blocks the other
    BLOCKED --> ACTIVE: Blocker unblocks (if not deleted)
```

### 2.2 Idempotent Message Send Flow (`C02`)
1. Client generates `clientMessageId` (UUIDv4) and sends via REST `POST /api/v1/conversations/:conversationId/messages` (with `Idempotency-Key: clientMessageId`) OR Socket.IO `message:send` with ack callback.
2. Backend checks:
   - Caller is a participant in `conversations`.
   - Conversation is not `BLOCKED` and neither user has blocked the other.
   - If `conversation.status === 'REQUEST_PENDING'` and sender is the original initiator, enforce max `3` unanswered messages until recipient accepts (`403 REQUEST_WAIT_FOR_ACCEPT`).
   - If recipient has **Messaging Lock** enabled (`messaging_locks`), server still stores/delivers message safely, while suppressing preview snippets in push notifications (`New message` generic body)!
3. Inside PostgreSQL transaction:
   - Insert `messages` row (`UNIQUE (conversation_id, sender_id, client_message_id)` guarantees zero duplicate messages on retry).
   - Update `conversations.last_message_id`, `last_message_at`, and increment recipient's `unread_count` in `conversation_participants`.
4. Emit `message:new` to `user:<recipientId>` and `user:<senderId>` Socket.IO rooms; enqueue offline push notification via BullMQ if recipient has no active foreground socket.

---

## 3. REST & Socket.IO Contract

### 3.1 REST Endpoints (`/api/v1/conversations/*`)
| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/conversations` | Required | No | `bucket=INBOX\|REQUESTS\|ARCHIVED`, `cursor?` | `200` Paginated `ConversationDto[]` |
| `POST /api/v1/conversations` | Required | Required | `recipientUserId` | `200`/`201` `ConversationDto` (returns existing canonical 1:1 thread if present) |
| `POST /api/v1/conversations/:id/accept` | Required | No | — | `200` `{ status: 'ACTIVE' }` |
| `POST /api/v1/conversations/:id/decline` | Required | No | — | `204` No Content (hides/declines request) |
| `GET /api/v1/conversations/:id/messages` | Required | No | `beforeMessageId?`, `limit=30` | `200` `{ items: MessageDto[], nextCursor }` |
| `POST /api/v1/conversations/:id/messages` | Required | Required | `clientMessageId`, `type`, `bodyText?`, `mediaId?`, `replyToMessageId?` | `201` `MessageDto` |
| `POST /api/v1/conversations/:id/read` | Required | No | `lastReadMessageId` | `200` `{ readAt }` |
| `GET /api/v1/conversations/:id/messages/search` | Required | No | `q` (min 2 chars), `cursor?` | `200` Paginated `MessageDto[]` |
| `DELETE /api/v1/messages/:messageId` | Required | No | `scope=FOR_ME\|FOR_EVERYONE` (15m window for `FOR_EVERYONE`) | `204` No Content |

### 3.2 Socket.IO Namespace (`/ws`, JWT handshake auth)
- **Client → Server**: `conversation:join`, `typing:start`, `typing:stop`, `message:delivered`, `message:read`.
- **Server → Client**: `message:new`, `message:status` (`DELIVERED` | `READ`), `message:deleted`, `typing:update`, `conversation:updated`, `presence:update`.

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE conversations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_low_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_high_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  initiated_by     UUID NOT NULL REFERENCES users(id),
  status           VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
                   CHECK (status IN ('REQUEST_PENDING', 'ACTIVE', 'DECLINED', 'BLOCKED')),
  last_message_id  UUID,
  last_message_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_canonical_pair CHECK (user_low_id < user_high_id),
  CONSTRAINT uq_one_to_one_pair UNIQUE (user_low_id, user_high_id)
);

CREATE TABLE conversation_participants (
  conversation_id       UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id               UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unread_count          INTEGER NOT NULL DEFAULT 0 CHECK (unread_count >= 0),
  last_read_message_id  UUID,
  last_read_at          TIMESTAMPTZ,
  is_muted              BOOLEAN NOT NULL DEFAULT FALSE,
  is_archived           BOOLEAN NOT NULL DEFAULT FALSE,
  cleared_before_at     TIMESTAMPTZ,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE messages (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id     UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_message_id   UUID NOT NULL,
  message_type        VARCHAR(20) NOT NULL
                      CHECK (message_type IN ('TEXT', 'IMAGE', 'VIDEO', 'STORY_REPLY', 'POST_SHARE')),
  body_text           VARCHAR(4000),
  media_id            UUID,
  reference_id        UUID,
  reply_to_message_id UUID REFERENCES messages(id) ON DELETE SET NULL,
  delivered_at        TIMESTAMPTZ,
  deleted_for_all_at  TIMESTAMPTZ,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_message_idempotency UNIQUE (conversation_id, sender_id, client_message_id)
);
CREATE INDEX idx_messages_conv_created ON messages (conversation_id, created_at DESC, id DESC);
```

---

## 5. Security & Abuse Guardrails

1. **Canonical Pair Uniqueness**: `CHECK (user_low_id < user_high_id)` + `UNIQUE (user_low_id, user_high_id)` makes duplicate 1:1 threads mathematically impossible under concurrent sends.
2. **Socket Room Authorization**: On `conversation:join`, server queries `conversation_participants` and verifies `user_id` membership before joining the Socket.IO room.
3. **Messaging Lock Integration**: If `messaging_locks.enabled = true`, any `/conversations` or `/messages` REST/Socket fetch requires a valid short-lived `X-Messaging-Unlock-Token` (see `MESSAGING_LOCK_SECURITY.md`).

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `C01 Inbox & Message Requests` (`a367e2f742704bebaa816d07aa5c310a`), `C02 Chat Thread & Media` (`99a462e79014400fa02392d3c5fd93d8`), `C03 Message Request & Safety Controls` (`ac8c684bea9f498ba2c5f2716cdba949`).
- **Parity Rules**:
  - Outgoing bubbles use `#1756D1` / `#EAF1FF` (Light) or `#3B82F6` / `#172554` (Dark); incoming bubbles use `#F2F4F7` (Light) / `#1E2733` (Dark) with `1px` border — zero gradients or glassmorphism.
  - Inline image/video shares inside chat maintain `0px` media corners or tight flat framing with `48px` minimum tap targets on attachment & send controls.
  - **Gap Screens**: Dark mode variants for `C01–C03` and Desktop split-pane Chat Web layout (`W_CHAT`).
