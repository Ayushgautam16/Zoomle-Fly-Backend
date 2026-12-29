-- Corrective Migration: Add missing PostgreSQL Row Level Security (RLS) policies
-- for "messages" and "dalle_messages" (enabled in 20261223234500_phases5_to_16_complete_platform).
-- Does NOT alter historical applied migrations.

-- 1. Policies for "messages" (restricted to conversation participants or admin)
CREATE POLICY messages_select_member_or_admin ON "messages"
  FOR SELECT
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "conversations" c
      WHERE c."id" = "messages"."conversation_id"
        AND (
          c."user_a_id"::text = current_setting('app.current_user_id', true)
          OR c."user_b_id"::text = current_setting('app.current_user_id', true)
        )
    )
  );

CREATE POLICY messages_insert_member_sender_or_admin ON "messages"
  FOR INSERT
  WITH CHECK (
    current_setting('app.is_admin', true) = 'true'
    OR (
      "sender_id"::text = current_setting('app.current_user_id', true)
      AND EXISTS (
        SELECT 1
        FROM "conversations" c
        WHERE c."id" = "messages"."conversation_id"
          AND (
            c."user_a_id"::text = current_setting('app.current_user_id', true)
            OR c."user_b_id"::text = current_setting('app.current_user_id', true)
          )
      )
    )
  );

CREATE POLICY messages_update_member_or_admin ON "messages"
  FOR UPDATE
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "conversations" c
      WHERE c."id" = "messages"."conversation_id"
        AND (
          c."user_a_id"::text = current_setting('app.current_user_id', true)
          OR c."user_b_id"::text = current_setting('app.current_user_id', true)
        )
    )
  )
  WITH CHECK (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "conversations" c
      WHERE c."id" = "messages"."conversation_id"
        AND (
          c."user_a_id"::text = current_setting('app.current_user_id', true)
          OR c."user_b_id"::text = current_setting('app.current_user_id', true)
        )
    )
  );

CREATE POLICY messages_delete_sender_or_admin ON "messages"
  FOR DELETE
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR "sender_id"::text = current_setting('app.current_user_id', true)
  );

-- 2. Policies for "dalle_messages" (restricted to owning dalle_conversation user or admin)
CREATE POLICY dalle_messages_select_owner_or_admin ON "dalle_messages"
  FOR SELECT
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "dalle_conversations" dc
      WHERE dc."id" = "dalle_messages"."conversation_id"
        AND dc."user_id"::text = current_setting('app.current_user_id', true)
    )
  );

CREATE POLICY dalle_messages_insert_owner_or_admin ON "dalle_messages"
  FOR INSERT
  WITH CHECK (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "dalle_conversations" dc
      WHERE dc."id" = "dalle_messages"."conversation_id"
        AND dc."user_id"::text = current_setting('app.current_user_id', true)
    )
  );

CREATE POLICY dalle_messages_update_owner_or_admin ON "dalle_messages"
  FOR UPDATE
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "dalle_conversations" dc
      WHERE dc."id" = "dalle_messages"."conversation_id"
        AND dc."user_id"::text = current_setting('app.current_user_id', true)
    )
  )
  WITH CHECK (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "dalle_conversations" dc
      WHERE dc."id" = "dalle_messages"."conversation_id"
        AND dc."user_id"::text = current_setting('app.current_user_id', true)
    )
  );

CREATE POLICY dalle_messages_delete_owner_or_admin ON "dalle_messages"
  FOR DELETE
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR EXISTS (
      SELECT 1
      FROM "dalle_conversations" dc
      WHERE dc."id" = "dalle_messages"."conversation_id"
        AND dc."user_id"::text = current_setting('app.current_user_id', true)
    )
  );
