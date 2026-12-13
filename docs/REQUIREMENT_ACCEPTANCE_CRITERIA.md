# Zoomle Fly — Requirement Acceptance Criteria (Given / When / Then)

**Document Status**: Phase 1 Verification Specification  
**Scope**: All 21 In-Scope Modules (`AUTH`, `PROF`, `SOC`, `FEED`, `POST`, `STRY`, `REEL`, `VID`, `CHAN`, `MSG`, `COMM`, `LMS`, `EVT`, `PZL`, `I18N`, `AI`, `PAY`, `SUB`, `CAD`, `ADM`, `MOD`)  
**Companion Documents**: `REQUIREMENTS_SPECIFICATION.md`, `FEATURE_TRACEABILITY_MATRIX.md`, `TESTING_STRATEGY.md`, `SECURITY_TEST_MATRIX.md`

---

## 1. Verification Layer Legend

| Layer Tag | Execution Stack | Timing |
|---|---|---|
| **Unit** | Jest / Vitest (`apps/api`, `packages/*`) | Every PR (CI) |
| **Integration** | Supertest + Real PostgreSQL 16 + Real Redis 7 (Docker) | Every PR / Phase Exit Gate |
| **Concurrency / Load** | `Promise.all` integration + `k6` scripts | Phase 11, 16, 20 |
| **Web E2E** | Playwright (`customer-web`, `super-admin`, `advertiser-dashboard`, Light + Dark) | Phase Exit + Phase 21 |
| **Mobile Device QA** | Maestro + Expo Custom Dev Build (`expo-dev-client` Android & iOS) | Phase 18, 19, 21 |

---

## 2. Module Acceptance Criteria

### 2.1 `AUTH` — Identity, Authentication & Account Security (`AUTH-01`–`AUTH-12`)
1. **AC-AUTH-01 (Normalized Registration & Argon2id)**:
   - **Given** a new user submits `POST /api/v1/auth/register` with mixed-case email `User@Example.COM` or E.164 phone and valid password;
   - **When** the API validates DTO and persists the account;
   - **Then** email is stored lowercase, password is hashed with Argon2id (`memoryCost >= 65536`, `timeCost >= 3`), an OTP verification challenge is issued, and `role` remains `USER` regardless of any extra JSON fields (`400` on unknown fields).
   - **Verification Layer**: Unit, Integration.
2. **AC-AUTH-02 (OAuth & Mandatory iOS Apple Sign-In)**:
   - **Given** an iOS build displays Google Sign-In on `E03`/`E04`;
   - **When** the login screen renders on iOS and a user taps "Continue with Apple";
   - **Then** Apple Sign-In is prominently available (Guideline 4.8), exchanges a verified Apple identity token via `POST /api/v1/auth/oauth/apple`, and issues a `customer` realm session.
   - **Verification Layer**: Integration (mock JWKS), Mobile Device QA (iOS Dev Build).
3. **AC-AUTH-03 (Refresh Token Rotation & Theft Detection)**:
   - **Given** a logged-in client holds refresh token `RT1` in session family `F1` and rotates it via `POST /api/v1/auth/refresh` to obtain `RT2`;
   - **When** an attacker or stale client replays `RT1`;
   - **Then** the backend detects reuse, immediately revokes all tokens in `F1`, returns `401 UNAUTHORIZED`, and requires re-authentication.
   - **Verification Layer**: Integration (`SEC-AUTH-02`).
4. **AC-AUTH-04 (Realm Isolation & Admin MFA)**:
   - **Given** a valid `customer` JWT (`aud: zoomlefly-web`) or an unverified `admin` login without TOTP;
   - **When** presented to `/api/v1/admin/*` or `/api/v1/advertiser/*`;
   - **Then** the API rejects `customer` tokens with `401 AUDIENCE_MISMATCH` and blocks unverified admins with `403 MFA_REQUIRED`.
   - **Verification Layer**: Integration (`SEC-AUTH-01`, `SEC-AUTH-04`), Web E2E.
5. **AC-AUTH-05 (OTP Rate Limiting & Password Reset Session Revocation)**:
   - **Given** an attacker submits `> 5` incorrect OTPs or a user completes `POST /api/v1/auth/password/reset`;
   - **When** the threshold is exceeded or password reset commits;
   - **Then** Redis sliding-window limiter returns `429 Too Many Requests` on brute force, and password reset invalidates 100% of existing `user_sessions`.
   - **Verification Layer**: Integration (`SEC-AUTH-03`).
6. **AC-AUTH-06 (Self-Service Account Deletion)**:
   - **Given** an authenticated user confirms permanent deletion on `ST01` / `/settings/account`;
   - **When** `POST /api/v1/auth/account/delete` executes;
   - **Then** all sessions are revoked immediately, account enters the configured soft-delete grace window (default `14` days), and the scheduled `worker` anonymizes PII upon grace expiry.
   - **Verification Layer**: Integration, Web E2E, Mobile Device QA.

### 2.2 `PROF` — User Profiles, Privacy, Search & Notifications (`PROF-01`–`PROF-09`)
1. **AC-PROF-01 (Unique Handle & Normal Profile Model)**:
   - **Given** a user updates `@handle` via `PATCH /api/v1/users/me` to a taken or reserved string (`admin`, `dalle`, `zoomle`);
   - **When** the request is processed;
   - **Then** the API returns `409 Conflict` or `400 Bad Request` case-insensitively, and no creator-only badge or payout fields exist on the profile schema.
   - **Verification Layer**: Unit, Integration.
2. **AC-PROF-02 (Private Account Visibility)**:
   - **Given** User B sets `is_private = true` and User A is not an approved follower;
   - **When** User A fetches `GET /api/v1/users/:handle`, posts, stories, or followers of User B;
   - **Then** posts, stories, and follower lists are hidden and follow attempts create a `pending` row in `follow_requests`.
   - **Verification Layer**: Integration, Web E2E, Mobile Device QA.
3. **AC-PROF-03 (Bidirectional Block Isolation)**:
   - **Given** User A blocks User B via `POST /api/v1/users/:bId/block`;
   - **When** either user queries Home Feed, Explore, Global Search, Comments, Stories, or 1:1 Chat;
   - **Then** existing follow edges in both directions are atomically deleted, counters decrement accurately, and neither user can view or message the other (`403 Forbidden`).
   - **Verification Layer**: Integration (`SEC-IDOR-04`), Web E2E.
4. **AC-PROF-04 (Mute, Report & Notification Preferences)**:
   - **Given** User A mutes User C, disables `likes` push notifications, and submits a `spam` report against Post `P1`;
   - **When** User C posts, someone likes User A's post, and the report saves;
   - **Then** User C's posts disappear from User A's Home Feed without notifying User C, `likes` push dispatch is suppressed while in-app notification honors preferences, and `content_reports` queues the item in Super Admin `ADM04`.
   - **Verification Layer**: Integration, Web E2E.

### 2.3 `SOC` — Social Graph (`SOC-01`)
1. **AC-SOC-01 (Atomic Follow Counters & Follow Request Lifecycle)**:
   - **Given** User A sends concurrent follow/unfollow requests or approves a pending follow request on `P03`;
   - **When** transactions commit in `SocialGraphModule`;
   - **Then** `followers_count` and `following_count` match exact `COUNT(*)` of `user_follows` with zero negative or drifted counts, and duplicate follow calls are idempotent.
   - **Verification Layer**: Integration, Concurrency.

### 2.4 `FEED` — Home Feed, Explore & Deterministic Pagination (`FEED-01`–`FEED-03`)
1. **AC-FEED-01 (Cursor Pagination Determinism)**:
   - **Given** a feed has 50 posts and new posts are inserted while a user paginates from Page 1 to Page 2 using `cursor`;
   - **When** Page 2 is fetched via `GET /api/v1/feed/home?cursor=...`;
   - **Then** zero duplicate posts appear and zero older posts are skipped across the page boundary.
   - **Verification Layer**: Integration.
2. **AC-FEED-02 (AdMob Slots 5 & 10 + Custom Ad Non-Collision)**:
   - **Given** a Free-tier mobile user loads `M01` Home Feed while both Custom Ads and AdMob Native Ads are enabled;
   - **When** the feed renders items 1 through 15;
   - **Then** AdMob Native Ads render at positions `5` and `10`, approved Custom Ads render at non-colliding slots (`3` and `8`), and Premium subscribers see `0` AdMob ads.
   - **Verification Layer**: Unit, Mobile Device QA (`ADM-09`–`ADM-16`).

### 2.5 `POST` — Posts, Likes, Comments, Bookmarks, Reposts & Threads (`POST-01`–`POST-07`)
1. **AC-POST-01 (Multi-Part Threads & Media Constraints)**:
   - **Given** a user authors a 3-part Thread with hashtags/mentions and up to 10 images via `POST /api/v1/posts`;
   - **When** published;
   - **Then** all 3 posts share `thread_root_post_id` with ordered `thread_position` (`1, 2, 3`), `#hashtags` are indexed, `@mentions` emit notifications via Outbox, and media containers render with `0px` corner radius.
   - **Verification Layer**: Integration, Web E2E, Mobile Device QA.
2. **AC-POST-02 (Idempotent Likes, Bookmarks, 2-Level Replies & Reposts)**:
   - **Given** User A likes, bookmarks, comments (2-level nested), and quote-reposts a public post;
   - **When** duplicate like requests arrive or the original author deletes or switches the post to `private`;
   - **Then** duplicate likes never inflate `likes_count`, and deleted/private original posts render a safe unavailable placeholder inside quote-reposts (`F05`).
   - **Verification Layer**: Integration, Web E2E.

### 2.6 `STRY` — 24-Hour Stories (`STRY-01`–`STRY-02`)
1. **AC-STRY-01 (24h Expiry & Author-Only Viewer List)**:
   - **Given** User A publishes a story at `T0` and User B views it at `T0 + 2h`;
   - **When** User A and User C call `GET /api/v1/stories/:id/views`, and later clock reaches `T0 + 24h + 1s`;
   - **Then** User A sees User B in the viewer list, User C receives `403 Forbidden`, and after 24 hours the story is immediately excluded from `GET /api/v1/stories` and cleaned up by the `worker` expiry job.
   - **Verification Layer**: Integration, Mobile Device QA.

### 2.7 `REEL` — Reels & Active Watch Timer (`REEL-01`–`REEL-02`)
1. **AC-REEL-01 (Active Foreground Playback Timer & Interstitial Trigger)**:
   - **Given** a Free user without an Ad-Free Reels pass watches Reels (`M02`);
   - **When** the user watches actively for 100s, switches to Chat for 60s (or backgrounds the app), returns, and watches another 110s;
   - **Then** elapsed active watch time pauses at 100s during background/tab-switch, resumes to 210s on return, displays the preloaded AdMob Interstitial cleanly at the next swipe boundary with Reel audio muted, and resets the timer to `0s` on close.
   - **Verification Layer**: Mobile Device QA (`ADM-17`–`ADM-24`).

### 2.8 `VID` — Long Video Library, HLS & Watch History (`VID-01`–`VID-02`)
1. **AC-VID-01 (Async FFmpeg HLS Transcoding & Watch History Upsert)**:
   - **Given** a user uploads a long video via `POST /api/v1/media/presign` and `POST /api/v1/media/complete`;
   - **When** `media-worker` completes FFmpeg transcoding (360p/480p/720p/1080p HLS + poster) and the viewer watches to `04:15`;
   - **Then** the video transitions `processing → ready` before entering feeds, `PUT /api/v1/videos/:id/watch-progress` upserts `last_position_seconds = 255`, and "Clear Watch History" removes entries on `V05`.
   - **Verification Layer**: Integration (`SEC-STOR-03`), Web E2E, Mobile Device QA.

### 2.9 `CHAN` — Normal-Profile Channels (`CHAN-01`)
1. **AC-CHAN-01 (Normal User Ownership Without Creator Tier)**:
   - **Given** any standard `USER` creates a channel via `POST /api/v1/channels`;
   - **When** another user views `V03` Channel Page and taps Subscribe;
   - **Then** channel ownership links directly to `users.id`, subscriber counts increment atomically, playlists display cleanly, and zero creator monetization/tip/payout UI appears.
   - **Verification Layer**: Integration, Web E2E, Mobile Device QA.

### 2.10 `MSG` — 1:1 Real-Time Messaging & Messaging Lock (`MSG-01`–`MSG-08`)
1. **AC-MSG-01 (1:1 Isolation & `clientMessageId` Idempotency)**:
   - **Given** User A and User B open a 1:1 thread (`C02`);
   - **When** User A's client retries sending a message twice with identical `clientMessageId`, or User C attempts to join room or read `GET /api/v1/conversations/:id/messages`;
   - **Then** PostgreSQL stores exactly 1 message row (`unique(conversation_id, sender_id, client_message_id)`), Socket.IO delivers real-time typing and `sent/delivered/read` states, User C gets `403`, and zero group-chat or A/V call endpoints exist.
   - **Verification Layer**: Integration (`SEC-IDOR-01`), Concurrency, Web E2E, Mobile Device QA.
2. **AC-MSG-02 (Messaging Lock Enforcement)**:
   - **Given** User B sets `messaging_lock_mode = 'locked'` (or `'followers_only'` when User B does not follow User A);
   - **When** User A attempts to initiate a message via REST `POST /conversations/:id/messages` or Socket.IO `message:send`;
   - **Then** both REST and Socket.IO reject initiation (`403 MESSAGING_LOCKED`), and on mobile a locally locked thread requires Biometric/PIN unlock (`C04` / `SYS02`).
   - **Verification Layer**: Integration, Web E2E, Mobile Device QA.

### 2.11 `COMM` — Communities & Moderation (`COMM-01`–`COMM-02`)
1. **AC-COMM-01 (Public/Private Join & Community RBAC)**:
   - **Given** Community `G1` is `private` with `OWNER` A, `MODERATOR` B, and `MEMBER` C;
   - **When** User D requests to join, Member C attempts to ban User D, and Moderator B approves User D and pins a post;
   - **Then** User D enters `pending` until approved, Member C receives `403 Forbidden`, and Moderator B's actions succeed and scope strictly to `G1` (`SEC-IDOR-03`).
   - **Verification Layer**: Integration, Web E2E, Mobile Device QA.

### 2.12 `LMS` — Learning Management System (`LMS-01`–`LMS-03`)
1. **AC-LMS-01 (Enrollment, Lesson Progress & Achievement Unlock)**:
   - **Given** an enrolled user completes 4 of 5 published lessons in Course `L1`;
   - **When** the user completes the 5th lesson via `POST /api/v1/courses/:id/lessons/:lessonId/complete` (and retries once);
   - **Then** course completion reaches `100%`, exactly 1 Achievement Badge unlocks idempotently (`L04`), non-enrolled users cannot access restricted lesson assets (`403`), and no live-streaming or proctored exam flows exist.
   - **Verification Layer**: Integration (`SEC-IDOR-05`), Web E2E, Mobile Device QA.

### 2.13 `EVT` — Events & Atomic Capacity (`EVT-01`–`EVT-03`)
1. **AC-EVT-01 (Zero Overbooking Under Concurrency)**:
   - **Given** an event has `capacity = 10` and `registered_count = 5` (5 seats remaining);
   - **When** 50 users simultaneously invoke `POST /api/v1/events/:id/register`;
   - **Then** `SELECT ... FOR UPDATE` serializes seat allocation so **exactly 5** requests return `201 Created` with unique ticket codes, **45** return `409 CAPACITY_FULL`, and `registered_count` equals `10` (never `> 10`).
   - **Verification Layer**: Concurrency (`CON-01`), Web E2E, Mobile Device QA.

### 2.14 `PZL` — Puzzles, Tasks & Quiz Challenges — Section 14A (`PZL-01`–`PZL-03`)
1. **AC-PZL-01 (Server-Side Grading, Anti-Cheat & Non-Cash Rewards)**:
   - **Given** a timed Quiz Challenge is fetched via `GET /api/v1/challenges/:id`;
   - **When** the client inspects the JSON payload, submits answers after expiry, or fires 10 concurrent `POST /api/v1/challenges/:id/submit` requests;
   - **Then** the question DTO never exposes `correct_answer_hash`/answer keys, expired timers reject (`400`), exactly 1 submission records (`unique(user_id, challenge_id)`), non-cash XP/streak/badges update the Weekly/All-Time leaderboard, and zero cash/withdrawal credit occurs.
   - **Verification Layer**: Unit, Integration, Concurrency (`CON-02`), Web E2E, Mobile Device QA.

### 2.15 `I18N` — Multi-Language UI (`I18N-01`)
1. **AC-I18N-01 (EN/HI/NE Instant Switch & Devanagari Rendering)**:
   - **Given** a user selects `English (en)`, `हिन्दी (hi)`, or `नेपाली (ne)` in `E01` or `P06`/Web header;
   - **When** UI screens render across Light and Dark themes;
   - **Then** all static labels, navigation items, error messages, and system notifications switch immediately and render with `Noto Sans Devanagari` without clipping, while user-authored UGC posts/comments remain untranslated in their original language.
   - **Verification Layer**: Web E2E (Playwright snapshots), Mobile Device QA.

### 2.16 `AI` — Dalle Text-Only AI Assistant (`AI-01`–`AI-03`)
1. **AC-AI-01 (Text-Only Conversation, Quota Enforcement & Exclusions)**:
   - **Given** a Free user has a daily cap (default `15` prompts) and a Premium user has `150` prompts;
   - **When** the Free user sends prompt #16, asks "generate an image of Pokhara", or experiences an upstream LLM timeout;
   - **Then** prompt #16 returns `429 AI_QUOTA_EXCEEDED` with upgrade CTA (`SUB01`), image/voice requests return a polite text-only capability notice, and LLM timeouts degrade gracefully without crashing the thread.
   - **Verification Layer**: Unit, Integration, Web E2E (`W02`), Mobile Device QA (`AI01`).

### 2.17 `PAY` — India (`INR`) & Nepal (`NPR`) Payment Gateways (`PAY-01`–`PAY-02`)
1. **AC-PAY-01 (Server-Authoritative Pricing & Currency Isolation)**:
   - **Given** a checkout order is initiated via `POST /api/v1/payments/orders` with tampered `{ amount: 1, currency: "NPR" }` for an INR plan;
   - **When** the backend resolves the authoritative `subscription_plans` or `custom_ad_invoices` record;
   - **Then** client-supplied amounts are ignored/rejected, INR orders route solely to Razorpay/Cashfree (`region_ledger = 'IN'`), NPR orders route solely to eSewa/Khalti (`region_ledger = 'NP'`), and Admin ledgers never mix INR and NPR sums.
   - **Verification Layer**: Unit, Integration (`SEC-PAY-01`, `SEC-PAY-05`).
2. **AC-PAY-02 (Signature & S2S Verification + Webhook Idempotency)**:
   - **Given** Razorpay/Cashfree delivers an HMAC webhook or eSewa/Khalti returns a callback, and duplicate webhook/verify calls arrive concurrently;
   - **When** `PaymentsModule` validates constant-time HMAC (India) or executes S2S status lookup (Nepal);
   - **Then** forged signatures/fake callbacks return `401/403` with zero ledger writes, and valid concurrent settlements post **exactly 1** `currency_ledgers` entry.
   - **Verification Layer**: Integration (`SEC-PAY-02`, `SEC-PAY-03`), Concurrency (`SEC-PAY-04`, `CON-03`).

### 2.18 `SUB` — Consumer Subscriptions & Mobile IAP (`SUB-01`–`SUB-03`)
1. **AC-SUB-01 (Cross-Platform Unified Entitlement & Store Sync)**:
   - **Given** a user purchases Premium Monthly via Android Google Play Billing (`expo-iap`), iOS StoreKit 2, or Web INR/NPR checkout;
   - **When** `POST /api/v1/subscriptions/iap/verify` (or Play RTDN / Apple ASSN v2 webhook) verifies the purchase;
   - **Then** `subscription_entitlements` activates `isPremium = true` for that `user_id` across Android, iOS, and Customer Web simultaneously (suppressing all AdMob ads and raising Dalle AI quota), rejects duplicate token reuse across different users (`409`), and revokes entitlement immediately on verified refund webhooks.
   - **Verification Layer**: Integration (`SEC-PAY-06`, `SEC-PAY-07`), Concurrency (`CON-06`), Mobile Device QA.

### 2.19 `CAD` — Custom Advertising & Advertiser Dashboard (`CAD-01`–`CAD-03`)
1. **AC-CAD-01 (Manual Lifecycle, Targeting & Tenant Isolation)**:
   - **Given** Advertiser A creates a campaign on `ADV03` with Location (`NP` / `IN`) and Category targeting and submits it;
   - **When** the campaign is in `PENDING_REVIEW`, when Advertiser B tries to fetch/edit it, and after Super Admin approves & settles the invoice;
   - **Then** Advertiser B receives `403/404` (`SEC-IDOR-02`), unapproved/paused campaigns never return from `GET /api/v1/ads/custom/serve`, approved campaigns serve only matching geo/category feeds (with deduplicated impression/click counters), and zero RTB/auto-budget/cron-auction controls exist.
   - **Verification Layer**: Integration, Concurrency (`CON-05`), Web E2E (`ADV01`).

### 2.20 `ADM` — Google AdMob, UMP/ATT & Rewarded SSV (`ADM-01`–`ADM-07`)
1. **AC-ADM-01 (UMP/ATT Consent & Non-Personalized Fallback)**:
   - **Given** an Android/iOS build launches under simulated EEA or iOS `15.1+`;
   - **When** UMP consent loads (followed by iOS ATT prompt) and the user chooses "Do Not Consent" or denies ATT;
   - **Then** AdMob requests strictly non-personalized ads (`npa=1`) without crashing, `app-ads.txt` returns `200`, and privacy settings allow consent updates (`AF04`).
   - **Verification Layer**: Mobile Device QA (`ADM-01`–`ADM-08`, `SEC-MOB-02`).
2. **AC-ADM-02 (Rewarded Ad-Free Reels SSV ECDSA P-256 & Anti-Replay)**:
   - **Given** a user completes `N` rewarded videos (e.g., `2 ads → 10 min`, `3 ads → 20 min`, `5 ads → 30 min`) with `custom_data` identifying `userId`, `tierId`, and `sessionId`;
   - **When** Google invokes `GET /api/v1/admob/ssv/callback` (and an attacker replays the same `transaction_id` 20 times or alters 1 character before `&signature=`);
   - **Then** the backend verifies the ECDSA P-256 SHA-256 signature against Google's `verifier-keys.json` over the exact raw query string, rejects tampered signatures (`403`), records `transaction_id` once (`CON-04`), activates `ad_free_until`, suppresses Reels Interstitials on `AF03` until expiry, and restores ~210s Interstitials upon expiry.
   - **Verification Layer**: Unit (`SEC-SSV-01`–`03`), Concurrency (`SEC-SSV-04`, `CON-04`), Mobile Device QA (`ADM-30`–`ADM-38`).
3. **AC-ADM-03 (Super Admin Dynamic AdMob Config & Reporting API)**:
   - **Given** Super Admin updates `reels_interstitial_seconds` (`210 → 180`) or disables Native Feed Ads in `ADM02` and triggers Reporting API sync;
   - **When** mobile clients call `GET /api/v1/ads/config` and Admin opens `ADM02`;
   - **Then** mobile enforces the new config immediately without an app rebuild, and `admob_reporting_snapshots` renders daily Android/iOS impressions, clicks, eCPM, and estimated revenue.
   - **Verification Layer**: Integration, Web E2E, Mobile Device QA (`ADM-39`–`ADM-40`).

### 2.21 `MOD` — Super Admin Operations, Moderation & Audit (`MOD-01`–`MOD-08`)
1. **AC-MOD-01 (Immutable Audit Logs, Moderation SLA & BullMQ DLQ Replay)**:
   - **Given** a `MODERATOR`, `AD_OPS_ADMIN`, `FINANCE_ADMIN`, or `SUPER_ADMIN` performs an enforcement action (suspend user, remove reported content, approve custom ad, update AdMob config, issue refund, or replay a BullMQ DLQ job) in `ADM01`–`ADM08`;
   - **When** the action commits;
   - **Then** an append-only row is written inside `admin_audit_logs` (capturing `actor_id`, `role`, `ip`, `entity_id`, `reason`, `before_json`, `after_json`), RBAC prevents unauthorized role cross-over (`MODERATOR` cannot access `FINANCE_ADMIN` refunds), and `SUPPORT` cannot mutate records.
   - **Verification Layer**: Integration (`ROLE_AND_PERMISSION_MATRIX.md`), Web E2E (`super-admin` Light + Dark).
