# Zoomle Fly — Realtime Events Specification (Socket.IO)

## 1. Transport & Scaling Architecture
- **Engine**: Socket.IO v4 mounted on `apps/api` under namespace `/realtime` (and path `/socket.io`).
- **Horizontal Scaling**: `@socket.io/redis-adapter` backed by Redis 7+ Pub/Sub so WebSocket emits on API Pod A deliver seamlessly to sockets connected to API Pod B.
- **Transport Order**: `['websocket', 'polling']` (prefer WebSocket on mobile/web; graceful polling fallback behind strict proxies).

---

## 2. Handshake Authentication & Authorization
1. Client connects with `auth: { token: "<customer-access-jwt>" }` (Customer Web or Mobile; **Super Admin and Advertiser dashboards do not connect to customer chat sockets**).
2. `RealtimeGateway.handleConnection()` verifies the JWT signature, checks `aud === 'zoomle-customer'`, verifies the user is not `suspended` or `deleted`, and attaches `socket.data.userId`.
3. On authentication failure, the server emits `auth.error` (`UNAUTHORIZED`) and immediately calls `socket.disconnect(true)`.
4. **Automatic Room Binding**: On connect, the server joins `user:{userId}` (private inbox/notifications/reward updates) and tracks online presence in Redis (`presence:user:{userId}` with TTL `45s`, refreshed on heartbeat).

---

## 3. Room Topology

| Room Pattern | Join Authorization | Purpose |
| :--- | :--- | :--- |
| `user:{userId}` | Authenticated `userId` only | Real-time notifications, unread counters, `reward.updated` (AdMob SSV completion), `video.ready`, forced session logout |
| `conv:{conversationId}` | Verified participant in `conversation_participants` (1:1 only) | Typing indicators, delivery/read updates, live 1:1 message stream |

> **Security Rule**: Clients NEVER supply `userId` as an authoritative room join parameter; `socket.data.userId` from the verified JWT is always used. Joining `conv:{conversationId}` queries `conversation_participants` and `user_blocks` before `socket.join()`.

---

## 4. Client → Server Events

| Event | Payload | Server Validation & Action | Ack Response |
| :--- | :--- | :--- | :--- |
| `conversation.join` | `{ conversationId }` | Verifies 1:1 membership & non-blocked state; joins `conv:{conversationId}` | `{ ok: true, lastSeqAt }` |
| `conversation.leave` | `{ conversationId }` | Leaves `conv:{conversationId}` | `{ ok: true }` |
| `message.send` | `{ conversationId, clientMessageId, messageType, body?, attachmentAssetIds?, sharedRef? }` | Checks block & **Messaging Lock** (`everyone` / `followers_only` / `locked`), deduplicates by `(conversationId, senderId, clientMessageId)`, persists to PG, emits `message.new` to `conv:{conversationId}` & `user:{recipientId}`, queues push via Outbox if recipient offline | `{ ok: true, messageId, createdAt, deduplicated }` |
| `message.delivered` | `{ conversationId, messageIds[] }` | Updates `messages.delivery_status = 'delivered'` where `'sent'`; notifies sender | `{ ok: true }` |
| `message.read` | `{ conversationId, lastReadMessageId }` | Updates `conversation_participants.unread_count = 0` & `messages.delivery_status = 'read'`; emits `message.read_receipt` | `{ ok: true }` |
| `typing.start` / `typing.stop` | `{ conversationId }` | Broadcasts ephemeral typing state to other participant (rate-limited max 1/sec) | None |
| `presence.ping` | `{}` | Refreshes Redis `presence:user:{userId}` TTL (45s) | `{ ok: true }` |

---

## 5. Server → Client Events

| Event | Target Room | Payload | Trigger Source |
| :--- | :--- | :--- | :--- |
| `message.new` | `conv:{id}` & `user:{recipientId}` | Full serialized message DTO (`id`, `clientMessageId`, `senderId`, `body`, `attachments`, `createdAt`) | `MessagingService` |
| `message.read_receipt` | `conv:{id}` | `{ conversationId, readerId, lastReadMessageId, readAt }` | `message.read` |
| `typing.update` | `conv:{id}` | `{ conversationId, userId, isTyping }` | `typing.start` / `stop` |
| `notification.new` | `user:{userId}` | Notification DTO + updated `unreadNotificationsCount` | Outbox → `worker` → Redis Pub/Sub |
| `reward.updated` | `user:{userId}` | `{ sessionId, verifiedViews, requiredViews, adFreePassExpiresAt }` | `AdmobSsvService` upon verified Google SSV |
| `video.ready` | `user:{userId}` | `{ assetId, videoId, status, hlsManifestUrl }` | `media-worker` completion |
| `session.revoked` | `user:{userId}` | `{ reason }` | Password reset / Admin suspension |

---

## 6. Idempotency & Reconnect Synchronization

1. **Idempotent Send**: Mobile and Web clients generate a UUIDv4 `clientMessageId` before emitting `message.send`. If a network drop interrupts the ACK and the client retries `message.send`, PostgreSQL's `UNIQUE (conversation_id, sender_id, client_message_id)` constraint catches the retry and returns the original `messageId` with `deduplicated: true` without firing duplicate pushes.
2. **Reconnect Gap Recovery**: Upon Socket.IO `'connect'` after disconnect, clients call:
   - `GET /api/v1/conversations?cursor=...` (refresh unread counts & latest message timestamps)
   - `GET /api/v1/conversations/{activeConvId}/messages?after={lastSeenCreatedAt}` (fetch missed messages while disconnected)
   - `GET /api/v1/notifications?unreadOnly=true` and `GET /api/v1/ads/config` (sync any SSV reward completed while backgrounded).
