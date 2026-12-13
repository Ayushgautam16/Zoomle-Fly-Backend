# Zoomle Fly — Master Implementation Plan

**Document Status**: Phase 1 Engineering Specification (Pending Client & Developer Approval)  
**Project**: Zoomle Fly — Social Media, Digital Ecosystem & Advertisement Monetization Platform  
**Client**: Mr. Lokesh Rawal (Nepal) | **Developer**: Patkar Infotech  
**Governing Scope**: Revised ₹3,80,000 Quotation (`Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf`, 10 Dec 2026 — ~187 requirement points, 80–110 day target schedule, 90 days post-launch bug-fix support)

---

## 1. Executive Summary & Architectural Strategy

Zoomle Fly is a multi-platform digital ecosystem serving **Customer Web**, **Super Admin Panel**, **Advertiser Dashboard**, **Android**, and **iOS** from a single **NestJS v12 Modular Monolith** backed by **PostgreSQL 16+**, **Redis 7+**, **BullMQ**, **Socket.IO**, and **S3-compatible Object Storage / Video CDN**.

### Core Engineering Principles
1. **Contract-First & Schema-First**: All API endpoints under `/api/v1/*` are defined in OpenAPI 3.1 (`OPENAPI_SPEC.yaml`) and Prisma schema (`packages/database`) before implementation. Shared TypeScript contracts live in `packages/contracts`.
2. **Modular Monolith with Clean Boundaries**: Each business domain (Identity, Social, Stories, Video/Channels, Messaging, Communities, LMS, Events, Challenges, AI, Payments, Subscriptions, Custom Ads, AdMob/Rewards, Admin) lives in an isolated NestJS module communicating via typed service interfaces and an Outbox event bus.
3. **Web + Admin First Parity**: Core APIs, Customer Web (`apps/customer-web`), Super Admin (`apps/super-admin`), and Advertiser Dashboard (`apps/advertiser-dashboard`) are built alongside backend modules so every feature has immediate end-to-end verification before mobile feature integration.
4. **Dual-Theme Stitch Parity from Day 1**: Every Web and Mobile screen implements both **Light** (`assets/7e0951fb5e4b4fa39e75e25e09220523`) and **Dark** (`assets/40e1a9d8dd704512ad43eb1cfca99903`) semantic design tokens derived from Stitch project `7090709111570468803` (`Zoomle Fly Social App`), with `Inter` + `Noto Sans Devanagari` typography (`en`, `hi`, `ne`), 4px spacing grid, 48px minimum touch targets, and 0px media radius.
5. **Security & Financial Integrity by Default**: Separate deployment origins and cookie scopes across the three web apps; `HttpOnly` / `SameSite=Lax` / `Secure` tokens for Web and `expo-secure-store` for Mobile; `Idempotency-Key` enforcement on payments, rewards, chat, and registrations; server-authoritative pricing; and strict INR vs. NPR currency ledger isolation.

---

## 2. Multi-Repository Structure

Workspace root: `/Users/ayush/Documents/Zoomlefly` (no `.git` in parent directory; three independent Git repositories).

| Repository | Purpose | Top-Level Layout |
| :--- | :--- | :--- |
| **`Zoomle-Fly-Backend`** | API, async workers, media transcoding, DB, contracts, infra, master docs | `apps/{api,worker,media-worker}`, `packages/{database,contracts,security,config,logger,providers}`, `infrastructure/{docker,deployment,monitoring}`, `tests/`, `docs/` |
| **`Zoomle-Fly-Web`** | Customer Web, Super Admin Panel, Advertiser Dashboard | `apps/{customer-web,super-admin,advertiser-dashboard}`, `packages/{ui,api-client,config,localization,types}`, `tests/`, `docs/` |
| **`Zoomle-Fly-Mobile`** | Single Expo React Native codebase for Android & iOS (`com.zoomlefly.app` pending approval) | `app/`, `src/{features,components,services,hooks,store,localization,security,config,types}`, `assets/`, `modules/`, `tests/`, `docs/`, `app.config.ts`, `eas.json` |

---

## 3. Target Technology Stack (Verified 2026)

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Runtime & Language** | Node.js 26 LTS (`v26.10.0` Active LTS), TypeScript (strict) | Unified across backend, web, and mobile tooling |
| **Backend Core** | NestJS v12, Prisma ORM + native SQL, PostgreSQL 16+ | ~80 logical tables; native SQL for transactional locks & ledger constraints |
| **Async & Realtime** | Redis 7+, BullMQ, Socket.IO (`@socket.io/redis-adapter`) | Horizontal WebSocket scaling, push fan-out, media transcoding queues |
| **Web Frontend** | Next.js v16 (App Router), React 19, Tailwind CSS, shadcn/ui, Lucide | TanStack Query, React Hook Form + Zod; 3 isolated deployments |
| **Mobile App** | Expo SDK 58 (RN 0.88.x, React 19.3.0, New Architecture) | Expo Router, Custom Dev Builds (`expo-dev-client` / EAS — **not** Expo Go), NativeWind, Reanimated |
| **Mobile Monetization** | `react-native-google-mobile-ads` (UMP + iOS ATT), `expo-iap` | Play Billing v9.1+ (Android) & StoreKit 2 (iOS); SSV via Google ECDSA P-256 keys |
| **Media & Storage** | Cloudflare R2 (or AWS S3) + isolated FFmpeg `media-worker` / Cloudflare Stream | HLS adaptive streaming, thumbnails, presigned uploads |
| **CI/CD & Security** | GitHub Actions, Gitleaks, Docker multi-stage, OpenTelemetry, Pino | Automated lint, typecheck, unit/integration/E2E gates, SBOM/secret scanning |

---

## 4. Scope Boundaries (Included vs. Excluded)

### Included (~187 Requirement Points)
- **Identity & Social**: Auth (Email/Phone OTP, JWT + refresh rotation), Profiles, Follow/Unfollow, Block/Mute/Report, Search.
- **Content**: Home Feed, Text/Image/Video Posts, Likes, Comments, Reposts, Threads, 24h Stories, Reels & Short Videos, Long Video Library, Watch History, Channels (normal user profiles only), Notifications.
- **1-to-1 Messaging**: Real-time Socket.IO chat, media attachments, message search, Messaging Lock (PIN/biometric gate).
- **Ecosystem**: Communities (public/private, roles, moderation), LMS (Courses, Sections, Lessons, Progress, Achievements), Events (atomic capacity registration), **Puzzles, Tasks & Quiz Challenges (Section 14A)**, Multi-Language UI (`en`, `hi`, `ne` — no auto-UGC translation), **Dalle** Text AI Assistant.
- **Monetization**: India Gateway (Razorpay/Cashfree — INR), Nepal Gateway (eSewa/Khalti — NPR, strictly separated ledgers), Subscriptions (Free / Premium Monthly / Yearly + Play Billing + StoreKit 2), Custom Advertising + Advertiser Dashboard (manual lifecycle, location/category targeting, impressions/clicks/revenue), **Google AdMob** (Native Feed 5 & 10, Reels Interstitial ~210s active timer, Adaptive Top Banners, Rewarded Ad-Free Reels proposed 2/3/5 ads → 10/20/30 min with Google SSV + Reporting API), Super Admin Panel.

### Explicitly Excluded (Must Not Be Built)
Group messaging, audio/video calling, group conferencing, dedicated creator profiles or separate creator analytics, local business directory/service marketplace/local discovery, creator/business subscriptions, advanced ad budgeting/scheduling/bidding/RTB/programmatic, additional external ad networks, Google AdSense, AI image generation, voice AI, custom AI training, live classes/streaming, advanced exams, automatic UGC translation, internal transferable cash wallet or cash withdrawals.

> **Stitch Remapping Rule**: Stitch design frames `CR01–CR04` (Creator Monetization/Payouts) are out of scope and MUST NOT be implemented. They are replaced in implementation by `SUB01` (Subscriptions), `AI01` (Dalle AI), `PZ01` (Puzzles/Tasks/Quizzes), `ADM*` (Super Admin), and `ADV*` (Advertiser Dashboard).

---

## 5. High-Level Delivery Tracks & Schedule (80–110 Days)

| Track | Phases | Target Window | Key Milestone |
| :--- | :--- | :--- | :--- |
| **Track 0: Governance & Spec** | Phases 0–1 | Days 1–7 | Phase 0 Audit + 80+ Phase 1 docs signed off |
| **Track 1: Foundation & Infra** | Phases 2–3 | Days 8–18 | Repos bootstrapped, Docker/Postgres/Redis running, Auth + Design Tokens live |
| **Track 2: Social & Media Core** | Phases 4–7 | Days 19–42 | Profiles, Feed, Stories, Reels, Long Video, Channels, FFmpeg/R2 pipeline, Search |
| **Track 3: Realtime & Ecosystem** | Phases 8–12 | Days 43–64 | 1-to-1 Chat + Lock, Communities, LMS, Events, Puzzles/Quizzes (14A), Dalle AI, i18n |
| **Track 4: Monetization & Admin** | Phases 13–17 | Days 65–82 | India/Nepal Payments, Subscriptions + IAP, Custom Ads + Advertiser Portal, AdMob + SSV, Super Admin |
| **Track 5: Mobile Parity & Hardening** | Phases 18–21 | Days 83–98 | Full Android/iOS parity, 40-item AdMob matrix, Security/Load/Perf tests |
| **Track 6: Builds & Store Launch** | Phases 22–24 | Days 99–110 | Prod deploy, Signed AAB/IPA, Play Store & App Store submission + 90-day support handover |

---

## 6. Critical Technical Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| **AdMob SSV Bypass / Replay** | Free ad-free reels abuse | Verify ECDSA P-256 SHA-256 signature against Google `verifier-keys.json` (cached by `key_id`), enforce single-use `transaction_id` in Redis + Postgres unique constraint, rate-limit reward grants |
| **INR / NPR Currency Mixing** | Accounting & tax compliance errors | Separate ledger tables/enums (`INR` vs `NPR`), distinct gateway webhooks, separated Admin financial totals with zero automatic FX conversion |
| **Video Transcoding Bottlenecks** | API latency / OOM crashes | Isolate FFmpeg inside dedicated `apps/media-worker` container with concurrency caps, signed direct-to-R2 uploads, and optional Cloudflare Stream fallback |
| **Expo Go Native Module Incompatibility** | AdMob & IAP fail in Expo Go | Mandate `expo-dev-client` + EAS Development Builds from Phase 2; forbid Expo Go testing for monetization modules |
| **Cross-App Cookie / Session Bleed** | Admin session hijack via Customer Web | Separate domains/subdomains (`zoomlefly.com`, `admin.zoomlefly.com`, `ads.zoomlefly.com`), distinct cookie names, and server-side role/audience verification |
| **Race Conditions (Events / Quizzes / IAP)** | Overbooking or double reward grant | PostgreSQL `SELECT ... FOR UPDATE` / atomic conditional `UPDATE`, unique constraints on `(user_id, challenge_id)` and `(platform, transaction_id)`, `Idempotency-Key` middleware |

---

## 7. Governance & Gate Rule

No phase beyond Phase 1 may begin until **both** the client (Mr. Lokesh Rawal) and lead developer sign off on the Phase 1 documentation suite (`Zoomle-Fly-Backend/docs/`), open architectural decisions (e.g., package ID `com.zoomlefly.app`, R2 vs. S3, FFmpeg worker vs. Cloudflare Stream, Ad-Free Reels tier ratios), and external account readiness.
