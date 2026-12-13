# Zoomle Fly — Database Indexing Strategy

## 1. Indexing Principles

1. **Keyset Cursor Pagination First**: High-volume timeline tables (`posts`, `videos`, `messages`, `notifications`) use composite `(created_at DESC, id DESC)` or `(partition_key, created_at DESC, id DESC)` B-tree indexes so cursor pagination runs in $O(\log N)$ without `OFFSET` full scans.
2. **Partial Indexes for Hot Active Subsets**: Filter out soft-deleted, expired, or inactive rows directly inside index predicates (`WHERE deleted_at IS NULL`, `WHERE status = 'active'`, `WHERE read_at IS NULL`) to shrink index size and keep hot indexes resident in PostgreSQL `shared_buffers`.
3. **Case-Insensitive Identity Lookups**: Functional indexes on `LOWER(email)` and `LOWER(handle)` guarantee case-insensitive uniqueness and fast login/mention resolution.
4. **Trigram Search (`pg_trgm`)**: GIN trigram indexes accelerate `@handle` prefix/substring search and message search without needing an external search cluster for v1.

---

## 2. Critical Index Catalog by Domain

### 2.1 Identity & Social Graph
- `CREATE UNIQUE INDEX uq_users_email_lower ON users (LOWER(email)) WHERE email IS NOT NULL;`
- `CREATE UNIQUE INDEX uq_profiles_handle_lower ON user_profiles (LOWER(handle));`
- `CREATE INDEX idx_profiles_handle_trgm ON user_profiles USING GIN (LOWER(handle) gin_trgm_ops);`
- `CREATE INDEX idx_user_follows_following ON user_follows (following_id, follower_id);` (reverse lookup for follower lists and feed fan-out)
- `CREATE INDEX idx_user_blocks_blocked ON user_blocks (blocked_id, blocker_id);` (bidirectional block check)

### 2.2 Feed, Posts, Stories & Videos
- `CREATE INDEX idx_posts_feed_cursor ON posts (created_at DESC, id DESC) WHERE deleted_at IS NULL AND status = 'active' AND visibility = 'public';`
- `CREATE INDEX idx_posts_author_cursor ON posts (author_id, created_at DESC, id DESC) WHERE deleted_at IS NULL;`
- `CREATE INDEX idx_posts_community_cursor ON posts (community_id, created_at DESC, id DESC) WHERE community_id IS NOT NULL AND deleted_at IS NULL;`
- `CREATE INDEX idx_post_comments_post_cursor ON post_comments (post_id, created_at ASC, id ASC) WHERE status = 'active';`
- `CREATE INDEX idx_stories_active_author ON stories (author_id, expires_at DESC) WHERE expires_at > created_at;` (combined with `idx_stories_expires_at` on `(expires_at)` for cleanup worker)
- `CREATE INDEX idx_videos_kind_ready_cursor ON videos (video_kind, created_at DESC, id DESC) WHERE status = 'ready';`
- `CREATE INDEX idx_watch_history_user_recent ON video_watch_history (user_id, watched_at DESC);`

### 2.3 1:1 Messaging & Notifications
- `CREATE UNIQUE INDEX uq_conversations_direct_pair ON conversations (direct_pair_key);`
- `CREATE INDEX idx_conv_participants_user_inbox ON conversation_participants (user_id, conversation_id);`
- `CREATE INDEX idx_messages_conv_cursor ON messages (conversation_id, created_at DESC, id DESC) WHERE deleted_for_all_at IS NULL;`
- `CREATE UNIQUE INDEX uq_messages_idempotency ON messages (conversation_id, sender_id, client_message_id);`
- `CREATE INDEX idx_messages_body_trgm ON messages USING GIN (body gin_trgm_ops);`
- `CREATE INDEX idx_notifications_unread ON notifications (recipient_id, created_at DESC) WHERE read_at IS NULL;`

### 2.4 Ecosystem (LMS, Events, Challenges, AI)
- `CREATE INDEX idx_events_published_upcoming ON events (starts_at ASC, id ASC) WHERE status = 'published';`
- `CREATE INDEX idx_challenges_active_window ON challenges (challenge_type, starts_at, ends_at) WHERE status = 'active';`
- `CREATE INDEX idx_challenge_stats_weekly_lb ON user_challenge_stats (weekly_xp DESC, user_id ASC);`
- `CREATE INDEX idx_challenge_stats_alltime_lb ON user_challenge_stats (total_xp DESC, user_id ASC);`
- `CREATE INDEX idx_ai_messages_conv_order ON ai_messages (conversation_id, created_at ASC);`

### 2.5 Payments, Subscriptions, Custom Ads & AdMob
- `CREATE INDEX idx_payment_orders_region_created ON payment_orders (region_ledger, currency, created_at DESC);`
- `CREATE INDEX idx_currency_ledgers_region_date ON currency_ledgers (region_ledger, created_at DESC);`
- `CREATE INDEX idx_user_subs_active_expiry ON user_subscriptions (current_period_end ASC) WHERE status IN ('active','grace_period');`
- `CREATE INDEX idx_custom_campaigns_active ON custom_ad_campaigns (status, placement) WHERE status = 'active';`
- `CREATE INDEX idx_custom_targets_gin ON custom_ad_targets USING GIN (target_countries, target_categories);`
- `CREATE UNIQUE INDEX uq_admob_ssv_tx ON admob_reward_events (transaction_id);`
- `CREATE INDEX idx_outbox_pending ON outbox_events (next_attempt_at ASC) WHERE status = 'pending';`

---

## 3. Maintenance & Query Governance
- Enable `pg_stat_statements` in PostgreSQL to monitor top 20 slow queries weekly.
- Automated `ANALYZE` and tuned autovacuum thresholds (`autovacuum_vacuum_scale_factor = 0.05`) on high-churn tables (`messages`, `notifications`, `outbox_events`, `admob_reward_events`).
- Zero unindexed `ILIKE '%...%'` queries allowed in production without `pg_trgm` support.
