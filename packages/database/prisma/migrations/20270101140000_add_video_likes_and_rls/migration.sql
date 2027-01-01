-- Non-destructive migration: add video_likes join table for Reel/Video like/unlike persistence + RLS
CREATE TABLE IF NOT EXISTS "video_likes" (
  "video_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "video_likes_pkey" PRIMARY KEY ("video_id", "user_id"),
  CONSTRAINT "video_likes_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "videos"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "video_likes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "video_likes_user_id_created_at_idx" ON "video_likes"("user_id", "created_at" DESC);

ALTER TABLE "video_likes" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS video_likes_select_own_or_admin ON "video_likes";
CREATE POLICY video_likes_select_own_or_admin ON "video_likes"
  FOR SELECT
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR "user_id"::text = current_setting('app.current_user_id', true)
  );

DROP POLICY IF EXISTS video_likes_insert_own_or_admin ON "video_likes";
CREATE POLICY video_likes_insert_own_or_admin ON "video_likes"
  FOR INSERT
  WITH CHECK (
    current_setting('app.is_admin', true) = 'true'
    OR "user_id"::text = current_setting('app.current_user_id', true)
  );

DROP POLICY IF EXISTS video_likes_delete_own_or_admin ON "video_likes";
CREATE POLICY video_likes_delete_own_or_admin ON "video_likes"
  FOR DELETE
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR "user_id"::text = current_setting('app.current_user_id', true)
  );
