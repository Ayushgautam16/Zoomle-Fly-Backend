# Zoomle Fly — Included Features (Governing Scope)

> **Authority**: Revised Quotation (`Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf`, 10 Dec 2026 — ₹3,80,000, ~187 requirement points). Every feature listed below is **strictly in scope** for v1 delivery.

---

## 1. Platform Surfaces
1. **Android Mobile App** (`Zoomle-Fly-Mobile`, Expo SDK 58 Custom Dev Build, Play Billing v9.1+, AdMob, FCM).
2. **iOS Mobile App** (`Zoomle-Fly-Mobile`, Expo SDK 58 Custom Dev Build, StoreKit 2, AdMob + ATT, APNs).
3. **Customer Web App** (`Zoomle-Fly-Web/apps/customer-web`, Next.js v16 App Router, responsive Light + Dark UI).
4. **Super Admin Panel** (`Zoomle-Fly-Web/apps/super-admin`, isolated deployment & auth boundary).
5. **Advertiser Dashboard** (`Zoomle-Fly-Web/apps/advertiser-dashboard`, isolated deployment & auth boundary).
6. **Central Backend & Workers** (`Zoomle-Fly-Backend`: NestJS API, BullMQ Worker, FFmpeg Media Worker, PostgreSQL, Redis, Socket.IO).

---

## 2. Core Social, Content & Video Ecosystem
- **Authentication & Security**: Email/password, Phone OTP, Google Sign-In, Apple Sign-In (iOS mandatory), JWT + rotating refresh tokens, password reset, multi-device session management, self-service account deactivation/deletion.
- **User Profiles & Privacy**: Normal user profiles (`@handle`, bio, avatar, banner), public/private account toggle, follow requests, block & unblock (bidirectional isolation), mute, user/content reporting, online presence toggle, notification preferences.
- **Global Search**: Unified cursor-paginated search across users, posts, reels, long videos, channels, communities, courses, events, and challenges.
- **Feed & Discovery**: Personalized Home Feed, Explore/Trending Feed, category filtering, deterministic cursor pagination, and injected Native AdMob + Custom Ads.
- **Posts & Engagement**: Text, single/multi-image, and video posts; hashtags & mentions; likes; bookmarks; nested comments & comment likes; reposts & quote-reposts; multi-part Threads; shareable deep links.
- **24-Hour Stories**: Ephemeral image/short-video stories expiring automatically after 24 hours, author-only viewer list, and DM story replies.
- **Reels & Short Videos**: Full-screen vertical player, swipe feed, engagement controls, active-watch timer (~210s) for AdMob Interstitials, and Ad-Free Reels pass suppression.
- **Long Video Library & Watch History**: Multi-bitrate HLS streaming (`media-worker` FFmpeg pipeline), thumbnails, video metadata, and per-user Watch History (`continue watching` + clear history).
- **Normal-Profile Channels**: Channels owned by standard user accounts (`channels`, `channel_subscriptions`, playlists/uploads) — without separate creator account tiers or creator monetization.
- **Real-Time Notifications**: In-app notification center + FCM/APNs push notifications + Socket.IO live badges.

---

## 3. One-to-One Messaging & Messaging Lock
- **Real-Time 1:1 Chat**: Socket.IO + PostgreSQL persistence, typing indicators, delivery/read receipts (`sent`, `delivered`, `read`), emoji reactions, idempotent `clientMessageId` delivery.
- **Rich Attachments**: Images, short videos, documents, and in-app shared posts/reels/courses/events.
- **Message Search & Management**: Search within/across conversations, unsend/delete-for-me, clear thread.
- **Messaging Lock**: User-configurable privacy lock (`everyone`, `followers_only`, `locked`) enforced at REST & Socket.IO boundaries, plus optional client-side lock protection.

---

## 4. Digital Ecosystem Modules
- **Communities**: Public and private communities, join requests/invites, community feed, role-based moderation (`owner`, `admin`, `moderator`, `member`), post approval/pinning/removal, member ban.
- **Learning Management System (LMS)**: Courses, Sections, Lessons (video/reading/downloadable resources), enrollment, per-lesson progress tracking, and completion Achievements/badges.
- **Events**: Event creation, discovery, online/venue details, **atomic capacity reservation (`SELECT FOR UPDATE`)**, registration tickets/codes, attendee management, and cancellation.
- **Puzzles, Tasks & Quiz Challenges (Section 14A — Retained at ₹0 Extra)**:
  - Interactive Puzzles (word/logic/pattern), Daily/Milestone Tasks, and Timed/Scored Quizzes.
  - Server-side answer validation, streaks, leaderboards, XP/points, and non-cash badges/rewards.
- **Multi-Language UI Localization**: Full static UI & system message localization in **English (`en`)**, **Hindi (`hi`)**, and **Nepali (`ne`)** using `Inter` + `Noto Sans Devanagari`.
- **Dalle Text AI Assistant**: Multi-turn conversational text assistant with per-tier daily quotas, safety filtering, and persisted conversation history.

---

## 5. Monetization, Payments & Advertising
- **India Payment Gateway (INR)**: Razorpay / Cashfree integration with server-side order creation and HMAC-verified webhooks.
- **Nepal Payment Gateway (NPR)**: eSewa / Khalti integration with server-to-server transaction verification and strict **INR vs. NPR accounting ledger separation**.
- **Subscriptions & Cross-Platform Entitlements**:
  - Plans: **Free**, **Premium Monthly**, **Premium Yearly**.
  - Web Checkout (INR/NPR) + Android (**Google Play Billing v9.1+ & RTDN**) + iOS (**StoreKit 2 & App Store Server Notifications v2**).
  - Unified entitlements unlocking ad-free browsing and elevated Dalle AI quotas across all devices.
- **Custom Advertising & Advertiser Dashboard (Manual Lifecycle)**:
  - Advertiser onboarding, campaign creation, creative upload, Location & Category targeting, manual Super Admin review/approval, manual pause/resume/complete, manual billing/invoicing, and impression/click reporting.
- **Google AdMob Suite (+31 Requirements)**:
  - **Native Feed Ads** at feed positions **5** and **10**.
  - **Reels Interstitial Ads** triggered at ~210s active watch time.
  - **Adaptive Top Banners** on eligible mobile screens.
  - **Rewarded Ad-Free Reels** (proposed 2/3/5 rewarded views → 10/20/30 minutes Ad-Free Reels) with mandatory **Google AdMob SSV (ECDSA P-256 SHA-256)** verification.
  - **Google UMP & iOS ATT** consent flows.
  - **Super Admin AdMob Controls & Reporting API** sync (`admob_config`, `admob_reporting_snapshots`).

---

## 6. Design System, Testing, Security & Store Publishing
- **Dual-Theme UI (Light + Dark)**: Every Web and Mobile screen built from Stitch design tokens (`Zoomle Fly Social App`), supporting instant light/dark switching.
- **Security & DevSecOps**: Helmet, CORS isolation, rate limiting, Argon2id, `expo-secure-store`, `HttpOnly` admin/advertiser cookies, Gitleaks CI scanning, OpenTelemetry + Pino logs.
- **Testing & Publishing**: Unit, integration, E2E/Playwright/Detox-or-Maestro smoke suites, Android Play Store & iOS App Store submission on client-owned accounts (`$25` Play + `$99` Yr-1 Apple paid by Developer), plus **90 days free bug-related support**.
