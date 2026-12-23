-- Phase 4 Migration: Social Graph, Feed, Posts, Media Assets, Likes, Comments, Threads, Notifications & RLS

CREATE TABLE "follows" (
    "follower_id" UUID NOT NULL,
    "following_id" UUID NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'accepted',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "follows_pkey" PRIMARY KEY ("follower_id","following_id"),
    CONSTRAINT "follows_no_self_chk" CHECK ("follower_id" <> "following_id"),
    CONSTRAINT "follows_status_chk" CHECK ("status" IN ('accepted', 'pending'))
);

CREATE INDEX "follows_following_id_status_idx" ON "follows"("following_id", "status");
CREATE INDEX "follows_follower_id_status_idx" ON "follows"("follower_id", "status");

ALTER TABLE "follows"
  ADD CONSTRAINT "follows_follower_id_fkey" FOREIGN KEY ("follower_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "follows_following_id_fkey" FOREIGN KEY ("following_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "media_assets" (
    "id" UUID NOT NULL,
    "owner_user_id" UUID NOT NULL,
    "bucket" VARCHAR(80) NOT NULL,
    "object_key" VARCHAR(255) NOT NULL,
    "media_kind" VARCHAR(15) NOT NULL,
    "mime_type" VARCHAR(80) NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "visibility" VARCHAR(20) NOT NULL DEFAULT 'public',
    "status" VARCHAR(20) NOT NULL DEFAULT 'ready',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "media_assets_kind_chk" CHECK ("media_kind" IN ('image', 'video')),
    CONSTRAINT "media_assets_size_chk" CHECK ("byte_size" > 0 AND "byte_size" <= 52428800),
    CONSTRAINT "media_assets_visibility_chk" CHECK ("visibility" IN ('public', 'restricted', 'private')),
    CONSTRAINT "media_assets_status_chk" CHECK ("status" IN ('pending', 'ready', 'failed', 'removed'))
);

CREATE UNIQUE INDEX "media_assets_object_key_key" ON "media_assets"("object_key");
CREATE INDEX "media_assets_owner_user_id_created_at_idx" ON "media_assets"("owner_user_id", "created_at");

ALTER TABLE "media_assets"
  ADD CONSTRAINT "media_assets_owner_user_id_fkey" FOREIGN KEY ("owner_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "posts" (
    "id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "content_type" VARCHAR(15) NOT NULL DEFAULT 'text',
    "body" VARCHAR(2000) NOT NULL,
    "hashtags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "visibility" VARCHAR(20) NOT NULL DEFAULT 'public',
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "thread_root_id" UUID,
    "thread_parent_id" UUID,
    "thread_order" INTEGER NOT NULL DEFAULT 0,
    "repost_of_post_id" UUID,
    "likes_count" INTEGER NOT NULL DEFAULT 0,
    "comments_count" INTEGER NOT NULL DEFAULT 0,
    "reposts_count" INTEGER NOT NULL DEFAULT 0,
    "shares_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "posts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "posts_content_type_chk" CHECK ("content_type" IN ('text', 'image', 'video', 'thread')),
    CONSTRAINT "posts_visibility_chk" CHECK ("visibility" IN ('public', 'followers', 'private')),
    CONSTRAINT "posts_status_chk" CHECK ("status" IN ('published', 'restricted', 'removed')),
    CONSTRAINT "posts_counts_chk" CHECK ("likes_count" >= 0 AND "comments_count" >= 0 AND "reposts_count" >= 0 AND "shares_count" >= 0)
);

CREATE INDEX "posts_feed_idx" ON "posts"("status", "visibility", "created_at" DESC, "id" DESC);
CREATE INDEX "posts_author_idx" ON "posts"("author_id", "status", "created_at" DESC);
CREATE INDEX "posts_thread_idx" ON "posts"("thread_root_id", "thread_order");
CREATE INDEX "posts_repost_idx" ON "posts"("repost_of_post_id");

ALTER TABLE "posts"
  ADD CONSTRAINT "posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "posts_repost_of_post_id_fkey" FOREIGN KEY ("repost_of_post_id") REFERENCES "posts"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "posts_thread_root_id_fkey" FOREIGN KEY ("thread_root_id") REFERENCES "posts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "post_media" (
    "post_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "post_media_pkey" PRIMARY KEY ("post_id","media_asset_id")
);

CREATE INDEX "post_media_media_asset_id_idx" ON "post_media"("media_asset_id");

ALTER TABLE "post_media"
  ADD CONSTRAINT "post_media_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "post_media_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "post_likes" (
    "post_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "post_likes_pkey" PRIMARY KEY ("post_id","user_id")
);

CREATE INDEX "post_likes_user_id_created_at_idx" ON "post_likes"("user_id", "created_at" DESC);

ALTER TABLE "post_likes"
  ADD CONSTRAINT "post_likes_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "post_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "post_comments" (
    "id" UUID NOT NULL,
    "post_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "parent_comment_id" UUID,
    "body" VARCHAR(1000) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'published',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMPTZ,

    CONSTRAINT "post_comments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "post_comments_status_chk" CHECK ("status" IN ('published', 'restricted', 'removed'))
);

CREATE INDEX "post_comments_post_idx" ON "post_comments"("post_id", "status", "created_at" ASC);
CREATE INDEX "post_comments_parent_idx" ON "post_comments"("parent_comment_id");

ALTER TABLE "post_comments"
  ADD CONSTRAINT "post_comments_post_id_fkey" FOREIGN KEY ("post_id") REFERENCES "posts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "post_comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "post_comments_parent_comment_id_fkey" FOREIGN KEY ("parent_comment_id") REFERENCES "post_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "recipient_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "type" VARCHAR(40) NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(120) NOT NULL,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notifications_type_chk" CHECK ("type" IN ('follow', 'follow_request', 'follow_accepted', 'like', 'comment', 'reply', 'repost'))
);

CREATE INDEX "notifications_recipient_idx" ON "notifications"("recipient_id", "read_at", "created_at" DESC);

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "notifications_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- PostgreSQL Row Level Security (RLS) defense-in-depth for Phase 4 tables
ALTER TABLE "follows" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "media_assets" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "posts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "post_likes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "post_comments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;

CREATE POLICY follows_participant_or_admin ON "follows"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR follower_id::text = current_setting('app.current_user_id', true)
    OR following_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY media_assets_public_or_owner ON "media_assets"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR visibility = 'public'
    OR owner_user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY posts_visible_or_owner ON "posts"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR (status = 'published' AND deleted_at IS NULL AND visibility = 'public')
    OR author_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY post_likes_read_or_owner ON "post_likes"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY post_comments_visible_or_owner ON "post_comments"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR (status = 'published' AND deleted_at IS NULL)
    OR author_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY notifications_recipient_only ON "notifications"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR recipient_id::text = current_setting('app.current_user_id', true)
  );
