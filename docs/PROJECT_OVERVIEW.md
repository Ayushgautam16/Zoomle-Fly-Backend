# Zoomle Fly — Project Overview

## 1. Executive Summary

**Zoomle Fly** is a cross-platform Social Media, Digital Ecosystem, and Advertisement Monetization platform built for **Mr. Lokesh Rawal (Client, Nepal)** by **Patkar Infotech (Developer)**. The platform unifies short-form and long-form social media, real-time one-to-one messaging, community spaces, structured learning management (LMS), event management, gamified puzzles/tasks/quiz challenges, an integrated text AI assistant (**Dalle**), dual-region payment processing (India INR and Nepal NPR), subscription monetization, self-serve custom advertising, and Google AdMob monetization across mobile, web, and administrative surfaces.

This engineering suite is governed strictly by the **Revised Quotation (`Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf`, dated 10 December 2026)** valued at **₹3,80,000** covering **~187 requirement points**, an **80–110 day** estimated delivery schedule, and **90 days of free bug-related technical support** post-launch.

---

## 2. Stakeholders & Governance

| Role | Entity | Responsibilities |
| :--- | :--- | :--- |
| **Client / Product Owner** | Mr. Lokesh Rawal (Nepal) | Scope sign-off, client-owned Google Play Console & Apple Developer account ownership, payment merchant KYC (India & Nepal), AdMob account ownership, UAT approvals, confirmation of open parameters (`PENDING_CLIENT_CONFIRMATIONS.md`). |
| **Engineering Partner** | Patkar Infotech | Full-stack architecture, UI/UX implementation (Light + Dark dual theme), Backend (`NestJS`), Web (`Next.js`), Mobile (`Expo RN`), QA/Testing, store submission & publishing (`$25` Play Console fee & `$99` Year-1 Apple Developer fee borne by Developer), 90-day post-launch bug support. |
| **End Users** | General Public (India, Nepal, Global) | Consuming & creating posts/stories/reels/videos, 1:1 messaging, joining communities, enrolling in courses, registering for events, solving challenges/quizzes, chatting with Dalle AI, purchasing Premium subscriptions, watching rewarded AdMob ads for Ad-Free Reels. |
| **Advertisers** | Businesses & Campaign Owners | Submitting custom ad campaigns, targeting by location/category, monitoring impressions, clicks, and billing via the dedicated Advertiser Dashboard. |
| **Platform Operators** | Super Admins & Moderators | User/content moderation, report resolution, challenge/LMS/event curation, custom ad manual approval lifecycle, subscription & payment reconciliation, AdMob SSV/Reporting oversight, audit log review. |

---

## 3. Platform Surfaces (5 Client Applications across 3 Repositories)

Zoomle Fly is structured across three independent Git repositories under `/Users/ayush/Documents/Zoomlefly`:

1. **`Zoomle-Fly-Mobile`** (Single Expo React Native codebase, Custom Dev Builds via `expo-dev-client` / EAS — **not** Expo Go):
   - **Android App** (`com.zoomlefly.app` proposed, pending approval) — Play Billing v9.1+, Google AdMob (`react-native-google-mobile-ads` + Google UMP), FCM push notifications.
   - **iOS App** (`com.zoomlefly.app` proposed, pending approval) — StoreKit 2, Google AdMob + App Tracking Transparency (ATT) + UMP, APNs push notifications.
2. **`Zoomle-Fly-Web`** (Turborepo monorepo with strict deployment, origin, cookie, and auth isolation across all 3 Next.js v16 apps):
   - **Customer Web App (`apps/customer-web`)** — Responsive consumer web experience for feeds, videos, channels, communities, LMS, events, challenges, Dalle AI, 1:1 chat, and web subscriptions (Razorpay/Cashfree INR & eSewa/Khalti NPR).
   - **Super Admin Panel (`apps/super-admin`)** — Isolated internal operations console for platform moderation, catalog administration, ad approvals, payment/ledger oversight, AdMob configuration, and immutable audit trails.
   - **Advertiser Dashboard (`apps/advertiser-dashboard`)** — Isolated portal for advertisers to create/manage custom ad campaigns, upload creatives, configure manual targeting (location/category), and monitor performance metrics.
3. **`Zoomle-Fly-Backend`** (Central Modular Monolith & Worker Plane):
   - **`apps/api`** — NestJS v12 REST API (`/api/v1/*`) + Socket.IO realtime gateway.
   - **`apps/worker`** — BullMQ background worker for notifications, outbox dispatch, AdMob Reporting API sync, subscription expiry, challenge scoring, and reconciliation.
   - **`apps/media-worker`** — Isolated FFmpeg video transcoding, HLS/MP4 packaging, thumbnail extraction, and media metadata verification worker.

---

## 4. Core Product Pillars

| Pillar | Description |
| :--- | :--- |
| **Social & Video Ecosystem** | Profiles, follow/unfollow graph, home feed, text/image/video posts, likes, comments, reposts, threads, 24-hour expiring stories, vertical Reels, long-form video library with watch history, and normal-profile Channels. |
| **Real-Time 1:1 Communication** | Authenticated Socket.IO 1:1 messaging with media attachments, message search, read receipts/delivery acknowledgements, and **Messaging Lock** (user-controlled privacy lock gating incoming message requests). |
| **Community, Learning & Events** | Public/private Communities with role-based moderation; LMS with Courses, Sections, Lessons, progress tracking, and completion achievements; Events with atomic seat capacity enforcement and attendee lists. |
| **Puzzles, Tasks & Quiz Challenges (Section 14A)** | Retained at no extra cost in the Revised Quotation: daily/featured puzzles, structured tasks, timed/scored quizzes, streak & leaderboard tracking, and non-cash points/badge rewards. |
| **Dalle Text AI Assistant** | Integrated conversational text AI assistant (`AI01`) with prompt rate limiting, daily/monthly tier quotas (Free vs. Premium), safety filtering, and conversation history. |
| **Dual-Region Payments & Subscriptions** | Clean architectural separation between **India (INR)** via Razorpay/Cashfree and **Nepal (NPR)** via eSewa/Khalti, alongside native **Google Play Billing** and **Apple StoreKit 2** for Free and Premium (Monthly/Yearly) plans. |
| **Hybrid Ad Monetization (Custom Ads + Google AdMob)** | Manual-lifecycle Custom Ads managed in the Advertiser Dashboard and approved by Super Admin, paired with Google AdMob: Native Feed ads (slots 5 & 10), Reels Interstitials (~210s active watch timer), Adaptive Top Banners, and **Rewarded Ad-Free Reels** (proposed 2/3/5 ads → 10/20/30 min) verified strictly server-side via Google AdMob SSV (ECDSA P-256 SHA-256). |
| **Localization & Dual Theme** | Full UI localization in **English (`en`)**, **Hindi (`hi`)**, and **Nepali (`ne`)** (using `Inter` + `Noto Sans Devanagari`) without automatic UGC translation. Every Web and Mobile screen supports both **Light** and **Dark** themes derived from Stitch project `7090709111570468803`. |

---

## 5. Commercial & Delivery Boundaries

- **Contractual Value**: ₹3,80,000 (Revised Quotation dated 10 Dec 2026), representing a ₹1,20,000 (24%) reduction from the ₹5,00,000 original Package 6 proposal.
- **Estimated Delivery Window**: 80–110 calendar days across gated phases (Phase 0 Audit → Phase 1 Documentation → Phase 2 Foundation & DB → Phase 3 Core Social & Messaging → Phase 4 Ecosystem, AI & Challenges → Phase 5 Payments, Ads & AdMob → Phase 6 Admin/Advertiser Portals & Localization → Phase 7 QA, Security Hardening & Store Publishing).
- **Post-Launch Support**: 90 days of free bug-related technical support (new features, scope additions, or excluded modules require separate Change Requests).
- **Strict Exclusions**: No group messaging, audio/video calling, dedicated creator profiles/analytics, local business directory/discovery, creator/business subscriptions, programmatic/RTB/auto-bidding ad tech, additional external ad networks, Google AdSense, AI image/voice generation, live classes, advanced exams, automatic UGC translation, or transferable cash wallets/withdrawals.
