-- Phases 5-16 Complete Platform Migration (with PostgreSQL CHECK constraints, RLS, and Immutable Financial Ledger)

CREATE TABLE "stories" (
    "id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "media_asset_id" UUID,
    "caption" VARCHAR(500),
    "visibility" VARCHAR(20) NOT NULL DEFAULT 'public',
    "expires_at" TIMESTAMPTZ NOT NULL,
    "views_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stories_visibility_chk" CHECK ("visibility" IN ('public', 'followers')),
    CONSTRAINT "stories_views_chk" CHECK ("views_count" >= 0)
);
CREATE INDEX "stories_author_id_expires_at_idx" ON "stories"("author_id", "expires_at");
CREATE INDEX "stories_expires_at_idx" ON "stories"("expires_at");

CREATE TABLE "story_views" (
    "story_id" UUID NOT NULL,
    "viewer_id" UUID NOT NULL,
    "viewed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "story_views_pkey" PRIMARY KEY ("story_id","viewer_id"),
    CONSTRAINT "story_views_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "stories"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "channels" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "handle" VARCHAR(40) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" VARCHAR(1000),
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "channels_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "channels_handle_key" ON "channels"("handle");
CREATE INDEX "channels_owner_user_id_idx" ON "channels"("owner_user_id");

CREATE TABLE "videos" (
    "id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "channel_id" UUID,
    "media_asset_id" UUID,
    "kind" VARCHAR(15) NOT NULL DEFAULT 'long',
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000),
    "category" VARCHAR(40) NOT NULL DEFAULT 'general',
    "duration_seconds" INTEGER NOT NULL DEFAULT 0,
    "processing_status" VARCHAR(20) NOT NULL DEFAULT 'ready',
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "views_count" INTEGER NOT NULL DEFAULT 0,
    "likes_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "videos_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "videos_kind_chk" CHECK ("kind" IN ('reel', 'long')),
    CONSTRAINT "videos_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "videos_kind_status_created_at_idx" ON "videos"("kind", "status", "created_at" DESC);
CREATE INDEX "videos_channel_id_idx" ON "videos"("channel_id");

CREATE TABLE "video_watch_history" (
    "user_id" UUID NOT NULL,
    "video_id" UUID NOT NULL,
    "progress_seconds" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "video_watch_history_pkey" PRIMARY KEY ("user_id","video_id"),
    CONSTRAINT "video_watch_history_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "conversations" (
    "id" UUID NOT NULL,
    "user_a_id" UUID NOT NULL,
    "user_b_id" UUID NOT NULL,
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "lock_pin_hash" TEXT,
    "last_message_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "conversations_distinct_chk" CHECK ("user_a_id" <> "user_b_id")
);
CREATE UNIQUE INDEX "conversations_user_a_id_user_b_id_key" ON "conversations"("user_a_id", "user_b_id");
CREATE INDEX "conversations_user_b_id_last_message_at_idx" ON "conversations"("user_b_id", "last_message_at" DESC);

CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "client_msg_id" VARCHAR(100),
    "body" VARCHAR(2000) NOT NULL,
    "media_asset_id" UUID,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "messages_conv_sender_client_key" ON "messages"("conversation_id", "sender_id", "client_msg_id");
CREATE INDEX "messages_conversation_id_created_at_idx" ON "messages"("conversation_id", "created_at" DESC);

CREATE TABLE "communities" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "slug" VARCHAR(60) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(1000),
    "rules" VARCHAR(2000),
    "visibility" VARCHAR(20) NOT NULL DEFAULT 'public',
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "members_count" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "communities_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "communities_visibility_chk" CHECK ("visibility" IN ('public', 'private')),
    CONSTRAINT "communities_members_chk" CHECK ("members_count" >= 0)
);
CREATE UNIQUE INDEX "communities_slug_key" ON "communities"("slug");

CREATE TABLE "community_members" (
    "community_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" VARCHAR(20) NOT NULL DEFAULT 'member',
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "joined_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "community_members_pkey" PRIMARY KEY ("community_id","user_id"),
    CONSTRAINT "community_members_role_chk" CHECK ("role" IN ('owner', 'admin', 'moderator', 'member')),
    CONSTRAINT "community_members_community_id_fkey" FOREIGN KEY ("community_id") REFERENCES "communities"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "community_posts" (
    "id" UUID NOT NULL,
    "community_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "community_posts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "community_posts_community_id_fkey" FOREIGN KEY ("community_id") REFERENCES "communities"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "community_posts_community_id_created_at_idx" ON "community_posts"("community_id", "created_at" DESC);

CREATE TABLE "courses" (
    "id" UUID NOT NULL,
    "instructor_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000),
    "category" VARCHAR(40) NOT NULL DEFAULT 'general',
    "is_premium" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "courses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "course_lessons" (
    "id" UUID NOT NULL,
    "course_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "content_type" VARCHAR(15) NOT NULL DEFAULT 'text',
    "body" TEXT,
    "video_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "course_lessons_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "course_lessons_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "course_lessons_course_id_sort_order_idx" ON "course_lessons"("course_id", "sort_order");

CREATE TABLE "course_enrollments" (
    "course_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "progress_pct" INTEGER NOT NULL DEFAULT 0,
    "enrolled_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "course_enrollments_pkey" PRIMARY KEY ("course_id","user_id"),
    CONSTRAINT "course_enrollments_pct_chk" CHECK ("progress_pct" >= 0 AND "progress_pct" <= 100),
    CONSTRAINT "course_enrollments_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "lesson_progress" (
    "lesson_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "completed_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "lesson_progress_pkey" PRIMARY KEY ("lesson_id","user_id"),
    CONSTRAINT "lesson_progress_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "course_lessons"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "organizer_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000),
    "venue" VARCHAR(200) NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "timezone" VARCHAR(60) NOT NULL DEFAULT 'Asia/Kathmandu',
    "capacity" INTEGER NOT NULL,
    "registered_count" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "events_capacity_chk" CHECK ("capacity" > 0 AND "registered_count" >= 0 AND "registered_count" <= "capacity")
);
CREATE INDEX "events_status_starts_at_idx" ON "events"("status", "starts_at");

CREATE TABLE "event_registrations" (
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "registered_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "event_registrations_pkey" PRIMARY KEY ("event_id","user_id"),
    CONSTRAINT "event_registrations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "challenges" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'quiz',
    "title" VARCHAR(160) NOT NULL,
    "description" VARCHAR(1000),
    "max_attempts" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "challenges_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "challenges_kind_chk" CHECK ("kind" IN ('quiz', 'puzzle', 'task'))
);

CREATE TABLE "challenge_questions" (
    "id" UUID NOT NULL,
    "challenge_id" UUID NOT NULL,
    "prompt" VARCHAR(1000) NOT NULL,
    "options" JSONB NOT NULL,
    "correct_option" VARCHAR(200) NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 10,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "challenge_questions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "challenge_questions_challenge_id_fkey" FOREIGN KEY ("challenge_id") REFERENCES "challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "challenge_questions_challenge_id_sort_order_idx" ON "challenge_questions"("challenge_id", "sort_order");

CREATE TABLE "challenge_attempts" (
    "id" UUID NOT NULL,
    "challenge_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "answers" JSONB NOT NULL,
    "score" INTEGER NOT NULL,
    "max_score" INTEGER NOT NULL,
    "submitted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "challenge_attempts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "challenge_attempts_challenge_id_fkey" FOREIGN KEY ("challenge_id") REFERENCES "challenges"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "challenge_attempts_challenge_id_user_id_idx" ON "challenge_attempts"("challenge_id", "user_id");

CREATE TABLE "dalle_conversations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" VARCHAR(120) NOT NULL DEFAULT 'New Chat',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dalle_conversations_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dalle_conversations_user_id_created_at_idx" ON "dalle_conversations"("user_id", "created_at" DESC);

CREATE TABLE "dalle_messages" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" VARCHAR(15) NOT NULL,
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dalle_messages_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "dalle_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "dalle_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "dalle_messages_conversation_id_created_at_idx" ON "dalle_messages"("conversation_id", "created_at");

CREATE TABLE "dalle_usage_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(40) NOT NULL,
    "model" VARCHAR(60) NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "status" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dalle_usage_records_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dalle_usage_records_user_id_created_at_idx" ON "dalle_usage_records"("user_id", "created_at");

CREATE TABLE "subscription_plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "billing_cycle" VARCHAR(20) NOT NULL,
    "price_inr_paisa" INTEGER NOT NULL DEFAULT 0,
    "price_npr_paisa" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "subscription_plans_code_key" ON "subscription_plans"("code");

CREATE TABLE "subscription_entitlements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "plan_code" VARCHAR(40) NOT NULL,
    "provider" VARCHAR(30) NOT NULL,
    "provider_purchase_id" VARCHAR(200),
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "expires_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "subscription_entitlements_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "subscription_entitlements_provider_purchase_id_key" ON "subscription_entitlements"("provider_purchase_id");
CREATE INDEX "subscription_entitlements_user_id_status_expires_at_idx" ON "subscription_entitlements"("user_id", "status", "expires_at");

CREATE TABLE "payment_orders" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "product_type" VARCHAR(30) NOT NULL,
    "product_ref" VARCHAR(120) NOT NULL,
    "provider" VARCHAR(30) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "idempotency_key" VARCHAR(120) NOT NULL,
    "provider_order_id" VARCHAR(160),
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payment_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "payment_orders_currency_chk" CHECK ("currency" IN ('INR', 'NPR')),
    CONSTRAINT "payment_orders_amount_chk" CHECK ("amount_minor" >= 0)
);
CREATE UNIQUE INDEX "payment_orders_idempotency_key_key" ON "payment_orders"("idempotency_key");
CREATE UNIQUE INDEX "payment_orders_provider_order_id_key" ON "payment_orders"("provider_order_id");
CREATE INDEX "payment_orders_user_id_currency_status_idx" ON "payment_orders"("user_id", "currency", "status");

CREATE TABLE "financial_transactions" (
    "id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "entry_type" VARCHAR(20) NOT NULL,
    "provider_txn_id" VARCHAR(160) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "financial_transactions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "financial_transactions_currency_chk" CHECK ("currency" IN ('INR', 'NPR'))
);
CREATE UNIQUE INDEX "financial_transactions_provider_txn_id_key" ON "financial_transactions"("provider_txn_id");
CREATE INDEX "financial_transactions_currency_created_at_idx" ON "financial_transactions"("currency", "created_at");

-- Append-only immutable trigger on financial_transactions
CREATE OR REPLACE FUNCTION prevent_financial_txn_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'financial_transactions is append-only; % is forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_financial_txns_immutable ON "financial_transactions";
CREATE TRIGGER trg_financial_txns_immutable
  BEFORE UPDATE OR DELETE ON "financial_transactions"
  FOR EACH ROW EXECUTE FUNCTION prevent_financial_txn_mutation();

CREATE TABLE "ad_campaigns" (
    "id" UUID NOT NULL,
    "advertiser_id" UUID NOT NULL,
    "title" VARCHAR(140) NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "placement" VARCHAR(20) NOT NULL DEFAULT 'feed',
    "country_code" CHAR(2) NOT NULL DEFAULT 'NP',
    "category" VARCHAR(40) NOT NULL DEFAULT 'local',
    "target_url" VARCHAR(300),
    "media_asset_id" UUID,
    "status" VARCHAR(20) NOT NULL DEFAULT 'draft',
    "impressions" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ad_campaigns_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ad_campaigns_status_chk" CHECK ("status" IN ('draft', 'submitted', 'approved', 'rejected', 'active', 'paused', 'completed')),
    CONSTRAINT "ad_campaigns_country_chk" CHECK ("country_code" IN ('NP', 'IN'))
);
CREATE INDEX "ad_campaigns_advertiser_id_status_idx" ON "ad_campaigns"("advertiser_id", "status");
CREATE INDEX "ad_campaigns_status_placement_country_code_idx" ON "ad_campaigns"("status", "placement", "country_code");

CREATE TABLE "ad_events" (
    "id" UUID NOT NULL,
    "campaign_id" UUID NOT NULL,
    "event_type" VARCHAR(20) NOT NULL,
    "event_key" VARCHAR(160) NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ad_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ad_events_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "ad_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ad_events_event_key_key" ON "ad_events"("event_key");
CREATE INDEX "ad_events_campaign_id_event_type_idx" ON "ad_events"("campaign_id", "event_type");

CREATE TABLE "admob_reward_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "tier_id" VARCHAR(30) NOT NULL,
    "required_ads" INTEGER NOT NULL,
    "completed_ads" INTEGER NOT NULL DEFAULT 0,
    "duration_minutes" INTEGER NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'in_progress',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admob_reward_sessions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "admob_reward_sessions_progress_chk" CHECK ("completed_ads" >= 0 AND "completed_ads" <= "required_ads")
);
CREATE INDEX "admob_reward_sessions_user_id_status_idx" ON "admob_reward_sessions"("user_id", "status");

CREATE TABLE "admob_reward_transactions" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider_transaction_id" VARCHAR(180) NOT NULL,
    "verified_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "admob_reward_transactions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "admob_reward_transactions_provider_transaction_id_key" ON "admob_reward_transactions"("provider_transaction_id");

CREATE TABLE "ad_free_reels_entitlements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "source" VARCHAR(30) NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ad_free_reels_entitlements_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ad_free_reels_entitlements_user_id_expires_at_idx" ON "ad_free_reels_entitlements"("user_id", "expires_at");

-- Row Level Security (RLS) defense-in-depth on sensitive Phase 5-16 tables
ALTER TABLE "conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dalle_conversations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "dalle_messages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_entitlements" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ad_free_reels_entitlements" ENABLE ROW LEVEL SECURITY;

CREATE POLICY conversations_member_only ON "conversations"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_a_id::text = current_setting('app.current_user_id', true)
    OR user_b_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY dalle_conversations_owner_only ON "dalle_conversations"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY payment_orders_owner_or_admin ON "payment_orders"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY subscription_entitlements_owner_or_admin ON "subscription_entitlements"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY ad_free_reels_owner_or_admin ON "ad_free_reels_entitlements"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_id::text = current_setting('app.current_user_id', true)
  );
