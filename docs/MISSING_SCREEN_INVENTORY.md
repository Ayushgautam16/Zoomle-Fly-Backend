# Zoomle Fly — Missing Screen & Design Gap Inventory

> **IMPORTANT GOVERNANCE NOTICE**: Every screen, dark-theme variant, responsive layout, and interactive state listed in this document is **NOT finalized and MUST NOT be frozen for production UI implementation** until explicit developer & client approval is granted at the Phase 1 gate (and corresponding screen design sign-off).

**Document Status**: Phase 1 Design Gap Specification  
**Stitch Reference Baseline**: Project `Zoomle Fly Social App` (`projects/7090709111570468803`)  
**Design Tokens**: Light (`assets/7e0951fb5e4b4fa39e75e25e09220523`) · Dark (`assets/40e1a9d8dd704512ad43eb1cfca99903`)  
**Scope Authority**: Revised ₹3,80,000 Quotation (`Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf`, 10 Dec 2026)

---

## 1. Purpose & Exclusion Clarification

Out of **88 Stitch items** mapped in `DESIGN_TRACEABILITY_MATRIX.md`, **80 items are in-scope** and **8 items (`CR01–CR04` Light & Dark) are permanently excluded**. This inventory catalogs every remaining in-scope screen, dark-mode counterpart, desktop layout, portal view, and sub-state that has **not yet been generated in Stitch** and must be finalized (via Stitch generation or approved semantic-token derivation) prior to UI freeze in their respective implementation phases.

> **Note on `CR01–CR04`**: Creator Monetization (`CR01`), Tips & Supporter Checkout (`CR02`), Payout & Withdrawal (`CR03`), and Monetization Eligibility (`CR04`) are **NOT missing** — they are intentionally excluded from v1 scope.

---

## 2. Category A — Missing Dark Theme Variants for Light-Only Mobile Screens (43 Screens)

All 43 mobile screens below currently exist in Stitch in **Light theme only** (`39` original flow screens + `4` newly generated Phase 1 screens: `E02`, `P03`, `L03`, `ST01`). Because dual-theme parity (Light + Dark) is mandatory from Day 1, each requires an approved Dark theme implementation derived strictly from `Zoomle Fly Dark` (`#0F1419` canvas, `#161D26` surface, `#1E2733` elevated sheet, `#3B82F6` primary, `#F7F9FC` / `#94A3B8` text, `#273244` hairline dividers, `0px` media corner radius):

| Group | Screen IDs Missing Dark Variant | Count | Target Implementation Phase | Approval Status |
|---|---|---:|---|---|
| **Onboarding & Auth** | `E01-D` Splash & Language, `E02-D` Verification & Profile Setup, `E03-D` Registration & Ad Consent, `E04-D` Secure Login, `E05-D` Recovery & Reset, `E06-D` Signed-in Welcome | 6 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **Profiles, Search & Settings** | `P01-D` Edit Profile, `P02-D` Other Member & States, `P03-D` Followers/Following/Requests, `P04-D` Search & Explore, `P05-D` Notifications & Prefs, `P06-D` All Tools & Settings, `ST01-D` Legal, Privacy & Account Deletion | 7 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **Posts & Moderation** | `F01-D` Post Composer, `F02-D` Upload Progress/Failure, `F03-D` Post Detail & Replies, `F04-D` Repost & Share Sheet, `F05-D` Report Flow & Removal | 5 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **Stories & Reels** | `S01-D` Story Creation, `S02-D` Story Viewer, `S03-D` Short-Video Picker, `S04-D` Reel Upload/Retry, `S05-D` Reels Comment Drawer | 5 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **Long Video & Channels** | `V01-D` Videos Hub, `V02-D` Video Player & Up Next, `V03-D` Channel Page, `V04-D` Video Upload & Metadata | 4 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **1:1 Messaging & Lock** | `C01-D` Inbox & Requests, `C02-D` Chat Thread & Media, `C03-D` Request & Safety Controls, `C04-D` Chat Settings & Messaging Lock | 4 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **Communities** | `G01-D` Community Detail & Feed, `G02-D` Create Community, `G03-D` Members & Moderation, `G04-D` Settings & Leave | 4 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **Events & Challenges** | `EV01-D` Events & Challenges Hub, `EV02-D` Event Detail & RSVP, `EV03-D` Challenge Detail & Entries, `EV04-D` Create Event | 4 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **LMS (Courses)** | `L01-D` Learn & Courses Hub, `L02-D` Course Detail & Syllabus, `L03-D` Lesson Player & Progress, `L04-D` Quiz & Certificate | 4 | Phase 18 (Mobile Core Parity) | **NOT FINALIZED — Pending Developer Approval** |
| **Total Mobile Dark Variants** | — | **43** | — | **Requires Sign-Off Before Phase 18 UI Freeze** |

---

## 3. Category B — Missing Mobile Functional Screens & Active/Sub-Flow States (14 Screens × Light/Dark)

These in-scope functional screens and interactive sub-states are required by `REQUIREMENTS_SPECIFICATION.md` and `TESTING_STRATEGY.md` but do not yet have dedicated Stitch frames:

| Missing ID | Screen / State Name | Module | Dual Theme Needed | Key Functionality & States Required | Target Phase | Approval Status |
|---|---|---|---|---|---|---|
| `V05` | **Watch History Management** | `VID` | Light + Dark | Resume playback list (`last_position_seconds`), remove single item, "Clear All Watch History" confirmation dialog, empty state | Phase 6 / Phase 18 | **NOT FINALIZED** |
| `V06` | **Channel Create / Edit & Playlists** | `CHAN` | Light + Dark | Create channel on normal user profile, edit name/handle/banner/avatar, organize video playlists (strictly zero creator monetization tabs) | Phase 6 / Phase 18 | **NOT FINALIZED** |
| `PZ02` | **Active Puzzle / Timed Quiz Play State** | `PZL` | Light + Dark | Interactive puzzle board (word/logic/pattern) & timed quiz question stepper, countdown bar, anti-cheat lock warning on app switch, submit guard | Phase 12 / Phase 18 | **NOT FINALIZED** |
| `PZ03` | **Quiz / Challenge Result & Leaderboard Detail** | `PZL` | Light + Dark | Server-graded score breakdown, earned non-cash XP/streak/badges, Weekly vs All-Time leaderboard filter, explicit non-monetary disclaimer | Phase 12 / Phase 18 | **NOT FINALIZED** |
| `SUB02` | **Billing History, Receipts & Manage Subscription** | `SUB`, `PAY` | Light + Dark | Cross-platform entitlement source (`Google Play`, `Apple Store`, `Razorpay`, `eSewa/Khalti`), renewal/grace countdown, payment history, manage/cancel redirect | Phase 14 / Phase 19 | **NOT FINALIZED** |
| `AI02` | **Dalle AI Conversation History & Quota Prompt** | `AI` | Light + Dark | Past AI threads drawer, rename/delete thread, `429` daily quota reached modal with Premium upgrade CTA (`SUB01`) | Phase 12 / Phase 18 | **NOT FINALIZED** |
| `E07` | **OAuth Account Linking / Active Sessions Manager** | `AUTH` | Light + Dark | Device session list (`GET /auth/sessions`), "Log out all other devices", OAuth-to-existing-email conflict resolution prompt | Phase 3 / Phase 18 | **NOT FINALIZED** |
| `P07` | **Blocked & Muted Users Management** | `PROF` | Light + Dark | Separate tabs for Blocked Users and Muted Users with one-tap Unblock / Unmute and confirmation | Phase 3 / Phase 18 | **NOT FINALIZED** |
| `F06` | **Saved Bookmarks & Drafts View** | `POST` | Light + Dark | Grid/feed of user's saved bookmarks + local unsent post drafts | Phase 4 / Phase 18 | **NOT FINALIZED** |
| `S06` | **Story Viewer List (Author-Only) & Reply Sheet** | `STRY` | Light + Dark | Viewer count & reader list visible strictly to story author (`GET /stories/:id/views`), plus DM quick-reply composer | Phase 5 / Phase 18 | **NOT FINALIZED** |
| `EV05` | **Event Registration Ticket & Organizer Check-In** | `EVT` | Light + Dark | Attendee unique ticket/QR code confirmation view + Organizer attendee list search & check-in toggle | Phase 11 / Phase 18 | **NOT FINALIZED** |
| `AF05` | **AdMob UMP Consent, iOS ATT Pre-Prompt & Rewarded Loading/Failure** | `ADM` | Light + Dark | Soft pre-prompt before iOS ATT, Rewarded Video loading spinner, ad-unavailable/no-fill modal, SSV verification pending/retry state | Phase 19 | **NOT FINALIZED** |
| `SYS01` | **Global Offline, Maintenance & Force-Update Gates** | `MOD`, `AUTH` | Light + Dark | Offline connectivity banner, scheduled maintenance screen, force-upgrade prompt when API version requires app update | Phase 18 | **NOT FINALIZED** |
| `SYS02` | **Messaging Lock Biometric / PIN Unlock Overlay** | `MSG` | Light + Dark | OS Biometric / 6-digit PIN gate on `locked` 1:1 threads (`C02`) with brute-force cooldown | Phase 8 / Phase 18 | **NOT FINALIZED** |

---

## 4. Category C — Missing Customer Web Inner Screens (`Zoomle-Fly-Web/apps/customer-web` Beyond `W01` & `W02`)

Only `W01` (Desktop Home, L/D) and `W02` (Desktop Dalle AI & Challenges, L/D) exist in Stitch. All remaining inner web routes MUST follow the Stitch desktop architecture (`max-width: 640px` centered column or split-pane inbox over `#F6F8FB` Light / `#0F1419` Dark canvas):

| Missing ID | Web Route(s) | Screen Name | Dual Theme Needed | Key Desktop Layout & Behavior | Target Phase | Approval Status |
|---|---|---|---|---|---|---|
| `W_AUTH` | `/login`, `/register`, `/verify`, `/reset-password` | **Customer Web Authentication & Language Gate** | Light + Dark | Centered auth card, Google/Apple Sign-In, OTP flow, `en`/`hi`/`ne` selector, terms/privacy links | Phase 3 | **NOT FINALIZED** |
| `W_POST` | `/p/[id]`, `/explore`, `/search` | **Desktop Post Detail, Explore & Global Search** | Light + Dark | `640px` column thread view, nested comments, deep-link preview card, unified search tabs | Phase 4 | **NOT FINALIZED** |
| `W_REELS` | `/reels` | **Desktop Reels Vertical Split Player** | Light + Dark | Centered 9:16 vertical video stage (`0px` radius) + side comment/info drawer (NO mobile AdMob; displays active Ad-Free/Premium state & approved Custom Ads) | Phase 6 | **NOT FINALIZED** |
| `W_VIDEO` | `/videos`, `/videos/[id]`, `/channels/[handle]`, `/history` | **Desktop Long Video, HLS Player, Channels & Watch History** | Light + Dark | Responsive 16:9 HLS player (`0px` radius), Up Next sidebar, normal-profile Channel page, Watch History manager | Phase 6 | **NOT FINALIZED** |
| `W_CHAT` | `/messages`, `/messages/[id]` | **Desktop Split-Pane 1:1 Inbox & Chat Lock** | Light + Dark | Left `340px` conversation list + Requests tab; right active 1:1 thread with media attachments, message search, Messaging Lock privacy mode | Phase 8 | **NOT FINALIZED** |
| `W_COMMUNITIES` | `/communities`, `/communities/[slug]`, `/communities/new` | **Desktop Communities Directory, Detail & Moderation** | Light + Dark | Grid/list directory, `640px` community feed, pinned rules sidebar, member moderation table (`Owner`/`Admin`/`Mod`) | Phase 9 | **NOT FINALIZED** |
| `W_LMS` | `/learn`, `/learn/[courseSlug]`, `/learn/[courseSlug]/lessons/[id]` | **Desktop LMS Hub, Syllabus & Lesson Player** | Light + Dark | Course cards, expandable section syllabus, split video/markdown lesson workspace, downloadable resources, Achievement Badge modal | Phase 10 | **NOT FINALIZED** |
| `W_EVENTS` | `/events`, `/events/[id]`, `/events/new` | **Desktop Events Hub, Atomic RSVP & Attendee Management** | Light + Dark | Event discovery, live seat counter, atomic Register button, ticket confirmation, Organizer attendee export/check-in | Phase 11 | **NOT FINALIZED** |
| `W_PZL_PLAY` | `/challenges/[id]`, `/challenges/leaderboard` | **Desktop Active Puzzle / Quiz Runner & Leaderboard** | Light + Dark | Full-width focused puzzle/quiz play view (`PZ02` web equivalent), server-checked submission result, Weekly/All-Time leaderboard | Phase 12 | **NOT FINALIZED** |
| `W_PROFILE` | `/u/[handle]`, `/settings/*`, `/notifications`, `/legal/*` | **Desktop Profile, Followers, Notifications, Settings & Legal** | Light + Dark | Profile header (`0px` cover), Followers/Following/Blocked modals, Push/Privacy/Theme/Language settings, Account Deletion & Legal pages | Phase 3 / Phase 4 | **NOT FINALIZED** |
| `W_SUB` | `/plans`, `/checkout/callback`, `/billing` | **Desktop Subscriptions & INR/NPR Gateway Checkout** | Light + Dark | `SUB01` desktop responsive view + Razorpay/Cashfree (`INR`) modal & eSewa/Khalti (`NPR`) redirect/callback status pages + Billing History | Phase 13 / Phase 14 | **NOT FINALIZED** |

---

## 5. Category D — Missing Super Admin Panel Views (`Zoomle-Fly-Web/apps/super-admin` Beyond `ADM01` & `ADM02` Light)

Currently Stitch contains `ADM01` (Overview & Moderation — Light + Dark) and `ADM02` (AdMob, Rewards & Payments — Light only). All views below are required for full Phase 17 Super Admin parity:

| Missing ID | Admin Route(s) | View Name | Dual Theme Needed | Role Access (`ROLE_AND_PERMISSION_MATRIX.md`) | Key Tables, Forms & Actions Required | Target Phase | Approval Status |
|---|---|---|---|---|---|---|---|
| `ADM02-D` | `/admob`, `/payments` | **AdMob, Rewards & Payments (Dark)** | Dark | `SUPER_ADMIN`, `AD_OPS_ADMIN`, `FINANCE_ADMIN` | Exact Dark token parity (`#0F1419` / `#161D26`) for `ADM02` | Phase 16 / Phase 17 | **NOT FINALIZED** |
| `ADM_LOGIN_MFA` | `/login`, `/mfa-setup`, `/mfa-verify` | **Super Admin Isolated Login & Mandatory TOTP MFA** | Light + Dark | Public → Admin Realm (`zoomlefly-admin`) | Email/password login, QR code TOTP enrollment, 6-digit MFA verification, brute-force lockout notice | Phase 3 / Phase 17 | **NOT FINALIZED** |
| `ADM03` | `/users`, `/users/[id]` | **Users, Profiles & Enforcement Drawer** | Light + Dark | `SUPER_ADMIN`, `MODERATOR`, `SUPPORT` | Search by `@handle`/email/phone, inspect subscription & report history, warn, suspend, reinstate, audit trail | Phase 17 | **NOT FINALIZED** |
| `ADM04` | `/moderation`, `/moderation/[reportId]` | **UGC Content Moderation Queue & SLA Workbench** | Light + Dark | `SUPER_ADMIN`, `MODERATOR` | Filter by Posts/Comments/Stories/Reels/Videos/Chat Flags, preview reported media (`0px`), remove/dismiss/ban with mandatory reason (`<=24h` SLA badge) | Phase 17 | **NOT FINALIZED** |
| `ADM05` | `/ecosystem/communities`, `/ecosystem/courses`, `/ecosystem/events`, `/ecosystem/challenges` | **Communities, LMS, Events & Section 14A Challenges CMS** | Light + Dark | `SUPER_ADMIN`, `MODERATOR` (read/mod) | Author/publish Courses, Sections & Lessons; create/schedule Puzzles, Tasks & Quiz question banks; review Challenge anti-cheat flags; manage Events & Communities | Phase 10–12 / Phase 17 | **NOT FINALIZED** |
| `ADM06` | `/advertising/queue`, `/advertising/campaigns/[id]` | **Custom Advertising Review & Approval Queue** | Light + Dark | `SUPER_ADMIN`, `AD_OPS_ADMIN` | Inspect Advertiser KYC, preview creative & destination URL safety check, Approve / Request Changes (`review_note`) / Reject / Force Pause (`admin_pause_lock`) | Phase 15 / Phase 17 | **NOT FINALIZED** |
| `ADM07` | `/finance/ledgers`, `/finance/subscriptions`, `/finance/invoices` | **Separated India (`INR`) & Nepal (`NPR`) Ledgers, IAP & Refunds** | Light + Dark | `SUPER_ADMIN`, `FINANCE_ADMIN` | Strictly isolated **India (`INR`)** & **Nepal (`NPR`)** ledger tabs (zero mixed sum), Play RTDN / Apple ASSN receipt logs, mark custom ad offline invoice paid, issue gateway refunds, sanitized CSV export | Phase 13–14 / Phase 17 | **NOT FINALIZED** |
| `ADM08` | `/settings`, `/settings/ai`, `/settings/i18n`, `/settings/rbac`, `/settings/audit-logs`, `/settings/dlq` | **Platform Settings, Dalle Quotas, RBAC, Audit Logs & BullMQ DLQ** | Light + Dark | `SUPER_ADMIN` (read-only audit subset for Mod/AdOps/Fin) | Configure Dalle AI daily Free/Premium quotas & blocked prompt rules, edit Terms/Privacy & `en`/`hi`/`ne` strings, assign Admin RBAC roles, search immutable `admin_audit_logs`, inspect/replay BullMQ Dead-Letter Queue jobs | Phase 17 | **NOT FINALIZED** |

---

## 6. Category E — Missing Advertiser Dashboard Views (`Zoomle-Fly-Web/apps/advertiser-dashboard` Beyond `ADV01`)

Currently Stitch contains `ADV01` (Campaigns & Analytics Overview — Light + Dark). All remaining Advertiser views below must be approved before Phase 15 UI freeze:

| Missing ID | Advertiser Route(s) | View Name | Dual Theme Needed | Key Forms, Validations & Actions Required | Target Phase | Approval Status |
|---|---|---|---|---|---|---|
| `ADV02` | `/login`, `/register`, `/settings` | **Advertiser Auth, Onboarding & Verification Banner** | Light + Dark | Isolated `zoomlefly-advertiser` auth, business profile (Company, Country `IN`/`NP`, locked Billing Currency `INR` or `NPR`, optional GSTIN/PAN), KYC status banner (`PENDING`/`VERIFIED`/`SUSPENDED`) | Phase 15 | **NOT FINALIZED** |
| `ADV03` | `/campaigns/new`, `/campaigns/[id]/edit` | **Create / Edit Manual Custom Ad Campaign** | Light + Dark | Title, Placement (`FEED_CARD`/`REELS_SPONSORED`), presigned creative upload (`<=5MB` image / `<=50MB` video), Headline/Body/CTA, `https://` URL, **Location** & **Category** targeting. *(Explicitly omits auto-budget sliders, CPC/CPM bids, and cron schedulers)* | Phase 15 | **NOT FINALIZED** |
| `ADV04` | `/campaigns/[id]` | **Campaign Detail, Admin Review Notes & Manual Pause/Archive** | Light + Dark | Status stepper (`DRAFT` → `PENDING_REVIEW` → `APPROVED`/`CHANGES_REQUESTED`/`REJECTED` → `ACTIVE`/`PAUSED`/`COMPLETED`), Admin `review_note` display, manual Pause/Archive controls | Phase 15 | **NOT FINALIZED** |
| `ADV05` | `/billing`, `/analytics` | **INR/NPR Invoice Checkout & Campaign Analytics Export** | Light + Dark | Currency-locked invoices (`INR` Razorpay/Cashfree or `NPR` eSewa/Khalti checkout), downloadable receipt summary, per-campaign/country/placement Impressions, Clicks & CTR breakdown + formula-safe CSV export | Phase 15 | **NOT FINALIZED** |

---

## 7. Governance & Sign-Off Gate

1. **No Unapproved UI Freeze**: Developers may implement backend APIs and shared design tokens (`packages/ui`, `src/theme`), but **MUST NOT** finalize or freeze any screen listed in Sections 2–6 without explicit developer (and, for key user-facing flows like `PZ02`, `PZ03`, `SUB02`, `ADV03`, client) sign-off.
2. **Dark Variant Generation Order**: Prior to Phase 15 (`ADV*`), Phase 17 (`ADM*`), and Phase 18 (`Mobile Core`), missing Stitch frames or deterministic token-mapped Storybook/Figma previews will be reviewed at each track's entry gate.
3. **Hard Restraints Applied to All Missing Screens**: Zero gradients, zero glassmorphism/backdrop blur, zero heavy shadows, `0px` corner radius on all media containers, `≥48px` touch targets, `Inter` + `Noto Sans Devanagari` font pairing.
