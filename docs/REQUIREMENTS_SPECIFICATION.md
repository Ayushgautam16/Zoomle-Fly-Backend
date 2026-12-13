# Zoomle Fly — Requirements Specification

## 1. Document Purpose & Authority

This Requirements Specification translates the **Zoomle Fly Revised Quotation (10 December 2026, ₹3,80,000, ~187 requirement points)** and the **Master Development Specification** into verifiable functional, non-functional, security, compliance, and operational requirements across all five client surfaces and the central backend.

Requirement IDs follow deterministic domain prefixes (`AUTH`, `PROF`, `SOC`, `FEED`, `POST`, `STRY`, `REEL`, `VID`, `CHAN`, `MSG`, `COMM`, `LMS`, `EVT`, `PZL`, `I18N`, `AI`, `PAY`, `SUB`, `CAD`, `ADM`, `MOD`, `SEC`, `INF`, `PUB`) and map directly to `FEATURE_TRACEABILITY_MATRIX.md`.

---

## 2. Functional Requirements by Domain

### 2.1 Identity, Authentication & Account Security (`AUTH-01` – `AUTH-12`)
- **AUTH-01**: Email/password and phone/OTP registration and login with normalized identity storage (lowercase email, E.164 phone number).
- **AUTH-02**: Social OAuth login (Google Sign-In on Android/iOS/Web; Apple Sign-In mandatory on iOS when third-party social login is present per App Store Guideline 4.8).
- **AUTH-03**: Short-lived JWT access tokens (RS256/EdDSA, 15 min TTL) + rotating opaque/hashed refresh tokens stored in PostgreSQL (`user_sessions`) with device fingerprint, IP/UA metadata, and theft-detection reuse revocation.
- **AUTH-04**: Separate authentication realms and token audiences (`customer`, `admin`, `advertiser`) preventing cross-app session reuse.
- **AUTH-05**: Password hashing via Argon2id (`memoryCost >= 65536`, `timeCost >= 3`) and constant-time comparison (`crypto.timingSafeEqual`) for secret/token checks.
- **AUTH-06**: Account verification flows (email/phone OTP with Redis-backed rate limits, resend cooldowns, and max attempt lockouts).
- **AUTH-07**: Password reset via time-limited signed single-use token/OTP and immediate invalidation of all active refresh sessions upon reset.
- **AUTH-08**: Self-service account deactivation and permanent deletion workflow compliant with Google Play Data Safety & Apple App Store Account Deletion Policy (soft-delete grace window + scheduled anonymization/PII purge).
- **AUTH-09**: Multi-device session list and "Log out all other devices" / revoke specific session capability.
- **AUTH-10**: Super Admin MFA/TOTP enforcement (recommended for all admin accounts) and strict RBAC role assignment (`super_admin`, `moderator`, `finance_ops`, `support_agent`).
- **AUTH-11**: Advertiser account registration, business profile verification status (`pending`, `approved`, `suspended`), and scoped authentication.
- **AUTH-12**: Rate limiting and brute-force protection on all `/auth/*` endpoints backed by Redis sliding windows.

### 2.2 User Profiles, Privacy & Safety (`PROF-01` – `PROF-09`)
- **PROF-01**: Standard user profiles with handle (`@username` unique case-insensitive), display name, bio, avatar, cover image, website/link, preferred language (`en`/`hi`/`ne`), and theme preference (`light`/`dark`/`system`).
- **PROF-02**: Privacy controls: Public vs. Private profile toggle (private profiles require follow request acceptance before posts/stories appear to followers).
- **PROF-03**: Block & Unblock users — bidirectional exclusion from feeds, search, comments, profile views, stories, and 1:1 messaging.
- **PROF-04**: Mute users — hides muted user's posts/reels from home feed without notifying the muted user or breaking follow state.
- **PROF-05**: User & Content Reporting — structured report reasons (`spam`, `harassment`, `hate_speech`, `nudity`, `copyright`, `scam`, `other`) routed to Super Admin moderation queue.
- **PROF-06**: Unified global search across users, posts, reels, long videos, channels, communities, courses, events, and challenges with block-filtering and cursor pagination.
- **PROF-07**: Note: No dedicated Creator Profiles or Creator Analytics dashboards (excluded per Revised Quotation).
- **PROF-08**: Online presence / last-seen visibility toggle synchronized with Socket.IO presence state.
- **PROF-09**: Push notification preference granularity (likes, comments, follows, messages, challenges, courses, events, marketing/ads).

### 2.3 Social Graph, Feed & Posts (`SOC-01` – `POST-10`)
- **SOC-01**: Follow / Unfollow / Remove Follower + Follow Request approval/rejection for private accounts, maintaining atomic denormalized follower/following counters.
- **FEED-01**: Home Feed combining followed accounts + relevant public/discovery items + injected AdMob Native Ads (at Feed positions **5** and **10**) and approved Custom Native/Feed Ads.
- **FEED-02**: Explore / Trending Feed filtered by category, language, and recency/engagement score.
- **FEED-03**: Cursor-based keyset pagination (`cursor`, `limit`) ensuring deterministic scrolling without duplicate or skipped items during live inserts.
- **POST-01**: Create, edit (within configurable edit window or marked edited), and delete Text, Single/Multi-Image (up to configurable max, e.g., 10), and Video Posts.
- **POST-02**: Hashtag extraction (`#tag`), user mention parsing (`@handle`) with mention notifications, and post visibility (`public`, `followers`, `private`).
- **POST-03**: Likes / Reactions (idempotent toggle with atomic count update) and Bookmarks / Saved Posts.
- **POST-04**: Hierarchical Comments & Replies (threaded up to 2 levels in UI, cursor-paginated, likeable, reportable, deletable by author or admin).
- **POST-05**: Reposts (simple repost and quote-repost referencing original post ID, respecting original post visibility/deletion).
- **POST-06**: Threads — multi-part linked posts authored sequentially under a parent thread ID with ordered sequence indices.
- **POST-07**: Shareable deep links (`https://zoomlefly.com/p/:id` / Universal Links & App Links) and in-app share-to-1:1-chat.

### 2.4 Stories, Reels, Long Videos & Channels (`STRY-01` – `CHAN-06`)
- **STRY-01**: 24-hour expiring image/short-video Stories with viewer list (author-only), reply-to-DM integration, and automated expiry cleanup job.
- **STRY-02**: Story highlights / archive visibility for the authoring user if enabled, or strict 24h TTL archival.
- **REEL-01**: Vertical full-screen Reels player with pre-fetched next-item buffering, swipe navigation, likes, comments, repost/share, and audio/caption metadata.
- **REEL-02**: Reels active watch timer tracking (client active playback seconds excluding background/paused/idle time) triggering AdMob Interstitial at ~210 seconds (unless user holds active Premium subscription or Ad-Free Reels pass).
- **VID-01**: Long-form Video Library supporting multi-bitrate HLS transcoding via `media-worker` (360p, 480p, 720p, 1080p), poster thumbnails, duration metadata, categories, and chapters/descriptions.
- **VID-02**: Watch History (`video_watch_history`) tracking playback position (`last_position_seconds`), completion state, and continue-watching list with clear-history action.
- **CHAN-01**: Channels owned by **normal user profiles** (no separate creator account type or creator-monetization tier): channel name, handle, description, banner, avatar, subscribe/unsubscribe, and organized video/post playlists.

### 2.5 Real-Time 1:1 Messaging & Messaging Lock (`MSG-01` – `MSG-09`)
- **MSG-01**: Real-time 1:1 conversations over Socket.IO with Redis adapter for horizontal scaling, persisted in PostgreSQL (`conversations`, `messages`).
- **MSG-02**: Support for text messages, media attachments (images, short video, documents via pre-signed upload), shared posts/reels/courses/events, and emoji reactions.
- **MSG-03**: Client-generated `clientMessageId` / `Idempotency-Key` guaranteeing zero duplicate messages on mobile network retries.
- **MSG-04**: Delivery receipts (`sent`, `delivered`, `read`) and typing indicators scoped to the 1:1 conversation room.
- **MSG-05**: **Messaging Lock**: Users can enable Messaging Lock (`everyone`, `followers_only`, `locked`). When `locked` (or `followers_only` for non-followers), incoming initiation is blocked at both REST and Socket.IO layers (optional message request state or hard block per client confirmation), and locked threads can require device/PIN unlock on client.
- **MSG-06**: Full-text / substring search across messages within a conversation or across user's conversations.
- **MSG-07**: Delete for me / Unsend (delete for both within configurable window) and clear conversation history.
- **MSG-08**: Explicit exclusion: **NO** group chat, **NO** audio calls, **NO** video calls, **NO** group conferencing.

### 2.6 Communities, LMS, Events, Challenges & Dalle AI (`COMM-01` – `AI-06`)
- **COMM-01**: Create and join Public or Private Communities (private requires join request approval or invite link).
- **COMM-02**: Community roles (`owner`, `admin`, `moderator`, `member`) with role-scoped post approval, pin post, member kick/ban, and community rule enforcement.
- **LMS-01**: Structured Courses (`courses` → `course_sections` → `course_lessons`) supporting video lessons, reading/markdown lessons, and downloadable attachments.
- **LMS-02**: Enrollment tracking, per-lesson completion & playback progress (`lesson_progress`), overall course completion percentage, and earned **Achievements / Completion Badges** (`course_achievements`).
- **LMS-03**: Explicit exclusion: **NO** live streaming classes and **NO** advanced proctored/branching examination engines.
- **EVT-01**: Event creation and discovery (online or physical venue, start/end timestamps with timezone, capacity limit, cover image, category, free or ticketed).
- **EVT-02**: Atomic seat registration using PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) on `events` to guarantee `registered_count <= capacity` under high concurrency, generating unique registration/ticket codes.
- **EVT-03**: Organizer attendee list view, check-in status, and cancellation/refund hooks (if paid).
- **PZL-01 (Section 14A)**: Puzzles, Tasks & Quiz Challenges module — Super Admin/curated interactive puzzles (word/logic/pattern), daily/milestone platform tasks (e.g., complete lesson, watch reel, daily check-in), and multi-question timed/scored quizzes.
- **PZL-02**: Challenge submissions validated server-side (correctness check, single-attempt or configurable retry rules, time-window enforcement), awarding non-cash XP/points, streaks, badges, and leaderboard rankings.
- **PZL-03**: Explicit constraint: Challenge points/rewards are **non-monetary** in-app progression only (no transferable cash wallet or cash withdrawals).
- **I18N-01**: Multi-language UI across Web & Mobile supporting **English (`en`)**, **Hindi (`hi`)**, and **Nepali (`ne`)** with instant switching and persisted user preference. Zero automatic UGC translation.
- **AI-01**: **Dalle** Text-Only AI Assistant accessible inside Customer Web and Mobile apps: multi-turn contextual text chat persisted per user (`ai_conversations`, `ai_messages`).
- **AI-02**: Server-side prompt safety moderation, configurable per-tier rate limits (e.g., Free daily cap vs. Premium higher cap), token usage logging, and graceful fallback on upstream LLM timeout/quota error.
- **AI-03**: Explicit exclusions: **NO** AI image generation, **NO** voice AI, **NO** custom model training/fine-tuning.

### 2.7 Payments, Subscriptions, Custom Ads & Google AdMob (`PAY-01` – `ADM-12`)
- **PAY-01**: Dual-region payment gateway abstraction with strict currency & ledger separation:
  - **India (INR)**: Razorpay / Cashfree checkout orders, signature-verified webhooks, payment verification.
  - **Nepal (NPR)**: eSewa / Khalti checkout initiation, server-to-server verification (`lookup`/status API), webhook/callback validation.
- **PAY-02**: Zero trust of client amounts — all order totals calculated strictly server-side from authoritative `subscription_plans` or `ad_packages` tables.
- **SUB-01**: Subscription plans: **Free**, **Premium Monthly**, **Premium Yearly** (regional pricing in INR and NPR, plus Google Play Billing SKUs and Apple StoreKit 2 Product IDs).
- **SUB-02**: Cross-platform entitlement unification (`user_subscriptions` + `subscription_entitlements`): purchasing Premium via Android (Play Billing), iOS (StoreKit 2), or Web (Razorpay/Cashfree/eSewa/Khalti) unlocks Premium benefits (ad-free experience across Feed/Banners/Interstitials, higher Dalle AI quota, badge) everywhere.
- **SUB-03**: Real-Time Developer Notifications (RTDN via Google Cloud Pub/Sub) and Apple App Store Server Notifications v2 handling renewals, grace periods, cancellations, and refunds.
- **CAD-01**: Custom Advertising & Advertiser Dashboard with **manual lifecycle only** (`draft` → `submitted` → `under_review` → `approved` / `rejected` → `active` → `paused` → `completed`).
- **CAD-02**: Location (country/state/city) and Category targeting; manual payment/invoice settlement; impression & click tracking with basic deduplication and dashboard reporting.
- **CAD-03**: Explicit exclusions: **NO** automated daily/total auto-budget pacing, **NO** automated start/end scheduling triggers beyond manual activation/review, **NO** automated bidding, RTB, or programmatic exchange integration.
- **ADM-01**: Google AdMob SDK (`react-native-google-mobile-ads`) integrated into Android & iOS Custom Dev Builds with Google UMP consent and iOS ATT prompt.
- **ADM-02**: **Native Feed Ads** rendered at deterministic feed indices **5** and **10** (and configurable repeating intervals if approved), using semantic Light/Dark card styling matching Stitch tokens.
- **ADM-03**: **Reels Interstitial Ads** triggered by an active-playback timer (~210 seconds default, remote-configurable via `/api/v1/ads/config`), suppressed when user has active Premium subscription or active Ad-Free Reels pass.
- **ADM-04**: **Adaptive Top Banners** anchored safely below headers on eligible mobile screens, suppressed for Premium users.
- **ADM-05**: **Rewarded Ad-Free Reels** — users watch N rewarded ads (proposed **2 / 3 / 5 ads** → **10 / 20 / 30 minutes** Ad-Free Reels pass).
- **ADM-06**: **Mandatory Server-Side Verification (SSV)**: Mobile AdMob SDK passes `user_id` (`custom_data` signed/correlated with `reward_session_id`), Google invokes `GET /api/v1/admob/ssv/callback`, backend fetches and caches Google's ECDSA P-256 public keys from `https://www.gstatic.com/admob/reward/verifier-keys.json`, verifies the ECDSA SHA-256 signature over the exact raw query payload before `signature=`/`key_id=`, checks `transaction_id` uniqueness for idempotency, records `admob_reward_events`, and grants/extends `ad_free_passes`.
- **ADM-07**: **Super Admin AdMob Controls & Reporting API**: Admin panel toggles ad placements globally/per-OS, edits interstitial timer & rewarded tier rules (`admob_config`), and views synced revenue/impression/eCPM metrics pulled via Google AdMob Reporting API (`admob_reporting_snapshots`).

---

## 3. Non-Functional Requirements

| Category | Target / Standard |
| :--- | :--- |
| **API Latency** | P95 < 200ms for read endpoints (feed/profile/search via Redis cache), P95 < 450ms for writes; Media transcoding asynchronous via `media-worker`. |
| **Availability** | 99.9% API uptime target; graceful degradation if Redis cache misses or Dalle LLM provider throttles. |
| **Security & Privacy** | TLS 1.3 in transit; AES-256 at rest for secrets/tokens; strict CORS allowlists per web origin; `HttpOnly`, `SameSite=Lax`, `Secure` cookies for web sessions; `expo-secure-store` for mobile tokens; Helmet, Zod/class-validator DTO validation, parameterized SQL/Prisma; zero secrets in client bundles or VCS (Gitleaks enforced in CI). |
| **Concurrency & Integrity** | PostgreSQL `SERIALIZABLE` / `READ COMMITTED` + `SELECT ... FOR UPDATE` for Event capacity & Reward/Payment state transitions; Transactional Outbox for reliable event/notification dispatch; `Idempotency-Key` support on chat, payments, rewards, and registrations. |
| **Observability** | Structured JSON logs via Pino with `correlationId`; OpenTelemetry traces across API → DB → Redis → BullMQ; Prometheus/Grafana-ready health & metrics endpoints (`/health/live`, `/health/ready`). |
| **UI & Accessibility** | Dual Theme (Light + Dark) on every Web & Mobile screen; `Inter` + `Noto Sans Devanagari`; 4px grid; ≥48px touch targets; WCAG AA text contrast; 0px media corner radius per Stitch visual specification. |
