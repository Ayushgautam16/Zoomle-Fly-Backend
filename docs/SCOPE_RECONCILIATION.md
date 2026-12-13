# Zoomle Fly — Scope Reconciliation

## 1. Purpose

This document reconciles the transition from the **Original Package 6 Agreement (₹5,00,000, 190 points)** through the **Intermediate Feature Comparison (179 points)** to the **Final Revised Quotation (₹3,80,000, ~187 points, 10 Dec 2026)**, as well as reconciling UI prototypes (Stitch) against contractual boundaries.

---

## 2. Commercial & Schedule Reconciliation

| Dimension | Original Package 6 | Intermediate Comparison | Revised Quotation (GOVERNING) | Delta / Impact |
| :--- | :--- | :--- | :--- | :--- |
| **Total Fee** | ₹5,00,000 | N/A (scope comparison) | **₹3,80,000** | **−₹1,20,000 (24% savings)** |
| **Requirement Points** | 190 | 179 | **~187** (156 retained + 31 AdMob) | Net −3 points overall; +31 AdMob added |
| **Delivery Timeline** | 90–120 days | — | **80–110 days** | −10 days schedule compression |
| **Post-Launch Support** | Standard warranty | — | **90 days free bug-related technical support** | Explicitly codified; CRs excluded |
| **Store Testing & Publishing** | ₹13,000 Play + ₹13,000 iOS extra | — | **Included in ₹3,80,000** | ₹26,000 fee waived |
| **Store Registration Fees** | Client-borne | — | **$25 Play + $99 Year-1 Apple borne by Developer** | Client owns accounts; Developer pays Year-1 fees |

---

## 3. Feature-Level Reconciliation Matrix

| Module / Capability | Package 6 | Intermediate Draft | Revised Quotation | Stitch / Spec Status | Final Engineering Decision |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Core Social (Auth, Profiles, Feed, Posts, Comments, Likes, Reposts, Threads, Stories)** | Included | Included | **Included** | Stitch Light & Dark screens | **BUILD IN FULL** |
| **Video Ecosystem (Reels, Long Videos, Watch History, Normal-Profile Channels)** | Included | Included | **Included** | Stitch Reels/Video/Channel screens | **BUILD IN FULL** (Channels tied to normal profiles only) |
| **1:1 Real-Time Messaging + Messaging Lock** | Included | Included | **Included** | Stitch Chat & Lock screens | **BUILD IN FULL** (Strictly 1:1 text/media) |
| **Group Chat, Audio Calls, Video Calls, Conferencing** | Included | Excluded | **Excluded** | Not built | **EXCLUDE** (Do not build schema/UI/WebRTC) |
| **Communities (Public/Private, Roles, Moderation)** | Included | Included | **Included** | Stitch Community screens | **BUILD IN FULL** |
| **LMS (Courses, Sections, Lessons, Progress, Achievements)** | Included | Included | **Included** | Stitch LMS screens | **BUILD IN FULL** (No live classes / advanced exams) |
| **Events (Creation, Capacity, Registration, Attendees)** | Included | Included | **Included** | Stitch Events screens | **BUILD IN FULL** (Atomic seat reservation) |
| **Puzzles, Tasks & Quiz Challenges (Section 14A)** | Included | *Omitted* | **Retained at ₹0 extra** | `PZ01` planned | **BUILD IN FULL** (Non-cash points/badges only) |
| **Multi-Language UI (`en`, `hi`, `ne`)** | Included | Included | **Included** | `Inter` + `Noto Sans Devanagari` | **BUILD IN FULL** (UI only; no auto-UGC translation) |
| **Dalle Text AI Assistant** | Included (Text) | Included | **Included** | `AI01` planned | **BUILD IN FULL** (Text only; no image/voice/training) |
| **Dedicated Creator Profiles & Creator Analytics** | Included | Excluded | **Excluded** | Stitch `CR01–CR04` present | **EXCLUDE** (`CR01–CR04` discarded; normal channels only) |
| **Local Business Directory & Service Marketplace** | Included | Excluded | **Excluded** | None | **EXCLUDE** |
| **Creator & Business Subscriptions** | Included | Excluded | **Excluded** | None | **EXCLUDE** |
| **Transferable Cash Wallet / Withdrawals** | Implicit in Creator | Excluded | **Excluded** | `CR04` Payouts discarded | **EXCLUDE** (No cash wallet, no user payouts) |
| **Payments: India (INR) & Nepal (NPR)** | Included | Included | **Included** | `SUB01` / checkout flows | **BUILD IN FULL** (Strict INR vs NPR ledger split) |
| **Consumer Subscriptions (Free / Premium Mo & Yr + IAP)** | Included | Included | **Included** | `SUB01` planned | **BUILD IN FULL** (Web + Play Billing + StoreKit 2) |
| **Custom Advertising & Advertiser Dashboard** | Full + Auto-Bid/Schedule | Reduced | **Manual Lifecycle Only** | `ADV*` Web App | **BUILD MANUAL LIFECYCLE ONLY** (No RTB/auto-bidding/auto-budgeting) |
| **Google AdMob (Native 5/10, Reels Interstitial ~210s, Adaptive Banner, Rewarded SSV, Reporting API)** | Not in Pack 6 | Not in Draft | **Added (+31 points)** | Ad slots + Rewarded modal | **BUILD IN FULL** (SSV ECDSA P-256 mandatory) |
| **Other Ad Networks & Google AdSense** | Discussed | Excluded | **Excluded** | None | **EXCLUDE** |
| **Super Admin Panel** | Included | Included | **Included** | `ADM*` Web App | **BUILD IN FULL** (Separate origin/auth boundary) |

---

## 4. Boundary Guardrails Against Scope Creep

1. **No Hidden Creator/Wallet Tables**: Database schema will **not** include creator payout balances, KYC bank accounts for end-users, or peer-to-peer wallet transfers.
2. **No Calling/WebRTC Dependencies**: `Zoomle-Fly-Mobile` and `Zoomle-Fly-Backend` will **not** bundle WebRTC SDKs, TURN/STUN servers, or group conversation membership beyond 2 participants.
3. **No Programmatic Ad Engine**: Custom Ads use manual Admin approval (`pending_review` → `approved`/`rejected`), manual pause/resume, and manual billing settlement — no automated auction engine or RTB endpoints.
4. **No Automatic UGC Translation**: `i18n` covers static application strings, navigation, labels, and system emails/notifications in `en`, `hi`, and `ne`; user posts/comments stay in their authored language.
5. **Single-Command Modularity**: Excluded modules are documented clearly in `EXCLUDED_FEATURES.md` so future Phase 2/v2 commercial Change Requests can add them cleanly without polluting the v1 schema or inflating the 80–110 day critical path.
