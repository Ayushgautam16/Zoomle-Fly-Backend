# Zoomle Fly — Business Rules

## 1. Purpose

This document codifies deterministic domain invariants and operational business rules enforced in `Zoomle-Fly-Backend` and mirrored in client UI validation. Where a numeric threshold depends on client sign-off, it references the configurable parameter in `PENDING_CLIENT_CONFIRMATIONS.md`.

---

## 2. Identity, Privacy & Social Graph Rules

| Rule ID | Rule Statement | Enforcement Layer |
| :--- | :--- | :--- |
| **BR-SOC-01** | Usernames (`handle`) are globally unique case-insensitively (`LOWER(handle)`), 3–30 characters (`[a-zA-Z0-9_.]`), and cannot match reserved system routes (`admin`, `api`, `zoomle`, `support`, `dalle`). | DB Unique Index + `UsersService` DTO validation |
| **BR-SOC-02** | When User A blocks User B, the block is **bidirectionally isolating**: neither user can view the other's profile, posts, comments, stories, reels, channels, or initiate 1:1 messages; any existing follow edges in both directions are automatically severed, and follow counts are decremented inside the same DB transaction. | `BlocksService` transaction + Feed/Search/Chat query guards |
| **BR-SOC-03** | Private accounts (`is_private = true`) hide posts, stories, and followers lists from non-approved viewers; following a private account creates a `pending` row in `follow_requests` rather than an active edge in `user_follows`. | `SocialGraphService` + `PostsService` |
| **BR-SOC-04** | Every user has a single normal profile (`users`); Channels are owned directly by normal users without separate creator tiers, payout statuses, or creator badges. | Schema constraint (`channels.owner_user_id -> users.id`) |

---

## 3. Content, Feed, Stories & Video Rules

| Rule ID | Rule Statement | Enforcement Layer |
| :--- | :--- | :--- |
| **BR-CNT-01** | Stories automatically expire exactly **24 hours** (`expires_at = created_at + INTERVAL '24 hours'`) after creation. Expired stories are excluded from all read queries immediately and archived/purged by a scheduled BullMQ cleanup job. | SQL `WHERE expires_at > NOW()` + `worker` cron |
| **BR-CNT-02** | Video posts, Reels, and Long Videos remain in `processing` state until `media-worker` finishes FFmpeg validation, thumbnail extraction, and HLS packaging (`ready`). Unready media never enters public feeds. | `VideosService` + `media-worker` status transition |
| **BR-CNT-03** | Likes (`post_likes`, `comment_likes`) and Bookmarks (`post_bookmarks`) are strictly idempotent per `(user_id, target_id)`. Re-liking returns current state without incrementing counters twice; counters are updated atomically inside the same transaction. | Composite PK `(user_id, post_id)` + transaction |
| **BR-CNT-04** | Multi-part Threads preserve explicit ordering via `(thread_root_post_id, thread_position)`; deleting a root post soft-deletes or marks `[deleted]` while preserving reply integrity per visibility rules. | `posts` self-referential FK + `thread_position` |
| **BR-CNT-05** | Watch History (`video_watch_history`) stores one authoritative record per `(user_id, video_id)` updated via `UPSERT` (`last_position_seconds`, `completed`, `watched_at`). | Unique `(user_id, video_id)` |

---

## 4. 1:1 Messaging & Messaging Lock Rules

| Rule ID | Rule Statement | Enforcement Layer |
| :--- | :--- | :--- |
| **BR-MSG-01** | Every conversation has **at most 2 participants** (`conversation_type = 'direct'`), enforced deterministically via canonical sorted pair key `LEAST(user_a, user_b) || ':' || GREATEST(user_a, user_b)` so duplicate 1:1 threads between the same two users cannot be created under race conditions. | Unique index on `direct_pair_key` |
| **BR-MSG-02** | Messaging Lock (`message_locks` / `user_privacy_settings.messaging_lock_mode`): `everyone` permits any unblocked user; `followers_only` rejects new thread initiation unless recipient follows sender (or mutual rule per config); `locked` blocks all new incoming initiation and gates protected thread access behind local client PIN/biometric unlock where enabled. | `MessagingPolicyService` on REST & Socket.IO |
| **BR-MSG-03** | Client retry deduplication requires `client_message_id` (UUIDv4) unique per `(conversation_id, sender_id)`. Duplicate emits return the existing persisted message ACK instead of inserting a second row. | Unique index `(conversation_id, sender_id, client_message_id)` |

---

## 5. Communities, LMS, Events & Challenges (Section 14A) Rules

| Rule ID | Rule Statement | Enforcement Layer |
| :--- | :--- | :--- |
| **BR-ECO-01** | Community moderation actions (`remove_post`, `ban_member`, `approve_member`) require `role IN ('owner', 'admin', 'moderator')` within that specific `community_id`, or platform-wide `super_admin` override. | `CommunityRoleGuard` |
| **BR-ECO-02** | LMS Course Achievements unlock automatically inside the lesson completion transaction once `completed_lessons / total_published_lessons == 100%` for an enrolled user, idempotently (`UNIQUE (user_id, course_id, achievement_id)`). | `LearningService` transaction |
| **BR-ECO-03** | Event registration must never oversell capacity (`registered_count <= capacity`). Registrations lock the target `events` row with `SELECT ... FOR UPDATE`, verify `status = 'published'` and `registered_count < capacity`, insert `event_registrations`, and increment `registered_count` atomically. | `EventsService` DB transaction (`FOR UPDATE`) |
| **BR-ECO-04** | **Section 14A Challenges**: Quizzes and Puzzles validate submitted answers exclusively on the server (`challenges.correct_answer_hash` or server-side answer key never sent in the question payload to clients). | `ChallengesService` (DTO strips answer keys) |
| **BR-ECO-05** | Challenge rewards grant non-monetary XP, streaks, and badges only. XP/points cannot be converted to INR/NPR, transferred between users, or withdrawn. | Domain boundary (no wallet/withdrawal tables) |

---

## 6. Payments, Subscriptions & Ledger Rules

| Rule ID | Rule Statement | Enforcement Layer |
| :--- | :--- | :--- |
| **BR-PAY-01** | **Strict INR vs. NPR Ledger Separation**: India payments (`INR` via Razorpay/Cashfree) and Nepal payments (`NPR` via eSewa/Khalti) are recorded with explicit `currency` (`'INR' | 'NPR'`) and `region_ledger` (`'IN' | 'NP'`). The system **never** sums, mixes, or performs runtime FX conversions between INR and NPR totals in financial reports or checkout flows. | `payment_orders`, `currency_ledgers` CHECK constraints & Admin queries |
| **BR-PAY-02** | **Server-Authoritative Pricing**: Clients submit only `plan_id` (or `campaign_id`) and `currency`/`region`; the backend resolves price, tax, and total from PostgreSQL before creating a gateway order. Client-supplied price fields are ignored/rejected. | `PaymentsService` |
| **BR-PAY-03** | Webhook & Callback Verification: Razorpay/Cashfree webhooks require constant-time HMAC-SHA256 signature verification against the raw request body; eSewa/Khalti callbacks require server-to-server status lookup verification before marking any order `paid`. | `WebhookVerifier` + `Idempotency` unique key on `(provider, provider_event_id)` |
| **BR-PAY-04** | **Unified Cross-Platform Subscription Entitlement**: Regardless of whether Premium Monthly/Yearly was purchased on Android (Play Billing), iOS (StoreKit 2), or Web (INR/NPR), a single active record in `subscription_entitlements` grants Premium perks across all apps logged into that `user_id`. | `EntitlementsService` |
| **BR-PAY-05** | Only **one active recurring auto-renewing store subscription** per user should be held at a time; UI checks existing active entitlement before initiating duplicate checkout on another platform. | `SubscriptionsService` pre-check |

---

## 7. Custom Advertising & Google AdMob Rules

| Rule ID | Rule Statement | Enforcement Layer |
| :--- | :--- | :--- |
| **BR-ADS-01** | **Manual Custom Ad Lifecycle**: Custom campaigns cannot transition directly from `draft` to `active`. Every submitted campaign enters `pending_review` and requires explicit Super Admin `approved` action (plus settled invoice/payment) before serving in feeds. | `CampaignStateMachine` |
| **BR-ADS-02** | **No Programmatic / Auto-Budgeting**: Custom Ads do not execute RTB auctions, dynamic CPM/CPC bidding, or automated daily budget throttling. Delivery uses weighted/round-robin selection among manually active, geo/category-matched campaigns. | `CustomAdDeliveryService` |
| **BR-ADS-03** | **Ad Suppression for Premium & Ad-Free Passes**: Users with an active `Premium` subscription receive **zero** AdMob Native Feed Ads, **zero** Adaptive Top Banners, and **zero** Reels Interstitials. Users with an active `Ad-Free Reels Pass` receive **zero** Reels Interstitials until `pass.expires_at`, while Feed/Banner ads remain governed by their subscription tier. | `AdsConfigService` + Client Ad Controller |
| **BR-ADS-04** | **Native Feed Ad Slots**: When ads are enabled for a user, Google AdMob Native Ads render at Feed indices **`5`** and **`10`** (1-based positions, or configurable remote array `[5, 10]`), while approved Custom Ads occupy non-colliding slots (default `[3, 8]`) to avoid policy violations. | `FeedService` / Mobile Feed Assembler |
| **BR-ADS-05** | **Reels Interstitial Active Timer**: The client Reels timer counts **only active foreground video playback seconds** (pauses immediately when app backgrounds, user leaves Reels tab, or playback pauses) and triggers an AdMob Interstitial once elapsed active watch time reaches `admob_config.reels_interstitial_seconds` (default `210s`), resetting on ad impression/close. | Mobile `ReelsWatchTimer` hook |
| **BR-ADS-06** | **Google AdMob SSV Mandatory Verification**: No Rewarded Ad-Free Reels pass may ever be granted solely on client SDK `onUserEarnedReward` callback. The pass is granted/extended **only** when `GET /api/v1/admob/ssv/callback` verifies Google's ECDSA P-256 SHA-256 signature using public keys from `https://www.gstatic.com/admob/reward/verifier-keys.json` and records a globally unique `transaction_id`. | `AdmobSsvService` |

---

## 8. Dalle AI & Localization Rules

| Rule ID | Rule Statement | Enforcement Layer |
| :--- | :--- | :--- |
| **BR-AI-01** | **Dalle** accepts and returns **text only** (UTF-8 supporting English, Hindi, and Nepali). Image generation requests or voice payloads are rejected with a polite capability message. | `AiService` + System Prompt |
| **BR-AI-02** | AI daily quotas are checked atomically per UTC/local day before calling the upstream LLM; exceeding quota returns HTTP `429` (`AI_QUOTA_EXCEEDED`) with upgrade prompt for Free users. | `AiQuotaService` (Redis + PG) |
| **BR-I18N-01** | UI localization supports `en`, `hi`, `ne`. User-generated content (posts, comments, chat, course body) is stored and displayed verbatim without automatic machine translation. | `packages/localization` |
