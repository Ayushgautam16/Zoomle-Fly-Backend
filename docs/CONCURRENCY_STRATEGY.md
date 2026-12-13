# Zoomle Fly — Concurrency & Data Integrity Strategy

## 1. Core Concurrency Hazards & Controls

Zoomle Fly handles several high-contention and financially sensitive workflows where race conditions could oversell seats, double-credit rewards, duplicate messages, or corrupt ledgers. Every hazard below is mitigated at the **PostgreSQL constraint and transaction level**, never solely in application memory.

---

## 2. Pattern-by-Pattern Implementation

### 2.1 Event Seat Capacity (`SELECT ... FOR UPDATE`)
- **Hazard**: 100 users tap "Register" simultaneously for an event with 5 remaining seats.
- **Control**:
  ```sql
  BEGIN;
  SELECT id, capacity, registered_count, status
  FROM events
  WHERE id = $1
  FOR UPDATE;
  -- Verify status = 'published' AND registered_count < capacity
  INSERT INTO event_registrations (id, event_id, user_id, ticket_code, status)
  VALUES ($2, $1, $3, $4, 'confirmed');
  UPDATE events SET registered_count = registered_count + 1 WHERE id = $1;
  COMMIT;
  ```
- **Defense-in-Depth**: Table-level `CHECK (registered_count <= capacity)` guarantees capacity can never be violated even by a buggy migration or admin script.

### 2.2 Google AdMob SSV Reward Granting (Unique `transaction_id` + Row Lock)
- **Hazard**: Google retries an SSV callback due to network timeout, or two callbacks arrive milliseconds apart for the final ad view in a tier (`2/3/5 ads -> 10/20/30 min`).
- **Control**:
  1. Verify ECDSA P-256 SHA-256 signature before opening any DB write transaction.
  2. Inside `BEGIN ... COMMIT`:
     - Attempt `INSERT INTO admob_reward_events (..., transaction_id, ...) ON CONFLICT (transaction_id) DO NOTHING RETURNING id`. If 0 rows returned, return `200 OK` immediately (idempotent replay).
     - Lock the user's `admob_reward_sessions` row with `SELECT ... FOR UPDATE`, increment `verified_views`.
     - If `verified_views >= required_views` and session not yet `completed`, lock `ad_free_passes` (`FOR UPDATE` or `INSERT ... ON CONFLICT (user_id) DO UPDATE`), extend `expires_at = GREATEST(COALESCE(ad_free_passes.expires_at, NOW()), NOW()) + make_interval(mins => $grant_minutes)` capped at `NOW() + max_ad_free_cap_minutes`, and mark session `completed`.
     - Insert `outbox_events` (`reward.updated`) to push Socket.IO confirmation to `user:{userId}`.

### 2.3 Payment Webhooks & INR/NPR Ledgers (Idempotency + Atomic Capture)
- **Hazard**: Razorpay/Cashfree or eSewa/Khalti sends duplicate webhooks while client also triggers `/payments/verify`.
- **Control**:
  - `INSERT INTO payment_webhook_events (gateway, provider_event_id, ...) ON CONFLICT (gateway, provider_event_id) DO NOTHING`.
  - Lock `payment_orders` row with `SELECT ... FOR UPDATE`; if `status = 'paid'`, short-circuit safely without double-writing `currency_ledgers` or extending `user_subscriptions` twice.
  - Strictly enforce `CHECK ((region_ledger = 'IN' AND currency = 'INR') OR (region_ledger = 'NP' AND currency = 'NPR'))`.

### 2.4 1:1 Conversation Creation & Message Deduplication
- **Hazard**: Two users click "Message" each other simultaneously, creating two separate 1:1 threads; or mobile client retries `message.send`.
- **Control**:
  - Canonical pair key `direct_pair_key = LEAST(u1::text, u2::text) || ':' || GREATEST(u1::text, u2::text)` with `UNIQUE` index (`INSERT ... ON CONFLICT (direct_pair_key) DO UPDATE SET ... RETURNING id`).
  - Messages enforce `UNIQUE (conversation_id, sender_id, client_message_id)` so retries return the existing persisted message ID.

### 2.5 Social Counters & Likes (`ON CONFLICT` + Atomic Increment)
- **Hazard**: Double-tap "Like" or concurrent likes desynchronize `posts.likes_count`.
- **Control**:
  - `INSERT INTO post_likes (user_id, post_id) ON CONFLICT DO NOTHING RETURNING 1`. Only increment `posts.likes_count = likes_count + 1` when `ROW_COUNT = 1`. Similarly, `DELETE FROM post_likes ... RETURNING 1` decrements only when a row was actually deleted (`GREATEST(0, likes_count - 1)`).

### 2.6 Dalle AI Daily Quota Enforcement
- **Hazard**: Concurrent prompts bypass daily Free limit (e.g., 15/day).
- **Control**: Atomic PostgreSQL upsert `INSERT INTO ai_usage_quotas (user_id, usage_date, prompts_used) VALUES ($1, CURRENT_DATE, 1) ON CONFLICT (user_id, usage_date) DO UPDATE SET prompts_used = ai_usage_quotas.prompts_used + 1 WHERE ai_usage_quotas.prompts_used < $limit RETURNING prompts_used`. If 0 rows returned → HTTP `429 AI_QUOTA_EXCEEDED`.

### 2.7 Bidirectional Block & Follow Severing
- **Control**: `BlocksService` acquires advisory/row locks in canonical user-ID order (`LEAST(a, b)` then `GREATEST(a, b)`) to avoid deadlocks when User A and User B block each other at the exact same millisecond, then deletes both follow edges and adjusts counts atomically.
