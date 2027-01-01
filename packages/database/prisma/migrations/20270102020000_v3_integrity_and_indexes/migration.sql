-- Zoomlefly V3.0 Additive Local Migration: Hot-Query Indexes & Integrity Guards
-- LOCAL DEVELOPMENT ONLY — DO NOT APPLY TO REMOTE SUPABASE WITHOUT OWNER APPROVAL.

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread_created
  ON notifications (recipient_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_posts_author_active_created
  ON posts (author_id, created_at DESC)
  WHERE status = 'published' AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_stories_expires_at
  ON stories (expires_at);

CREATE INDEX IF NOT EXISTS idx_outbox_pending_attempts_created
  ON outbox_events (status, attempts, created_at)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_ad_campaigns_serve_lookup
  ON ad_campaigns (status, placement, country_code, created_at DESC)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created_desc
  ON messages (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ad_events_campaign_type
  ON ad_events (campaign_id, event_type);
