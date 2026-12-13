-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255),
    "phone_e164" VARCHAR(20),
    "password_hash" TEXT,
    "role" VARCHAR(20) NOT NULL DEFAULT 'standard_user',
    "preferred_language" VARCHAR(5) NOT NULL DEFAULT 'en',
    "status" VARCHAR(20) NOT NULL DEFAULT 'active',
    "deleted_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_auth_identities" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "provider_subject" VARCHAR(255) NOT NULL,
    "email" VARCHAR(255),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_auth_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "realm" VARCHAR(20) NOT NULL,
    "refresh_token_hash" TEXT NOT NULL,
    "token_family" UUID NOT NULL,
    "device_name" TEXT,
    "ip_inet" INET,
    "user_agent" TEXT,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "otp_verifications" (
    "id" UUID NOT NULL,
    "target" VARCHAR(255) NOT NULL,
    "channel" VARCHAR(10) NOT NULL,
    "purpose" VARCHAR(30) NOT NULL,
    "code_hash" TEXT NOT NULL,
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "consumed_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "otp_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "password_resets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "used_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_resets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "admin_role" VARCHAR(30) NOT NULL,
    "totp_secret_enc" TEXT,
    "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "advertiser_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "business_name" VARCHAR(150) NOT NULL,
    "country_code" CHAR(2) NOT NULL,
    "tax_id" VARCHAR(50),
    "approval_status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "approved_by" UUID,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advertiser_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_profiles" (
    "user_id" UUID NOT NULL,
    "handle" VARCHAR(30) NOT NULL,
    "display_name" VARCHAR(80) NOT NULL,
    "bio" VARCHAR(500),
    "avatar_asset_id" UUID,
    "cover_asset_id" UUID,
    "website_url" TEXT,
    "theme_preference" VARCHAR(10) NOT NULL DEFAULT 'system',
    "followers_count" INTEGER NOT NULL DEFAULT 0,
    "following_count" INTEGER NOT NULL DEFAULT 0,
    "posts_count" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "user_profiles_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "user_privacy_settings" (
    "user_id" UUID NOT NULL,
    "is_private" BOOLEAN NOT NULL DEFAULT false,
    "show_online_status" BOOLEAN NOT NULL DEFAULT true,
    "messaging_lock_mode" VARCHAR(20) NOT NULL DEFAULT 'everyone',
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "user_privacy_settings_pkey" PRIMARY KEY ("user_id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "action" VARCHAR(80) NOT NULL,
    "target_type" VARCHAR(40) NOT NULL,
    "target_id" VARCHAR(120),
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "ip_inet" INET,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" VARCHAR(80) NOT NULL,
    "value" JSONB NOT NULL,
    "description" VARCHAR(255),
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "outbox_events" (
    "id" UUID NOT NULL,
    "aggregate_type" VARCHAR(40) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "event_type" VARCHAR(80) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ,

    CONSTRAINT "outbox_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_e164_key" ON "users"("phone_e164");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "user_auth_identities_user_id_idx" ON "user_auth_identities"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_auth_identities_provider_provider_subject_key" ON "user_auth_identities"("provider", "provider_subject");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_realm_revoked_at_idx" ON "user_sessions"("user_id", "realm", "revoked_at");

-- CreateIndex
CREATE INDEX "user_sessions_token_family_idx" ON "user_sessions"("token_family");

-- CreateIndex
CREATE INDEX "otp_verifications_target_purpose_expires_at_idx" ON "otp_verifications"("target", "purpose", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "password_resets_token_hash_key" ON "password_resets"("token_hash");

-- CreateIndex
CREATE INDEX "password_resets_user_id_idx" ON "password_resets"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_user_id_key" ON "admin_users"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "advertiser_accounts_user_id_key" ON "advertiser_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_profiles_handle_key" ON "user_profiles"("handle");

-- CreateIndex
CREATE INDEX "admin_audit_logs_actor_user_id_created_at_idx" ON "admin_audit_logs"("actor_user_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_target_type_target_id_idx" ON "admin_audit_logs"("target_type", "target_id");

-- CreateIndex
CREATE INDEX "outbox_events_status_created_at_idx" ON "outbox_events"("status", "created_at");

-- AddForeignKey
ALTER TABLE "user_auth_identities" ADD CONSTRAINT "user_auth_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "password_resets" ADD CONSTRAINT "password_resets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_users" ADD CONSTRAINT "admin_users_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "advertiser_accounts" ADD CONSTRAINT "advertiser_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_privacy_settings" ADD CONSTRAINT "user_privacy_settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- PostgreSQL-native CHECK constraints & case-insensitive unique indexes (Phase 2 Foundation)
CREATE UNIQUE INDEX "users_email_lower_uq" ON "users" (LOWER("email")) WHERE "email" IS NOT NULL;
CREATE UNIQUE INDEX "user_profiles_handle_lower_uq" ON "user_profiles" (LOWER("handle"));

ALTER TABLE "users"
  ADD CONSTRAINT "users_preferred_language_chk" CHECK ("preferred_language" IN ('en', 'hi', 'ne')),
  ADD CONSTRAINT "users_role_chk" CHECK ("role" IN ('standard_user', 'admin_staff', 'advertiser')),
  ADD CONSTRAINT "users_status_chk" CHECK ("status" IN ('active', 'suspended', 'pending_deletion', 'deleted'));

ALTER TABLE "user_sessions"
  ADD CONSTRAINT "user_sessions_realm_chk" CHECK ("realm" IN ('customer', 'admin', 'advertiser'));

ALTER TABLE "otp_verifications"
  ADD CONSTRAINT "otp_verifications_channel_chk" CHECK ("channel" IN ('email', 'sms')),
  ADD CONSTRAINT "otp_verifications_attempts_chk" CHECK ("attempts" >= 0 AND "attempts" <= 5);

ALTER TABLE "admin_users"
  ADD CONSTRAINT "admin_users_role_chk" CHECK ("admin_role" IN ('super_admin', 'moderator', 'finance_ops', 'support_agent'));

ALTER TABLE "advertiser_accounts"
  ADD CONSTRAINT "advertiser_accounts_country_chk" CHECK ("country_code" IN ('NP', 'IN')),
  ADD CONSTRAINT "advertiser_accounts_status_chk" CHECK ("approval_status" IN ('pending', 'approved', 'rejected', 'suspended'));

ALTER TABLE "user_profiles"
  ADD CONSTRAINT "user_profiles_theme_chk" CHECK ("theme_preference" IN ('light', 'dark', 'system')),
  ADD CONSTRAINT "user_profiles_counts_chk" CHECK ("followers_count" >= 0 AND "following_count" >= 0 AND "posts_count" >= 0);

ALTER TABLE "user_privacy_settings"
  ADD CONSTRAINT "user_privacy_messaging_lock_chk" CHECK ("messaging_lock_mode" IN ('everyone', 'followers_only', 'locked'));

ALTER TABLE "outbox_events"
  ADD CONSTRAINT "outbox_events_status_chk" CHECK ("status" IN ('pending', 'processing', 'processed', 'failed'));
