# Zoomle Fly — PostgreSQL Database Schema (Section 61 Complete Catalog)

> **Engine**: PostgreSQL 16+ · **ORM**: Prisma + Native SQL Migrations · **IDs**: UUIDv7 / UUIDv4 (`UUID`) · **Money**: Minor units (`BIGINT` paise/paisa) · **Timestamps**: `TIMESTAMPTZ` (UTC).  
> **Scope Compliance**: Zero tables for excluded modules (no group chats beyond 2 users, no WebRTC calls, no creator monetization wallets, no local business directory, no programmatic RTB bidding).

---

## Domain Summary (80 Logical Tables across 18 Domains)

| # | Domain | Tables Count | Owning NestJS Module |
| :- | :--- | :-: | :--- |
| 1 | Identity & Authentication | 7 | `AuthModule` |
| 2 | Profiles, Privacy & Safety | 5 | `UsersModule` |
| 3 | Social Graph & Search | 3 | `SocialGraphModule` / `SearchModule` |
| 4 | Posts, Engagement & Threads | 9 | `PostsModule` / `FeedModule` |
| 5 | 24h Stories | 3 | `StoriesModule` |
| 6 | Channels, Reels & Long Videos | 6 | `ChannelsModule` / `VideosModule` |
| 7 | Media Assets & Processing | 2 | `MediaModule` |
| 8 | 1:1 Messaging & Messaging Lock | 5 | `MessagingModule` |
| 9 | Notifications & Push | 3 | `NotificationsModule` |
| 10 | Communities | 4 | `CommunitiesModule` |
| 11 | Learning Management (LMS) | 6 | `LearningModule` |
| 12 | Events | 2 | `EventsModule` |
| 13 | Puzzles, Tasks & Quizzes (Sec 14A) | 6 | `ChallengesModule` |
| 14 | Dalle Text AI Assistant | 3 | `AiModule` |
| 15 | Dual-Region Payments (INR / NPR) | 4 | `PaymentsModule` |
| 16 | Subscriptions & IAP | 4 | `SubscriptionsModule` |
| 17 | Custom Ads & Advertiser Portal | 6 | `CustomAdsModule` |
| 18 | Google AdMob, SSV & Admin Ops | 8 | `AdmobModule` / `AdminModule` |
| **Total** | | **86** | *(80+ logical tables per Section 61)* |

---

## 1. Identity & Authentication (`AuthModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `users` | Core user identity | `id UUID`, `email VARCHAR(255)`, `phone_e164 VARCHAR(20)`, `password_hash TEXT`, `role VARCHAR(20)`, `preferred_language VARCHAR(5)`, `status VARCHAR(20)`, `deleted_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `(LOWER(email))`, UNIQUE `(phone_e164)`; CHECK `preferred_language IN ('en','hi','ne')`, `status IN ('active','suspended','pending_deletion','deleted')` | Soft-deleted 14d then PII anonymized |
| `user_auth_identities` | OAuth links (Google/Apple) | `id UUID`, `user_id UUID`, `provider VARCHAR(20)`, `provider_subject VARCHAR(255)`, `email VARCHAR(255)`, `created_at TIMESTAMPTZ` | PK `id`; FK `user_id -> users.id`; UNIQUE `(provider, provider_subject)` | Account lifetime |
| `user_sessions` | Refresh token & device sessions | `id UUID`, `user_id UUID`, `realm VARCHAR(20)`, `refresh_token_hash TEXT`, `token_family UUID`, `device_name TEXT`, `ip_inet INET`, `user_agent TEXT`, `expires_at TIMESTAMPTZ`, `revoked_at TIMESTAMPTZ` | PK `id`; FK `user_id -> users.id`; CHECK `realm IN ('customer','admin','advertiser')` | Purge 30d post-expiry |
| `otp_verifications` | Email/SMS OTP verification | `id UUID`, `target VARCHAR(255)`, `channel VARCHAR(10)`, `purpose VARCHAR(30)`, `code_hash TEXT`, `attempts SMALLINT`, `expires_at TIMESTAMPTZ`, `consumed_at TIMESTAMPTZ` | PK `id`; CHECK `channel IN ('email','sms')`, `attempts <= 5` | Purge after 24h |
| `password_resets` | Single-use password reset tokens | `id UUID`, `user_id UUID`, `token_hash TEXT`, `expires_at TIMESTAMPTZ`, `used_at TIMESTAMPTZ` | PK `id`; FK `user_id -> users.id`; UNIQUE `token_hash` | Purge after 24h |
| `admin_users` | Super Admin staff & RBAC roles | `id UUID`, `user_id UUID`, `admin_role VARCHAR(30)`, `totp_secret_enc TEXT`, `mfa_enabled BOOLEAN`, `is_active BOOLEAN`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE FK `user_id -> users.id`; CHECK `admin_role IN ('super_admin','moderator','finance_ops','support_agent')` | Retained for audit integrity |
| `advertiser_accounts` | Advertiser business entities | `id UUID`, `user_id UUID`, `business_name VARCHAR(150)`, `country_code CHAR(2)`, `tax_id VARCHAR(50)`, `approval_status VARCHAR(20)`, `approved_by UUID`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE FK `user_id -> users.id`; CHECK `approval_status IN ('pending','approved','rejected','suspended')` | Retained 7y financial audit |

---

## 2. Profiles, Privacy & Safety (`UsersModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `user_profiles` | Standard user profile details | `user_id UUID`, `handle VARCHAR(30)`, `display_name VARCHAR(80)`, `bio VARCHAR(500)`, `avatar_asset_id UUID`, `cover_asset_id UUID`, `website_url TEXT`, `theme_preference VARCHAR(10)`, `followers_count INT`, `following_count INT`, `posts_count INT` | PK/FK `user_id -> users.id`; UNIQUE `(LOWER(handle))`; CHECK `followers_count >= 0`, `theme_preference IN ('light','dark','system')` | Account lifetime |
| `user_privacy_settings` | Visibility & Messaging Lock settings | `user_id UUID`, `is_private BOOLEAN`, `show_online_status BOOLEAN`, `messaging_lock_mode VARCHAR(20)`, `updated_at TIMESTAMPTZ` | PK/FK `user_id -> users.id`; CHECK `messaging_lock_mode IN ('everyone','followers_only','locked')` | Account lifetime |
| `user_blocks` | Bidirectional user isolation | `blocker_id UUID`, `blocked_id UUID`, `created_at TIMESTAMPTZ` | PK `(blocker_id, blocked_id)`; FKs to `users.id`; CHECK `blocker_id <> blocked_id` | Until unblocked |
| `user_mutes` | Feed muting without blocking | `muter_id UUID`, `muted_id UUID`, `created_at TIMESTAMPTZ` | PK `(muter_id, muted_id)`; FKs to `users.id`; CHECK `muter_id <> muted_id` | Until unmuted |
| `content_reports` | User/content moderation reports | `id UUID`, `reporter_id UUID`, `target_type VARCHAR(30)`, `target_id UUID`, `reason_code VARCHAR(30)`, `details TEXT`, `status VARCHAR(20)`, `reviewed_by UUID`, `created_at TIMESTAMPTZ` | PK `id`; FK `reporter_id -> users.id`; CHECK `status IN ('open','in_review','resolved','dismissed')` | 2 years |

---

## 3. Social Graph & Search (`SocialGraphModule`, `SearchModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `user_follows` | Active directed follow edges | `follower_id UUID`, `following_id UUID`, `created_at TIMESTAMPTZ` | PK `(follower_id, following_id)`; FKs to `users.id`; CHECK `follower_id <> following_id` | Until unfollow/block |
| `follow_requests` | Pending requests for private profiles | `id UUID`, `requester_id UUID`, `target_id UUID`, `status VARCHAR(15)`, `created_at TIMESTAMPTZ`, `responded_at TIMESTAMPTZ` | PK `id`; UNIQUE `(requester_id, target_id)`; CHECK `status IN ('pending','accepted','rejected')` | Purge rejected after 30d |
| `search_history` | Recent user search queries | `id UUID`, `user_id UUID`, `query_text VARCHAR(120)`, `search_scope VARCHAR(20)`, `created_at TIMESTAMPTZ` | PK `id`; FK `user_id -> users.id` | 90 days |

---

## 4. Posts, Engagement & Threads (`PostsModule`, `FeedModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `posts` | Text/Image/Video posts & threads | `id UUID`, `author_id UUID`, `community_id UUID`, `body TEXT`, `post_type VARCHAR(20)`, `visibility VARCHAR(20)`, `thread_root_id UUID`, `thread_position SMALLINT`, `likes_count INT`, `comments_count INT`, `reposts_count INT`, `status VARCHAR(20)`, `created_at TIMESTAMPTZ`, `deleted_at TIMESTAMPTZ` | PK `id`; FK `author_id -> users.id`, `thread_root_id -> posts.id`; CHECK `post_type IN ('text','image','video','thread_item')`, `visibility IN ('public','followers','community','private')` | Soft delete + 30d purge |
| `post_media` | Ordered media attachments per post | `id UUID`, `post_id UUID`, `asset_id UUID`, `sort_order SMALLINT`, `alt_text VARCHAR(300)` | PK `id`; FK `post_id -> posts.id`, `asset_id -> media_assets.id`; UNIQUE `(post_id, sort_order)` | Cascade with post |
| `hashtags` | Normalized hashtag catalog | `id UUID`, `tag VARCHAR(100)`, `posts_count INT`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `(LOWER(tag))` | Permanent |
| `post_hashtags` | Post-to-hashtag join | `post_id UUID`, `hashtag_id UUID` | PK `(post_id, hashtag_id)` | Cascade with post |
| `post_mentions` | Parsed `@handle` mentions | `post_id UUID`, `mentioned_user_id UUID` | PK `(post_id, mentioned_user_id)` | Cascade with post |
| `post_likes` | Idempotent post likes | `user_id UUID`, `post_id UUID`, `created_at TIMESTAMPTZ` | PK `(user_id, post_id)` | Until unliked |
| `post_bookmarks` | Saved posts per user | `user_id UUID`, `post_id UUID`, `created_at TIMESTAMPTZ` | PK `(user_id, post_id)` | Until unsaved |
| `post_comments` | Comments & 1-level replies | `id UUID`, `post_id UUID`, `author_id UUID`, `parent_comment_id UUID`, `body VARCHAR(2000)`, `likes_count INT`, `status VARCHAR(20)`, `created_at TIMESTAMPTZ` | PK `id`; FK `post_id -> posts.id`, `parent_comment_id -> post_comments.id` | Soft delete |
| `comment_likes` | Idempotent comment likes | `user_id UUID`, `comment_id UUID`, `created_at TIMESTAMPTZ` | PK `(user_id, comment_id)` | Until unliked |
| `post_reposts` | Simple & quote reposts | `id UUID`, `user_id UUID`, `original_post_id UUID`, `quote_body TEXT`, `created_at TIMESTAMPTZ` | PK `id`; FK `original_post_id -> posts.id`; UNIQUE `(user_id, original_post_id)` where `quote_body IS NULL` | Until unreposted |

---

## 5. 24-Hour Stories (`StoriesModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `stories` | Ephemeral 24h stories | `id UUID`, `author_id UUID`, `asset_id UUID`, `caption VARCHAR(300)`, `media_type VARCHAR(10)`, `views_count INT`, `expires_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; FK `author_id -> users.id`, `asset_id -> media_assets.id`; CHECK `expires_at = created_at + INTERVAL '24 hours'` | Hard purge 24h post-expiry |
| `story_views` | Author-visible viewer list | `story_id UUID`, `viewer_id UUID`, `viewed_at TIMESTAMPTZ` | PK `(story_id, viewer_id)` | Cascade with story |
| `story_replies` | Links story replies to 1:1 messages | `id UUID`, `story_id UUID`, `message_id UUID`, `created_at TIMESTAMPTZ` | PK `id`; FK `story_id -> stories.id`, `message_id -> messages.id` | Cascade with story |

---

## 6. Channels, Reels & Long Videos (`ChannelsModule`, `VideosModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `channels` | Normal-profile channels (no creator tier) | `id UUID`, `owner_user_id UUID`, `handle VARCHAR(40)`, `title VARCHAR(100)`, `description TEXT`, `avatar_asset_id UUID`, `banner_asset_id UUID`, `subscribers_count INT`, `status VARCHAR(20)`, `created_at TIMESTAMPTZ` | PK `id`; FK `owner_user_id -> users.id`; UNIQUE `(LOWER(handle))` | Account lifetime |
| `channel_subscriptions` | User subscriptions to channels | `channel_id UUID`, `user_id UUID`, `created_at TIMESTAMPTZ` | PK `(channel_id, user_id)` | Until unsubscribed |
| `videos` | Reels & Long Videos catalog | `id UUID`, `uploader_id UUID`, `channel_id UUID`, `video_kind VARCHAR(10)`, `title VARCHAR(200)`, `description TEXT`, `category VARCHAR(50)`, `source_asset_id UUID`, `thumbnail_asset_id UUID`, `hls_manifest_url TEXT`, `duration_seconds INT`, `status VARCHAR(20)`, `views_count BIGINT`, `likes_count INT`, `created_at TIMESTAMPTZ` | PK `id`; FK `uploader_id -> users.id`, `channel_id -> channels.id`; CHECK `video_kind IN ('reel','long')`, `status IN ('processing','ready','failed','removed')` | Account lifetime |
| `video_renditions` | Transcoded HLS quality tracks | `id UUID`, `video_id UUID`, `resolution VARCHAR(10)`, `bitrate_kbps INT`, `playlist_key TEXT`, `size_bytes BIGINT` | PK `id`; FK `video_id -> videos.id`; UNIQUE `(video_id, resolution)` | Cascade with video |
| `video_likes` | Likes on Reels & Long Videos | `user_id UUID`, `video_id UUID`, `created_at TIMESTAMPTZ` | PK `(user_id, video_id)` | Until unliked |
| `video_watch_history` | Resume playback & watch history | `id UUID`, `user_id UUID`, `video_id UUID`, `last_position_seconds INT`, `completed BOOLEAN`, `watched_at TIMESTAMPTZ` | PK `id`; UNIQUE `(user_id, video_id)` | User-clearable |

---

## 7. Media Assets & Processing (`MediaModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `media_assets` | Canonical S3/R2 uploaded files | `id UUID`, `owner_user_id UUID`, `purpose VARCHAR(30)`, `object_key TEXT`, `mime_type VARCHAR(100)`, `size_bytes BIGINT`, `width INT`, `height INT`, `checksum_sha256 CHAR(64)`, `status VARCHAR(20)`, `created_at TIMESTAMPTZ` | PK `id`; FK `owner_user_id -> users.id`; UNIQUE `object_key`; CHECK `status IN ('uploading','queued','processing','ready','failed','deleted')` | Unattached orphan purge 24h |
| `media_processing_jobs` | FFmpeg worker execution log | `id UUID`, `asset_id UUID`, `job_id VARCHAR(100)`, `worker_host TEXT`, `attempts SMALLINT`, `error_message TEXT`, `started_at TIMESTAMPTZ`, `finished_at TIMESTAMPTZ` | PK `id`; FK `asset_id -> media_assets.id` | 90 days |

---

## 8. 1:1 Messaging & Messaging Lock (`MessagingModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `conversations` | Strictly 1:1 conversations | `id UUID`, `direct_pair_key VARCHAR(80)`, `last_message_id UUID`, `last_message_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `direct_pair_key` (`LEAST(u1,u2):GREATEST(u1,u2)`) | Retained while active |
| `conversation_participants` | Exactly 2 participants per thread | `conversation_id UUID`, `user_id UUID`, `unread_count INT`, `last_read_message_id UUID`, `cleared_before_at TIMESTAMPTZ`, `is_muted BOOLEAN` | PK `(conversation_id, user_id)`; FKs to `conversations.id`, `users.id` | Account lifetime |
| `messages` | Persisted 1:1 chat messages | `id UUID`, `conversation_id UUID`, `sender_id UUID`, `client_message_id UUID`, `message_type VARCHAR(20)`, `body TEXT`, `shared_ref_type VARCHAR(20)`, `shared_ref_id UUID`, `delivery_status VARCHAR(15)`, `deleted_for_all_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `(conversation_id, sender_id, client_message_id)`; CHECK `delivery_status IN ('sent','delivered','read')` | Account lifetime |
| `message_attachments` | Media attached to messages | `id UUID`, `message_id UUID`, `asset_id UUID`, `attachment_kind VARCHAR(20)` | PK `id`; FK `message_id -> messages.id`, `asset_id -> media_assets.id` | Cascade with message |
| `message_locks` | Per-user / per-thread lock metadata | `user_id UUID`, `conversation_id UUID`, `pin_hash TEXT`, `biometric_enabled BOOLEAN`, `updated_at TIMESTAMPTZ` | PK `(user_id, conversation_id)` | Until disabled |

---

## 9. Notifications & Push (`NotificationsModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `notifications` | In-app notification inbox | `id UUID`, `recipient_id UUID`, `actor_id UUID`, `event_type VARCHAR(40)`, `entity_type VARCHAR(30)`, `entity_id UUID`, `payload JSONB`, `read_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; FK `recipient_id -> users.id` | 180 days |
| `device_push_tokens` | FCM & APNs device tokens | `id UUID`, `user_id UUID`, `platform VARCHAR(10)`, `push_token TEXT`, `is_active BOOLEAN`, `last_seen_at TIMESTAMPTZ` | PK `id`; UNIQUE `(platform, push_token)`; CHECK `platform IN ('android','ios')` | Deactivate on bounce |
| `notification_preferences` | Per-category push toggles | `user_id UUID`, `likes BOOLEAN`, `comments BOOLEAN`, `follows BOOLEAN`, `messages BOOLEAN`, `challenges BOOLEAN`, `courses BOOLEAN`, `events BOOLEAN`, `marketing BOOLEAN` | PK/FK `user_id -> users.id` | Account lifetime |

---

## 10. Communities (`CommunitiesModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `communities` | Public & private community spaces | `id UUID`, `slug VARCHAR(80)`, `name VARCHAR(120)`, `description TEXT`, `visibility VARCHAR(15)`, `cover_asset_id UUID`, `owner_id UUID`, `members_count INT`, `status VARCHAR(20)`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `(LOWER(slug))`; CHECK `visibility IN ('public','private')` | Platform lifetime |
| `community_members` | Role-based membership | `community_id UUID`, `user_id UUID`, `role VARCHAR(15)`, `status VARCHAR(15)`, `joined_at TIMESTAMPTZ` | PK `(community_id, user_id)`; CHECK `role IN ('owner','admin','moderator','member')`, `status IN ('active','banned')` | Until left/banned |
| `community_join_requests` | Private community join queue | `id UUID`, `community_id UUID`, `user_id UUID`, `status VARCHAR(15)`, `reviewed_by UUID`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `(community_id, user_id)` where `status = 'pending'` | 90 days |
| `community_moderation_logs` | Pin/remove/ban actions inside community | `id UUID`, `community_id UUID`, `actor_id UUID`, `action VARCHAR(40)`, `target_id UUID`, `reason TEXT`, `created_at TIMESTAMPTZ` | PK `id`; FK `community_id -> communities.id` | 2 years |

---

## 11. Learning Management System (`LearningModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `courses` | LMS course catalog | `id UUID`, `slug VARCHAR(100)`, `title VARCHAR(200)`, `summary TEXT`, `thumbnail_asset_id UUID`, `language VARCHAR(5)`, `level VARCHAR(20)`, `total_lessons INT`, `status VARCHAR(20)`, `created_by UUID`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `slug`; CHECK `status IN ('draft','published','archived')` | Platform lifetime |
| `course_sections` | Ordered course modules | `id UUID`, `course_id UUID`, `title VARCHAR(150)`, `sort_order SMALLINT` | PK `id`; FK `course_id -> courses.id`; UNIQUE `(course_id, sort_order)` | Cascade with course |
| `course_lessons` | Video/text/file lessons | `id UUID`, `section_id UUID`, `course_id UUID`, `title VARCHAR(200)`, `lesson_type VARCHAR(15)`, `video_id UUID`, `content_markdown TEXT`, `attachment_asset_id UUID`, `duration_seconds INT`, `sort_order SMALLINT` | PK `id`; FK `section_id -> course_sections.id`; CHECK `lesson_type IN ('video','article','resource')` | Cascade with course |
| `course_enrollments` | User course enrollment & % | `id UUID`, `course_id UUID`, `user_id UUID`, `progress_percent SMALLINT`, `completed_at TIMESTAMPTZ`, `enrolled_at TIMESTAMPTZ` | PK `id`; UNIQUE `(course_id, user_id)`; CHECK `progress_percent BETWEEN 0 AND 100` | Account lifetime |
| `lesson_progress` | Per-lesson completion tracking | `enrollment_id UUID`, `lesson_id UUID`, `watched_seconds INT`, `is_completed BOOLEAN`, `completed_at TIMESTAMPTZ` | PK `(enrollment_id, lesson_id)` | Account lifetime |
| `course_achievements` | Completion badges & certificates | `id UUID`, `user_id UUID`, `course_id UUID`, `badge_code VARCHAR(50)`, `awarded_at TIMESTAMPTZ` | PK `id`; UNIQUE `(user_id, course_id, badge_code)` | Permanent |

---

## 12. Events (`EventsModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `events` | Scheduled events with atomic capacity | `id UUID`, `organizer_id UUID`, `title VARCHAR(200)`, `description TEXT`, `event_mode VARCHAR(15)`, `venue_text TEXT`, `stream_link TEXT`, `starts_at TIMESTAMPTZ`, `ends_at TIMESTAMPTZ`, `timezone VARCHAR(50)`, `capacity INT`, `registered_count INT`, `status VARCHAR(20)`, `created_at TIMESTAMPTZ` | PK `id`; CHECK `capacity > 0`, `registered_count >= 0 AND registered_count <= capacity`, `event_mode IN ('online','in_person','hybrid')` | 3 years |
| `event_registrations` | Atomic attendee seat tickets | `id UUID`, `event_id UUID`, `user_id UUID`, `ticket_code VARCHAR(24)`, `status VARCHAR(20)`, `checked_in_at TIMESTAMPTZ`, `registered_at TIMESTAMPTZ` | PK `id`; UNIQUE `(event_id, user_id)`, UNIQUE `ticket_code`; CHECK `status IN ('confirmed','cancelled','checked_in')` | 3 years |

---

## 13. Puzzles, Tasks & Quiz Challenges — Section 14A (`ChallengesModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `challenges` | Puzzle, Task, or Quiz definition | `id UUID`, `challenge_type VARCHAR(15)`, `title VARCHAR(180)`, `description TEXT`, `language VARCHAR(5)`, `xp_reward INT`, `time_limit_seconds INT`, `max_attempts SMALLINT`, `starts_at TIMESTAMPTZ`, `ends_at TIMESTAMPTZ`, `status VARCHAR(20)` | PK `id`; CHECK `challenge_type IN ('puzzle','task','quiz')`, `xp_reward >= 0` | 3 years |
| `challenge_questions` | Quiz/Puzzle prompts & server-only answer key | `id UUID`, `challenge_id UUID`, `prompt TEXT`, `options_json JSONB`, `correct_answer_json JSONB`, `points INT`, `sort_order SMALLINT` | PK `id`; FK `challenge_id -> challenges.id` (`correct_answer_json` never serialized to client pre-submit) | Cascade with challenge |
| `challenge_tasks` | Verifiable platform task rules | `id UUID`, `challenge_id UUID`, `action_code VARCHAR(50)`, `target_count INT` | PK `id`; FK `challenge_id -> challenges.id` | Cascade with challenge |
| `challenge_attempts` | User submissions & graded score | `id UUID`, `challenge_id UUID`, `user_id UUID`, `attempt_number SMALLINT`, `answers_json JSONB`, `score INT`, `xp_awarded INT`, `passed BOOLEAN`, `submitted_at TIMESTAMPTZ` | PK `id`; UNIQUE `(challenge_id, user_id, attempt_number)` | 3 years |
| `user_challenge_stats` | Aggregated XP, streaks & rank cache | `user_id UUID`, `total_xp BIGINT`, `weekly_xp INT`, `current_streak INT`, `longest_streak INT`, `last_completed_date DATE` | PK/FK `user_id -> users.id` | Account lifetime |
| `user_badges` | Non-cash badges earned from challenges | `id UUID`, `user_id UUID`, `badge_code VARCHAR(50)`, `source_challenge_id UUID`, `awarded_at TIMESTAMPTZ` | PK `id`; UNIQUE `(user_id, badge_code)` | Account lifetime |

---

## 14. Dalle Text AI Assistant (`AiModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `ai_conversations` | Dalle text chat threads per user | `id UUID`, `user_id UUID`, `title VARCHAR(120)`, `language VARCHAR(5)`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` | PK `id`; FK `user_id -> users.id` | User-deletable / 180d |
| `ai_messages` | User prompts & Dalle text replies | `id UUID`, `conversation_id UUID`, `role VARCHAR(15)`, `content TEXT`, `prompt_tokens INT`, `completion_tokens INT`, `model_id VARCHAR(60)`, `created_at TIMESTAMPTZ` | PK `id`; FK `conversation_id -> ai_conversations.id`; CHECK `role IN ('user','assistant','system')` | Cascade with AI conversation |
| `ai_usage_quotas` | Daily prompt/token quota enforcement | `user_id UUID`, `usage_date DATE`, `prompts_used INT`, `tokens_used INT` | PK `(user_id, usage_date)` | Purge after 90d |

---

## 15. Dual-Region Payments & Ledgers (`PaymentsModule`)

> **Rule**: India (`INR`) and Nepal (`NPR`) ledgers are strictly isolated; amounts stored in minor units (`BIGINT`).

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `payment_orders` | Authoritative server-calculated orders | `id UUID`, `user_id UUID`, `advertiser_id UUID`, `order_purpose VARCHAR(30)`, `reference_id UUID`, `region_ledger CHAR(2)`, `currency CHAR(3)`, `gateway VARCHAR(20)`, `amount_minor BIGINT`, `status VARCHAR(20)`, `idempotency_key VARCHAR(100)`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `idempotency_key`; CHECK `(region_ledger = 'IN' AND currency = 'INR') OR (region_ledger = 'NP' AND currency = 'NPR')`, `gateway IN ('razorpay','cashfree','esewa','khalti')`, `amount_minor > 0` | 7 years (compliance) |
| `payment_transactions` | Gateway payment attempts & captures | `id UUID`, `order_id UUID`, `gateway VARCHAR(20)`, `gateway_order_id VARCHAR(120)`, `gateway_payment_id VARCHAR(120)`, `amount_minor BIGINT`, `currency CHAR(3)`, `status VARCHAR(20)`, `raw_verified_payload JSONB`, `verified_at TIMESTAMPTZ` | PK `id`; FK `order_id -> payment_orders.id`; UNIQUE `(gateway, gateway_payment_id)` | 7 years |
| `payment_webhook_events` | Idempotent gateway webhook inbox | `id UUID`, `gateway VARCHAR(20)`, `provider_event_id VARCHAR(150)`, `signature_valid BOOLEAN`, `payload JSONB`, `processed_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `(gateway, provider_event_id)` | 2 years |
| `currency_ledgers` | Immutable append-only INR & NPR ledger | `id UUID`, `region_ledger CHAR(2)`, `currency CHAR(3)`, `entry_type VARCHAR(20)`, `amount_minor BIGINT`, `order_id UUID`, `transaction_id UUID`, `description TEXT`, `created_at TIMESTAMPTZ` | PK `id`; CHECK `(region_ledger = 'IN' AND currency = 'INR') OR (region_ledger = 'NP' AND currency = 'NPR')`, `entry_type IN ('credit','refund','chargeback')` | 7 years (immutable) |

---

## 16. Subscriptions & Cross-Platform IAP (`SubscriptionsModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `subscription_plans` | Free, Premium Monthly & Yearly catalog | `id UUID`, `code VARCHAR(40)`, `name VARCHAR(80)`, `billing_period VARCHAR(15)`, `price_inr_minor BIGINT`, `price_npr_minor BIGINT`, `play_product_id VARCHAR(100)`, `apple_product_id VARCHAR(100)`, `ai_daily_limit INT`, `is_active BOOLEAN` | PK `id`; UNIQUE `code`; CHECK `billing_period IN ('free','monthly','yearly')` | Permanent |
| `user_subscriptions` | Authoritative subscription lifecycle | `id UUID`, `user_id UUID`, `plan_id UUID`, `source_platform VARCHAR(20)`, `external_subscription_id VARCHAR(150)`, `status VARCHAR(25)`, `current_period_start TIMESTAMPTZ`, `current_period_end TIMESTAMPTZ`, `auto_renew BOOLEAN`, `updated_at TIMESTAMPTZ` | PK `id`; FK `user_id -> users.id`, `plan_id -> subscription_plans.id`; CHECK `source_platform IN ('web_in','web_np','google_play','apple_iap')` | 7 years |
| `iap_receipts` | Play Billing & StoreKit 2 verification logs | `id UUID`, `user_id UUID`, `platform VARCHAR(15)`, `purchase_token_hash CHAR(64)`, `original_tx_id VARCHAR(120)`, `product_id VARCHAR(100)`, `verification_status VARCHAR(20)`, `raw_response JSONB`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `(platform, purchase_token_hash)` | 7 years |
| `subscription_entitlements` | Fast unified entitlement lookup | `user_id UUID`, `tier VARCHAR(20)`, `ad_free_all BOOLEAN`, `ai_daily_limit INT`, `valid_until TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` | PK/FK `user_id -> users.id`; CHECK `tier IN ('free','premium')` | Account lifetime |

---

## 17. Custom Advertising & Advertiser Portal (`CustomAdsModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `ad_packages` | Fixed manual ad duration packages | `id UUID`, `name VARCHAR(80)`, `duration_days INT`, `price_inr_minor BIGINT`, `price_npr_minor BIGINT`, `is_active BOOLEAN` | PK `id`; CHECK `duration_days > 0` | Permanent |
| `custom_ad_campaigns` | Manual-lifecycle campaigns (no RTB) | `id UUID`, `advertiser_id UUID`, `package_id UUID`, `title VARCHAR(150)`, `placement VARCHAR(20)`, `status VARCHAR(25)`, `rejection_reason TEXT`, `reviewed_by UUID`, `reviewed_at TIMESTAMPTZ`, `activated_at TIMESTAMPTZ`, `impressions_count BIGINT`, `clicks_count BIGINT`, `created_at TIMESTAMPTZ` | PK `id`; FK `advertiser_id -> advertiser_accounts.id`; CHECK `status IN ('draft','pending_review','approved','rejected','active','paused','completed')`, `placement IN ('feed','banner','video_overlay')` | 5 years |
| `custom_ad_creatives` | Approved creative assets & CTA URL | `id UUID`, `campaign_id UUID`, `headline VARCHAR(120)`, `body_text VARCHAR(300)`, `cta_label VARCHAR(40)`, `destination_url TEXT`, `asset_id UUID` | PK `id`; FK `campaign_id -> custom_ad_campaigns.id`, `asset_id -> media_assets.id` | Cascade / 5y archive |
| `custom_ad_targets` | Location & Category manual targeting | `id UUID`, `campaign_id UUID`, `target_countries TEXT[]`, `target_regions TEXT[]`, `target_categories TEXT[]` | PK `id`; UNIQUE FK `campaign_id -> custom_ad_campaigns.id` | Cascade with campaign |
| `custom_ad_events` | Deduplicated impression & click log | `id UUID`, `campaign_id UUID`, `user_id UUID`, `event_type VARCHAR(15)`, `client_surface VARCHAR(20)`, `dedup_key VARCHAR(120)`, `created_at TIMESTAMPTZ` | PK `id`; UNIQUE `dedup_key`; CHECK `event_type IN ('impression','click')` | Rollup + 1y purge |
| `custom_ad_invoices` | Manual/checkout invoice tracking | `id UUID`, `campaign_id UUID`, `advertiser_id UUID`, `region_ledger CHAR(2)`, `currency CHAR(3)`, `amount_minor BIGINT`, `payment_order_id UUID`, `status VARCHAR(20)`, `marked_paid_by UUID`, `paid_at TIMESTAMPTZ` | PK `id`; CHECK `status IN ('unpaid','paid','void')` | 7 years |

---

## 18. Google AdMob, SSV & Admin Operations (`AdmobModule`, `AdminModule`)

| Table | Purpose | Key Columns & Types | PK / FK & Constraints | Retention |
| :--- | :--- | :--- | :--- | :--- |
| `admob_config` | Remote AdMob rules & toggles | `id SMALLINT`, `ads_enabled_android BOOLEAN`, `ads_enabled_ios BOOLEAN`, `native_feed_positions INT[]`, `reels_interstitial_seconds INT`, `banner_screens TEXT[]`, `rewarded_tiers JSONB`, `max_ad_free_cap_minutes INT`, `updated_by UUID`, `updated_at TIMESTAMPTZ` | PK `id` (singleton `id = 1`); CHECK `reels_interstitial_seconds >= 30` | Permanent |
| `admob_reward_sessions` | Tracks user progress toward N rewarded views | `id UUID`, `user_id UUID`, `tier_code VARCHAR(30)`, `required_views SMALLINT`, `verified_views SMALLINT`, `grant_minutes SMALLINT`, `status VARCHAR(20)`, `expires_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; FK `user_id -> users.id`; CHECK `verified_views <= required_views` | 180 days |
| `admob_reward_events` | Cryptographically verified Google SSV callbacks | `id UUID`, `session_id UUID`, `user_id UUID`, `transaction_id VARCHAR(120)`, `ad_unit_id VARCHAR(100)`, `key_id VARCHAR(40)`, `reward_amount INT`, `reward_item VARCHAR(50)`, `raw_query TEXT`, `verified_at TIMESTAMPTZ` | PK `id`; UNIQUE `transaction_id` (replay defense) | 2 years |
| `ad_free_passes` | Active Ad-Free Reels pass per user | `user_id UUID`, `expires_at TIMESTAMPTZ`, `last_granted_minutes INT`, `source_session_id UUID`, `updated_at TIMESTAMPTZ` | PK/FK `user_id -> users.id` | Account lifetime |
| `admob_reporting_snapshots` | Synced Google AdMob Reporting API metrics | `id UUID`, `report_date DATE`, `platform VARCHAR(10)`, `ad_format VARCHAR(20)`, `ad_unit_id VARCHAR(100)`, `impressions BIGINT`, `clicks BIGINT`, `estimated_earnings_micros BIGINT`, `currency CHAR(3)`, `synced_at TIMESTAMPTZ` | PK `id`; UNIQUE `(report_date, platform, ad_unit_id)` | 5 years |
| `admin_audit_logs` | Immutable Super Admin action log | `id UUID`, `admin_user_id UUID`, `action VARCHAR(80)`, `target_type VARCHAR(40)`, `target_id UUID`, `before_state JSONB`, `after_state JSONB`, `ip_inet INET`, `correlation_id UUID`, `created_at TIMESTAMPTZ` | PK `id`; append-only (no UPDATE/DELETE) | 7 years |
| `system_settings` | Runtime feature flags & Dalle/App config | `key VARCHAR(80)`, `value_json JSONB`, `updated_by UUID`, `updated_at TIMESTAMPTZ` | PK `key` | Permanent |
| `outbox_events` | Transactional Outbox for BullMQ reliability | `id UUID`, `aggregate_type VARCHAR(50)`, `aggregate_id UUID`, `event_name VARCHAR(80)`, `payload JSONB`, `status VARCHAR(15)`, `attempts SMALLINT`, `next_attempt_at TIMESTAMPTZ`, `created_at TIMESTAMPTZ` | PK `id`; CHECK `status IN ('pending','dispatched','failed')` | Purge dispatched after 7d |
| `dead_letter_jobs` | Failed BullMQ jobs preserved for Admin replay | `id UUID`, `queue_name VARCHAR(60)`, `job_id VARCHAR(100)`, `payload JSONB`, `error_stack TEXT`, `status VARCHAR(20)`, `created_at TIMESTAMPTZ`, `resolved_at TIMESTAMPTZ` | PK `id`; CHECK `status IN ('open','replayed','ignored')` | 90 days |
