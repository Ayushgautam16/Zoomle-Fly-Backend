# Zoomle Fly — Platform Feature Parity Matrix

**Document Status**: Phase 1 Cross-Platform Governance Specification  
**Client Surfaces**: Android (`Zoomle-Fly-Mobile`), iOS (`Zoomle-Fly-Mobile`), Customer Web (`apps/customer-web`), Super Admin Panel (`apps/super-admin`), Advertiser Dashboard (`apps/advertiser-dashboard`)  
**Scope Authority**: Revised ₹3,80,000 Quotation (`Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf`, 10 Dec 2026 — ~187 points)

---

## 1. Purpose & Parity Architecture

Zoomle Fly serves **five distinct client surfaces** backed by one unified NestJS API (`/api/v1/*`):
1. **Android App** (`Zoomle-Fly-Mobile`, Expo SDK 58 Custom Dev Build)
2. **iOS App** (`Zoomle-Fly-Mobile`, Expo SDK 58 Custom Dev Build)
3. **Customer Web** (`Zoomle-Fly-Web/apps/customer-web`, Next.js v16 App Router)
4. **Super Admin Panel** (`Zoomle-Fly-Web/apps/super-admin`, isolated deployment & `zoomlefly-admin` realm)
5. **Advertiser Dashboard** (`Zoomle-Fly-Web/apps/advertiser-dashboard`, isolated deployment & `zoomlefly-advertiser` realm)

This document defines **exact parity expectations**, explicitly separating **Mobile-Only Native Capabilities** (Google AdMob, Google Play Billing, Apple StoreKit 2, UMP/ATT, Biometric Lock) from **Web-Only / Portal-Specific Workflows** (Advertiser Dashboard, Super Admin Panel, Web Gateway Checkouts) and **Excluded Capabilities**.

---

## 2. Mobile-Only vs. Web-Only Capability Split

| Domain | Mobile-Only (`Android` & `iOS`) | Web-Only (`Customer Web`, `Admin`, `Advertiser`) | Parity & Compliance Rule |
|---|---|---|---|
| **Google AdMob SDK** | **Native Feed Ads** (pos 5 & 10), **Reels Interstitial** (~210s active watch), **Adaptive Top Banners**, **Rewarded Ad-Free Reels** (`react-native-google-mobile-ads`) | **NOT loaded on Web** (Google AdSense is explicitly excluded; Customer Web renders **active Custom Ads** and reflects **Ad-Free / Premium** entitlement state) | Revised Quotation p.14 §29: AdMob is mobile-only; AdSense is excluded. |
| **Ad Consent & Tracking** | **Google UMP Consent SDK** (Android + iOS) + **Apple ATT Prompt** (iOS `15.1+`, strictly after UMP) | Standard privacy/cookie disclosure on Web (`ST01`/footer) | Mandatory for Play Store & App Store review approval. |
| **In-App Subscriptions (IAP)** | Android: **Google Play Billing v9.1+** (`expo-iap` + RTDN Pub/Sub). iOS: **Apple StoreKit 2** (`expo-iap` + App Store Server Notifications v2) | Customer Web: **India (`INR` Razorpay/Cashfree)** & **Nepal (`NPR` eSewa/Khalti)** direct checkout | Purchasing on **any** platform unlocks unified `subscription_entitlements` across **all** platforms. |
| **Apple Sign-In** | **Mandatory on iOS** (App Store Guideline 4.8 because Google Sign-In is offered) | Optional on Customer Web; N/A on Admin/Advertiser | Prevents App Store rejection. |
| **Messaging Lock Hardware Gate** | OS **Biometrics / Face ID / Fingerprint** (`expo-local-authentication`) + PIN fallback (`C04` / `SYS02`) | Server-enforced privacy lock (`everyone`/`followers_only`/`locked`) + Web privacy PIN/mode | Server policy enforced identically across REST & Socket.IO for all clients. |
| **Push Transport** | Native **FCM** (Android) & **APNs via FCM** (iOS) | Socket.IO live badges + in-app notification center (`P05`) | Notification preferences (`PROF-09`) shared via `users/me`. |
| **Custom Ads Lifecycle** | Renders approved `FEED_CARD` / `REELS_SPONSORED` ads + deduplicated impression/click telemetry | **Advertiser Dashboard**: full campaign creation, Location/Category targeting, invoice payment (`INR`/`NPR`), analytics. **Super Admin**: approval/rejection/pause queue | Advertisers manage campaigns on Web (`ads.zoomlefly.com`); end users view ads on Mobile & Customer Web. |
| **Platform Operations & Governance** | Consumer report submission (`F05`) & self-service account delete (`ST01`) | **Super Admin Panel**: full moderation queue, AdMob config & Reporting API, separated `INR`/`NPR` ledgers, LMS/Challenges authoring, RBAC, Audit Logs, DLQ replay | Strictly isolated origin (`admin.zoomlefly.com`) with mandatory TOTP MFA. |

---

## 3. Complete Cross-Platform Feature Parity Matrix

**Legend**: `Full` = Complete interactive parity · `View/Consume` = Consumption/read subset · `Store/Compliance` = Platform-mandated native flow · `Admin/Portal` = Dedicated management surface · `N/A` = Intentionally absent on that surface · `EXCLUDED` = Out of v1 scope everywhere.

| Feature / Requirement Area | Android (`Expo RN`) | iOS (`Expo RN`) | Customer Web (`Next.js`) | Super Admin Panel (`Next.js`) | Advertiser Dashboard (`Next.js`) | Notes & Scope Guardrails |
|---|---|---|---|---|---|---|
| **Dual Theme (Light + Dark Stitch Tokens)** | **Full** | **Full** | **Full** | **Full** | **Full** | `0px` media radius, no gradients/glassmorphism, `Inter` + `Noto Sans Devanagari` |
| **Multi-Language UI (`en`, `hi`, `ne`)** | **Full** | **Full** | **Full** | **Full** (`en` primary + i18n keys) | **Full** (`en` + `hi`/`ne` toggle) | Static UI only; zero automatic UGC translation (`I18N-01`) |
| **Auth: Email/Phone + Password + OTP** | **Full** | **Full** | **Full** | **Full** (`admin` realm + TOTP MFA) | **Full** (`advertiser` realm) | Separate JWT audiences (`zoomlefly-mobile`, `web`, `admin`, `advertiser`) |
| **Auth: Google Sign-In** | **Full** | **Full** | **Full** | N/A | Optional | — |
| **Auth: Apple Sign-In** | N/A | **Full (Mandatory)** | Optional | N/A | N/A | App Store Guideline 4.8 compliance (`AUTH-02`) |
| **Multi-Device Sessions & Account Deletion** | **Full** (`ST01`) | **Full** (`ST01`) | **Full** | Admin force-revoke / view | Own session logout | `14`-day default grace window before PII purge (`AUTH-08`) |
| **User Profiles, Public/Private, Block, Mute, Report** | **Full** | **Full** | **Full** | Moderate Reports & Suspend Users | Business Profile & KYC Status Only | Bidirectional block isolation (`BR-SOC-02`) |
| **Global Search (Users, Posts, Videos, Communities, LMS, Events, Challenges)** | **Full** | **Full** | **Full** | Admin Global Lookup | Own Campaign Search | Block-filtered & cursor-paginated (`PROF-06`) |
| **Home Feed & Explore Feed (Cursor Paginated)** | **Full** (+ AdMob Pos 5 & 10 + Custom Ads) | **Full** (+ AdMob Pos 5 & 10 + Custom Ads) | **Full** (+ Custom Ads; NO AdSense) | Moderation & Content View | Ad Creative Preview Only | `640px` centered desktop column on Customer Web (`W01`) |
| **Posts, Multi-Image, Video, Likes, Comments, Bookmarks, Reposts, Threads** | **Full** | **Full** | **Full** | View / Hide / Delete | N/A | Up to 2-level nested comments; deep-link `zoomlefly.com/p/:id` |
| **24-Hour Stories (Create, View, Replies, 24h Expiry)** | **Full** | **Full** | **Full** (View + Web Upload) | Moderate / Remove | N/A | Author-only viewer list (`STRY-01`) |
| **Reels & Short Videos (Vertical Player + Upload)** | **Full** (+ ~210s Interstitial & Rewarded Ad-Free) | **Full** (+ ~210s Interstitial & Rewarded Ad-Free) | **Full** (Responsive `W_REELS`, NO AdMob) | Moderate / Remove | N/A | FFmpeg HLS transcoding via `media-worker` |
| **Long Video Library (HLS) & Watch History** | **Full** (`V01–V05`) | **Full** (`V01–V05`) | **Full** (`W_VIDEO`) | Moderate / Remove | N/A | `PUT /videos/:id/watch-progress` + Clear History |
| **Normal-Profile Channels & Subscribe** | **Full** (`V03`) | **Full** (`V03`) | **Full** (`W_VIDEO`) | Moderate / Disable | N/A | Owned by normal `USER` profiles (no creator-only tier) |
| **Dedicated Creator Profiles / Analytics / Tipping / Payouts (`CR01–CR04`)** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | Permanently archived per Revised Quotation |
| **1:1 Real-Time Messaging + Media + Search** | **Full** (Socket.IO) | **Full** (Socket.IO) | **Full** (`W_CHAT` Split-Pane) | Abuse Report Audit Only | N/A | Idempotent `clientMessageId`; `max_participants = 2` |
| **Messaging Lock (`everyone` / `followers_only` / `locked`)** | **Full** (+ Biometric/PIN) | **Full** (+ Face ID/PIN) | **Full** (Server Policy + Web Lock) | Policy Override (Abuse) | N/A | Enforced at both REST & Socket.IO layers |
| **Group Chat, Audio Calling, Video Calling, Conferencing** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | Do not bundle WebRTC/TURN/CallKit |
| **Communities (Public/Private, Roles, Moderation)** | **Full** (`M04`, `G01–G04`) | **Full** (`M04`, `G01–G04`) | **Full** (`W_COMMUNITIES`) | Global Community Admin | N/A | Scoped `OWNER`/`ADMIN`/`MODERATOR`/`MEMBER` roles |
| **LMS (Courses, Sections, Lessons, Progress, Achievements)** | **Full** (`L01–L04`) | **Full** (`L01–L04`) | **Full** (`W_LMS`) | Author / Publish / Manage | N/A | No live streaming classes or proctored exams |
| **Events (Create, Atomic Capacity RSVP, Attendees)** | **Full** (`EV01–EV05`) | **Full** (`EV01–EV05`) | **Full** (`W_EVENTS`) | Approve / Manage / Cancel | N/A | PostgreSQL `SELECT ... FOR UPDATE` seat lock |
| **Puzzles, Tasks & Quiz Challenges (Section 14A)** | **Full** (`PZ01–PZ03`) | **Full** (`PZ01–PZ03`) | **Full** (`W02`, `W_PZL_PLAY`) | Author / Question Bank / Anti-Cheat | N/A | Non-cash XP, streaks, badges & leaderboards only |
| **Local Business Directory / Service Marketplace / Discovery** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | Out of scope per Revised Quotation |
| **Dalle Text-Only AI Assistant** | **Full** (`AI01`) | **Full** (`AI01`) | **Full** (`W02`) | Quota Config & Safety Logs | N/A | Text only (`en`/`hi`/`ne`); NO image/voice/training |
| **India Payments (`INR` — Razorpay / Cashfree)** | Web Checkout / Non-IAP Only | Policy-Compliant External Web Only | **Full** (Subscriptions & Checkout) | **INR Ledger & Refunds** | **INR Invoice Checkout** | Strictly isolated from NPR ledger (`BR-PAY-01`) |
| **Nepal Payments (`NPR` — eSewa / Khalti)** | Web Checkout / Non-IAP Only | Policy-Compliant External Web Only | **Full** (Subscriptions & Checkout) | **NPR Ledger & Refunds** | **NPR Invoice Checkout** | Server-to-server verification mandatory (`PAY-01`) |
| **Consumer Subscriptions (Free / Premium Mo & Yr)** | **Google Play Billing v9.1+** (`SUB01`) | **Apple StoreKit 2** (`SUB01`) | **Web Checkout (`INR`/`NPR`)** (`W_SUB`) | Plan Catalog, Entitlements & RTDN/ASSN Logs | N/A | Unified `subscription_entitlements` across all 3 user apps |
| **Google AdMob: Native Feed (5 & 10)** | **Full** | **Full** | N/A | Toggle & Slot Config (`ADM02`) | N/A | Suppressed for Premium subscribers |
| **Google AdMob: Reels Interstitial (~210s Active Timer)** | **Full** | **Full** | N/A | Toggle & Timer Config (`ADM02`) | N/A | Suppressed for Premium OR Active Ad-Free Pass |
| **Google AdMob: Adaptive Top Banner** | **Full** | **Full** | N/A | Toggle & Screen List (`ADM02`) | N/A | Suppressed for Premium subscribers |
| **Google AdMob: Rewarded Ad-Free Reels + SSV** | **Full** (`AF01–AF04`) | **Full** (`AF01–AF04`) | **View/Consume** (Displays Active Pass Countdown) | Tier Config & SSV Audit (`ADM02`) | N/A | ECDSA P-256 SHA-256 SSV (`2/3/5 ads → 10/20/30 min`) |
| **Google AdMob Reporting API & `app-ads.txt`** | UMP Consent + `app-ads.txt` | UMP + ATT + `app-ads.txt` | Hosts `/app-ads.txt` at root domain | **Reporting API Dashboard (`ADM02`)** | N/A | Impressions, clicks, eCPM, estimated revenue |
| **Custom Advertising (Manual Lifecycle + Location/Category)** | Render & Telemetry (`FEED_CARD`/`REELS_SPONSORED`) | Render & Telemetry | Render & Telemetry | **Approve / Reject / Pause / Invoice Paid** (`ADM06`) | **Create / Target / Pause / Report** (`ADV01–ADV05`) | No RTB, auto-bidding, auto-budgeting, or cron scheduling |
| **Google AdSense / Other Ad Networks** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | **EXCLUDED** | AdMob + Custom Ads only |
| **In-App Notifications & Push** | **Full** (FCM + In-App) | **Full** (APNs + In-App) | **Full** (Socket.IO + In-App) | System Broadcasts & Audit Alerts | Campaign Approval / Invoice Alerts | Transactional Outbox → BullMQ dispatch |
| **BullMQ DLQ Replay & Immutable Audit Logs** | N/A | N/A | N/A | **Full** (`ADM08`) | N/A | `SUPER_ADMIN` governance |
