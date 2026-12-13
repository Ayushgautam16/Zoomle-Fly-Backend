# Zoomle Fly — Phase-Wise Execution Plan (Phases 0–24)

**Document Status**: Phase 1 Engineering Specification  
**Target Timeline**: 80–110 Days (Revised ₹3,80,000 Scope)  
**Mandatory Directives**:
1. **Strict Phase Gates**: Never skip a phase or cross a gate without passing all Exit Criteria and obtaining required approvals.
2. **Dual Light + Dark Stitch Parity**: Every UI phase MUST implement both Light (`#F6F8FB`/`#FFFFFF`/`#1756D1`) and Dark (`#0F1419`/`#161D26`/`#3B82F6`) semantic tokens from Stitch project `7090709111570468803`.
3. **Web + Admin First Parity**: Backend endpoints are wired and verified in `Zoomle-Fly-Web` (`customer-web`, `super-admin`, `advertiser-dashboard`) before/alongside `Zoomle-Fly-Mobile` integration.

---

## Summary Matrix

| Phase | Name | Duration | Focus |
| :--- | :--- | :--- | :--- |
| **0** | Workspace Audit & Scope Lock | Complete | Local Mac audit, repo verification, ₹3.80L scope baseline |
| **1** | Master Engineering Documentation | Complete (Review) | 80+ docs in `Zoomle-Fly-Backend/docs/` covering all specs |
| **2** | Monorepo & Infrastructure Bootstrap | Days 8–12 | Docker, Postgres, Redis, R2/S3, CI/CD, Gitleaks, Shared Contracts & UI Tokens |
| **3** | Identity, Auth, Profiles & Localization | Days 13–18 | Auth, OTP, JWT/Sessions, Profiles, Block/Report, `en`/`hi`/`ne` i18n |
| **4** | Social Graph, Feed & Text/Image Posts | Days 19–25 | Follow graph, Home Feed, Posts, Likes, Comments, Reposts, Threads, Search |
| **5** | Media Pipeline & 24h Stories | Days 26–31 | Presigned R2 uploads, FFmpeg `media-worker`, 24h Stories + viewer tracking |
| **6** | Reels, Long Video & Channels | Days 32–38 | HLS playback, Reels feed, Long Videos, Watch History, Normal-profile Channels |
| **7** | Notifications & Outbox Event Bus | Days 39–42 | In-app notifications, Push (FCM/APNs), BullMQ Outbox reliability |
| **8** | 1-to-1 Messaging & Messaging Lock | Days 43–48 | Socket.IO + Redis adapter, 1-to-1 chat, media sharing, search, chat lock |
| **9** | Communities & Moderation | Days 49–53 | Public/Private communities, roles, posts, member moderation |
| **10** | LMS (Courses, Lessons & Achievements) | Days 54–58 | Courses, Sections, Lessons, progress tracking, completion badges |
| **11** | Events & Atomic Capacity Engine | Days 59–61 | Event creation, atomic registration, capacity enforcement, attendee list |
| **12** | Puzzles, Tasks, Quizzes (14A) & Dalle AI | Days 62–66 | Section 14A challenges/leaderboards/anti-cheat + Dalle Text AI assistant |
| **13** | India & Nepal Payment Gateways | Days 67–71 | Razorpay/Cashfree (INR) + eSewa/Khalti (NPR), separated ledgers & webhooks |
| **14** | Subscriptions & Mobile IAP | Days 72–76 | Free/Premium Monthly/Yearly, Play Billing v9.1+, StoreKit 2, entitlements |
| **15** | Custom Ads & Advertiser Dashboard | Days 77–81 | `advertiser-dashboard` manual lifecycle, targeting, impression/click tracking |
| **16** | Google AdMob & Rewarded SSV Engine | Days 82–86 | Native (5/10), Reels Interstitial (~210s), Banners, Rewarded SSV + Ad-Free Reels |
| **17** | Super Admin Panel Completion | Days 87–91 | `super-admin` full moderation, AdMob controls, Reporting API, INR/NPR finance |
| **18** | Mobile Core & Social Parity (Android/iOS) | Days 92–96 | Expo SDK 58 custom dev builds, Dual-theme UI, Feed/Reels/Chat/Ecosystem parity |
| **19** | Mobile Monetization & Native Modules | Days 97–100 | `react-native-google-mobile-ads` (UMP/ATT), `expo-iap`, deep links, push |
| **20** | Security Audit, Concurrency & Load Testing | Days 101–103 | OWASP audit, race-condition tests, k6 load tests, Gitleaks/SAST pass |
| **21** | End-to-End QA & 40-Item AdMob Matrix | Days 104–106 | Web E2E (Playwright), Mobile E2E, full 40-item AdMob & IAP verification |
| **22** | Production Deployment & Observability | Day 107 | Production DB/Redis/API/Web deploy, OpenTelemetry, alerts, backups |
| **23** | Android & iOS Store Builds & Submission | Days 108–109 | Signed AAB + IPA via EAS/Xcode, Play Store & App Store review submission |
| **24** | Launch Verification & 90-Day Support Handover | Day 110 | Smoke tests in prod, Runbook/Admin training, 90-day bug-fix support start |

---

## Detailed Phase Gates (Entry & Exit Criteria)

### Phase 0 — Workspace Audit & Scope Lock *(Completed)*
- **Entry**: Quotation PDFs and workspace path available.
- **Exit**: `PHASE_0_AUDIT.md` produced; excluded vs. included modules documented; local Mac tooling gaps recorded.

### Phase 1 — Master Engineering Documentation *(Current — Awaiting Approval)*
- **Entry**: Phase 0 approved.
- **Work**: Author complete architecture, schema, OpenAPI, security, Stitch UI/UX, and delivery docs inside `Zoomle-Fly-Backend/docs/`.
- **Exit**: All Phase 1 documents verified non-empty; client & developer approve scope, package IDs, and infrastructure choices.

### Phase 2 — Monorepo & Infrastructure Bootstrap
- **Entry**: Phase 1 approved; missing local tools (`JDK 17`, `Xcode`, `CocoaPods`, `Watchman`, `FFmpeg`, `Gitleaks`) installed per `ENVIRONMENT_SETUP.md`.
- **Work**: Scaffold `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`; Docker Compose (Postgres 16, Redis 7, MinIO/R2 dev); Prisma baseline; shared Stitch Light + Dark token package (`packages/ui` & `src/config/theme.ts`); GitHub Actions + Gitleaks.
- **Exit**: `docker compose up` healthy; CI green on all 3 repos; Light & Dark theme preview page renders identically to Stitch tokens.

### Phase 3 — Identity, Auth, Profiles & Localization
- **Entry**: Phase 2 exit gate passed.
- **Work**: Register/Login/OTP, JWT access + refresh rotation, device sessions, Profiles, Block/Mute/Report, EN/HI/NE localization (`packages/localization` & `src/localization`) with `Noto Sans Devanagari`.
- **Exit**: Auth, Profile, Settings, and Language Switcher live on `customer-web` & `super-admin` in both Light and Dark themes; integration tests pass.

### Phase 4 — Social Graph, Feed & Text/Image Posts
- **Entry**: Phase 3 passed.
- **Work**: Follow/Unfollow, cursor-paginated Home Feed, Posts (text/multi-image), Likes, Comments, Reposts, Threads, User/Post Search.
- **Exit**: All social CRUD + feed ranking verified in `customer-web` (Light/Dark) and moderated in `super-admin`.

### Phase 5 — Media Pipeline & 24h Stories
- **Entry**: Phase 4 passed.
- **Work**: Presigned R2/S3 uploads, FFmpeg `media-worker` image optimization/thumbnails, 24h Stories creation, expiry cleanup job, viewer lists.
- **Exit**: Media uploads survive retries without orphaned objects; Stories expire automatically at 24h; Web Story viewer passes Light/Dark QA.

### Phase 6 — Reels, Long Video & Channels
- **Entry**: Phase 5 passed.
- **Work**: FFmpeg HLS transcoding (360p/720p/1080p) or Cloudflare Stream integration, Reels vertical feed, Long Video library, Watch History, Normal-profile Channels (explicitly no creator-only profiles).
- **Exit**: Adaptive HLS playback verified on Web; watch history persists accurately; Channels link cleanly to standard user profiles.

### Phase 7 — Notifications & Outbox Event Bus
- **Entry**: Phase 6 passed.
- **Work**: Transactional Outbox pattern in Postgres, BullMQ workers, in-app notification center, FCM/APNs push adapter readiness.
- **Exit**: Zero dropped notifications under worker restart simulation; notification preferences respected.

### Phase 8 — 1-to-1 Messaging & Messaging Lock
- **Entry**: Phase 7 passed.
- **Work**: Socket.IO gateway with `@socket.io/redis-adapter`, 1-to-1 conversations, media attachments, message search, Messaging Lock (PIN/biometric lock state). **Excluded**: group chat, audio/video calling.
- **Exit**: Two-browser real-time messaging passes latency/reconnect tests; Messaging Lock blocks unauthorized reads; Light/Dark chat UI complete.

### Phase 9 — Communities & Moderation
- **Entry**: Phase 8 passed.
- **Work**: Public/Private communities, membership requests, roles (Admin/Mod/Member), community feed, moderation queue.
- **Exit**: Community RBAC enforced server-side; Super Admin can suspend/audit communities.

### Phase 10 — LMS (Courses, Sections, Lessons & Achievements)
- **Entry**: Phase 9 passed.
- **Work**: Courses, Sections, Video/Text Lessons, enrollment, completion progress %, achievement badges. **Excluded**: live classes, advanced exam engines.
- **Exit**: Course creation in Admin/Web, learner progress persistence, and achievement unlocking verified.

### Phase 11 — Events & Atomic Capacity Engine
- **Entry**: Phase 10 passed.
- **Work**: Event creation, listing, atomic registration with `SELECT FOR UPDATE` / conditional seat decrement, attendee list.
- **Exit**: Concurrent registration load test (50 parallel requests for 5 seats) allows exactly 5 registrations with 0 overbooking.

### Phase 12 — Puzzles, Tasks, Quizzes (Section 14A) & Dalle AI
- **Entry**: Phase 11 passed.
- **Work**: Section 14A Puzzles, Daily/Milestone Tasks, Timed Quizzes, server-authoritative scoring & anti-cheat (`PZ01`), plus **Dalle** Text AI assistant (`AI01`) with quota/rate limits and `Idempotency-Key`. **Excluded**: AI image/voice/training.
- **Exit**: Quiz submissions reject tampered timers/duplicate submits; Dalle responses stream/return cleanly in `en`/`hi`/`ne` contexts; Light/Dark `PZ01`/`AI01` parity verified.

### Phase 13 — India & Nepal Payment Gateways
- **Entry**: Phase 12 passed.
- **Work**: Razorpay/Cashfree (INR) and eSewa/Khalti (NPR) adapters, HMAC/signature webhook verification, idempotent order states, strictly isolated INR & NPR financial tables.
- **Exit**: Sandbox payments, refunds, failed webhooks, and duplicate webhook replays pass with zero ledger drift; Admin displays separated INR/NPR totals.

### Phase 14 — Subscriptions & Mobile IAP
- **Entry**: Phase 13 passed.
- **Work**: Free, Premium Monthly, Premium Yearly (`SUB01`), Web checkout via INR/NPR gateways, backend receipt verification endpoints for Google Play Billing v9.1+ (RTDN) and Apple StoreKit 2 (App Store Server Notifications v2).
- **Exit**: Entitlement syncs across Web/Android/iOS; expired/cancelled grace states downgrade accurately.

### Phase 15 — Custom Ads & Advertiser Dashboard
- **Entry**: Phase 14 passed.
- **Work**: `apps/advertiser-dashboard` (separate deployment/auth), manual campaign creation/pause/resume, location & category targeting, impression/click deduplication, invoice payment via India/Nepal gateways. **Excluded**: RTB, programmatic, auto-bidding/budgeting/scheduling.
- **Exit**: Approved custom ads render in `customer-web` feed/banners; impressions/clicks increment idempotently; unapproved/paused ads never serve.

### Phase 16 — Google AdMob & Rewarded SSV Engine
- **Entry**: Phase 15 passed.
- **Work**: Backend AdMob configuration API, Google SSV verifier (`https://www.gstatic.com/admob/reward/verifier-keys.json` ECDSA P-256 SHA-256), single-use `transaction_id`, Ad-Free Reels window engine (2/3/5 ads → 10/20/30 min configurable via Admin), AdMob Reporting API sync.
- **Exit**: Valid SSV callbacks grant exact ad-free minutes; forged/replayed/expired SSV requests return `400/409`; Reporting API populates Admin dashboard.

### Phase 17 — Super Admin Panel Completion
- **Entry**: Phase 16 passed.
- **Work**: Complete `apps/super-admin` across all modules: user/content/community moderation, AdMob frequency & reward tier controls, Custom Ad approval queue, separated INR/NPR revenue dashboards, Dalle quota controls, audit logs.
- **Exit**: Every admin action writes an immutable `audit_logs` record; zero cross-app session bleed with `customer-web`.

### Phase 18 — Mobile Core & Social Parity (Android & iOS)
- **Entry**: Phase 17 passed (Web + Admin parity complete).
- **Work**: `Zoomle-Fly-Mobile` screens across Auth, Feed, Stories, Reels, Long Video, Channels, 1-to-1 Chat + Biometric Lock, Communities, LMS, Events, Challenges (14A), Dalle AI, i18n, Light + Dark Stitch parity.
- **Exit**: EAS Development Build runs cleanly on Android Emulator/Device and iOS Simulator/Device; visual QA confirms Light/Dark Stitch alignment.

### Phase 19 — Mobile Monetization & Native Modules
- **Entry**: Phase 18 passed.
- **Work**: Integrate `react-native-google-mobile-ads` (Native Feed 5 & 10, Reels Interstitial ~210s active foreground timer, Adaptive Top Banners, Rewarded Ad-Free Reels), Google UMP consent, iOS `ATT` prompt, `expo-iap` (Play Billing v9.1+ & StoreKit 2), FCM/APNs push.
- **Exit**: All ad placements and IAP flows execute on real/sandbox devices using Google Test Ad Unit IDs and sandbox store accounts.

### Phase 20 — Security Audit, Concurrency & Load Testing
- **Entry**: Phase 19 passed.
- **Work**: Execute Security/Concurrency test matrix (`TESTING_STRATEGY.md`), k6 load tests (`LOAD_TEST_SCENARIOS.md`), performance profiling (`PERFORMANCE_TESTING_PLAN.md`), Gitleaks & dependency vulnerability scan.
- **Exit**: Zero P0/P1 security findings; p95 API latency < 250ms under target concurrency; zero double-spend/overbook failures.

### Phase 21 — End-to-End QA & 40-Item AdMob Test Matrix
- **Entry**: Phase 20 passed.
- **Work**: Full regression across Web (Playwright), Android, and iOS; execute all **40 items** in the AdMob Test Matrix (`TESTING_STRATEGY.md`).
- **Exit**: 100% of 40 AdMob checks pass; zero critical/high defects open.

### Phase 22 — Production Deployment & Observability
- **Entry**: Phase 21 passed.
- **Work**: Provision production Postgres, Redis, R2/Stream, NestJS API/Workers, 3 Vercel/Docker Web apps; configure DNS, TLS, WAF, backups, OpenTelemetry, Sentry/logging alerts.
- **Exit**: Production health checks green; synthetic smoke tests pass; DB backup/restore dry-run verified.

### Phase 23 — Android & iOS Store Builds & Submission
- **Entry**: Phase 22 passed.
- **Work**: Build signed release `.aab` (Play Store) and `.ipa` (App Store) under client-owned Play Console ($25) and Apple Developer ($99 yr-1) accounts; complete Data Safety, Privacy Nutrition Labels, `app-ads.txt`, and store listings.
- **Exit**: Both builds uploaded and submitted for store review with zero policy blockers.

### Phase 24 — Launch Verification & 90-Day Support Handover
- **Entry**: Store approvals received & production traffic enabled.
- **Work**: Verify live production AdMob serving (non-test IDs), live INR/NPR payments, live IAP receipts; deliver `ADMIN_USER_GUIDE.md` walkthrough and credential handover; commence **90-day free bug-related technical support** window.
- **Exit**: Client sign-off on production launch & handover complete.
