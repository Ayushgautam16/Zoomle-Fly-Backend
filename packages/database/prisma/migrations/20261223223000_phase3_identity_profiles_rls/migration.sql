-- Phase 3 Migration: Identity Completion, Profiles, Privacy, Blocks, Mutes, Reports, Admin MFA Lockout, RLS & Audit Immutability

-- 1. Alter existing tables for Phase 3 features
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "email_verified_at" TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS "deletion_requested_at" TIMESTAMPTZ;

ALTER TABLE "user_sessions"
  ADD COLUMN IF NOT EXISTS "mfa_verified_at" TIMESTAMPTZ;

ALTER TABLE "admin_users"
  ADD COLUMN IF NOT EXISTS "mfa_failed_attempts" SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "mfa_locked_until" TIMESTAMPTZ;

ALTER TABLE "admin_users"
  ADD CONSTRAINT "admin_users_mfa_attempts_chk" CHECK ("mfa_failed_attempts" >= 0 AND "mfa_failed_attempts" <= 10);

-- 2. Create user_blocks table
CREATE TABLE "user_blocks" (
    "blocker_user_id" UUID NOT NULL,
    "blocked_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_blocks_pkey" PRIMARY KEY ("blocker_user_id","blocked_user_id"),
    CONSTRAINT "user_blocks_no_self_chk" CHECK ("blocker_user_id" <> "blocked_user_id")
);

CREATE INDEX "user_blocks_blocked_user_id_idx" ON "user_blocks"("blocked_user_id");

ALTER TABLE "user_blocks"
  ADD CONSTRAINT "user_blocks_blocker_user_id_fkey" FOREIGN KEY ("blocker_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "user_blocks_blocked_user_id_fkey" FOREIGN KEY ("blocked_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. Create user_mutes table
CREATE TABLE "user_mutes" (
    "muter_user_id" UUID NOT NULL,
    "muted_user_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_mutes_pkey" PRIMARY KEY ("muter_user_id","muted_user_id"),
    CONSTRAINT "user_mutes_no_self_chk" CHECK ("muter_user_id" <> "muted_user_id")
);

CREATE INDEX "user_mutes_muted_user_id_idx" ON "user_mutes"("muted_user_id");

ALTER TABLE "user_mutes"
  ADD CONSTRAINT "user_mutes_muter_user_id_fkey" FOREIGN KEY ("muter_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "user_mutes_muted_user_id_fkey" FOREIGN KEY ("muted_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 4. Create abuse_reports table
CREATE TABLE "abuse_reports" (
    "id" UUID NOT NULL,
    "reporter_user_id" UUID NOT NULL,
    "target_type" VARCHAR(30) NOT NULL,
    "target_id" VARCHAR(120) NOT NULL,
    "reason" VARCHAR(50) NOT NULL,
    "details" VARCHAR(1000),
    "status" VARCHAR(20) NOT NULL DEFAULT 'open',
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ,
    "resolution_note" VARCHAR(500),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "abuse_reports_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "abuse_reports_target_type_chk" CHECK ("target_type" IN ('user', 'post', 'comment', 'reel', 'video', 'message', 'community')),
    CONSTRAINT "abuse_reports_reason_chk" CHECK ("reason" IN ('spam', 'harassment', 'hate_speech', 'nudity', 'scam', 'copyright', 'other')),
    CONSTRAINT "abuse_reports_status_chk" CHECK ("status" IN ('open', 'reviewed', 'resolved', 'dismissed'))
);

CREATE INDEX "abuse_reports_status_created_at_idx" ON "abuse_reports"("status", "created_at");
CREATE INDEX "abuse_reports_target_type_target_id_idx" ON "abuse_reports"("target_type", "target_id");

ALTER TABLE "abuse_reports"
  ADD CONSTRAINT "abuse_reports_reporter_user_id_fkey" FOREIGN KEY ("reporter_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "abuse_reports_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 5. Immutable audit log protection trigger (blocks UPDATE and DELETE)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'admin_audit_logs is append-only; % is forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON "admin_audit_logs";
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON "admin_audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

-- 6. PostgreSQL Row Level Security (RLS) defense-in-depth policies
-- App owner role continues to operate via strict NestJS authorization guards;
-- non-owner/read-only/restricted DB roles are constrained by session variables
-- (app.current_user_id, app.is_admin).
ALTER TABLE "users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_privacy_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_blocks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_mutes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "abuse_reports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "admin_audit_logs" ENABLE ROW LEVEL SECURITY;

CREATE POLICY users_self_or_admin ON "users"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY user_sessions_self_or_admin ON "user_sessions"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY user_privacy_self_or_admin ON "user_privacy_settings"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY user_blocks_participant_or_admin ON "user_blocks"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR blocker_user_id::text = current_setting('app.current_user_id', true)
    OR blocked_user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY user_mutes_owner_or_admin ON "user_mutes"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR muter_user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY abuse_reports_reporter_or_admin ON "abuse_reports"
  USING (
    current_setting('app.is_admin', true) = 'true'
    OR reporter_user_id::text = current_setting('app.current_user_id', true)
  );

CREATE POLICY admin_audit_logs_admin_only ON "admin_audit_logs"
  USING (current_setting('app.is_admin', true) = 'true');
