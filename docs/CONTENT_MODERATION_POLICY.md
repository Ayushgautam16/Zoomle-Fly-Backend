# Content Moderation Policy & Enforcement Architecture

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: User-Generated Content (UGC) Safety, Custom Ad Review, Reporting & Enforcement Workflows  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web` (`apps/super-admin`, `apps/customer-web`), `Zoomle-Fly-Mobile`

---

## 1. Store & Regulatory Mandate

To satisfy **Apple App Store Guideline 1.2 (User-Generated Content)** and **Google Play UGC Policy**, Zoomle Fly MUST implement all four mandatory pillars before store submission:
1. Terms of Service / Community Guidelines acceptance at registration (zero tolerance for objectionable/abusive content).
2. In-app reporting mechanism on every Post, Comment, Reel, Story, Video, Channel, Profile, Message thread, Community, Event, and Custom Ad.
3. User-controlled **Block User** capability that immediately hides the blocked user's content and prevents 1-to-1 messaging/interactions.
4. Timely human moderation queue + enforcement actions in `apps/super-admin` (target SLA `<= 24 hours` for severe reports).

---

## 2. Covered Surfaces & Moderation Scope

| Surface | Automated Pre-Checks | User Controls | Admin Actions (`MODERATOR` / `SUPER_ADMIN`) |
|---|---|---|---|
| **Posts / Threads / Comments** | Profanity/slur filter (EN/HI/NE configurable wordlist), spam link rate-limit | Report, Block Author, Mute, Delete Own | Dismiss, Hide/Remove Content, Warn User, Temporary Suspend, Permanent Ban |
| **Stories (24h) / Reels / Long Videos** | Media magic-byte + FFmpeg validation; optional CSAM/hash check hook | Report, Block Channel/Author | Takedown immediately (`status = REMOVED_BY_MOD`), Strike Channel/User |
| **1-to-1 Messaging** | Spam burst rate-limit, phishing URL warning | Block User (stops all messages immediately), Report Conversation | Review reported message snapshot only (up to last 10 messages attached at report time), Suspend/Ban abuser |
| **Communities** | Community name/description filter | Report Community/Post; Community Admin/Mod remove post or kick/ban member | Platform-level Community Disable/Freeze, Strip Community Owner |
| **Channels & Profiles** | Reserved handle blocklist, impersonation heuristics | Report Profile/Channel, Block | Rename forced handle, Suspend Channel, Ban Account |
| **Custom Ads** | Mandatory pre-publish human review (`PENDING_REVIEW`) | Report Ad ("Why this ad?") | Reject, Request Changes, Admin-Pause (`admin_pause_lock = true`) |
| **Dalle AI Assistant** | Input/output safety moderation layer + prompt length caps | Clear history, Report AI response | Update safety filters / block abusive prompt accounts |

---

## 3. Reporting & Auto-Quarantine Workflow

1. **Submitting a Report (`POST /api/v1/reports`)**:
   - Categories: `SPAM`, `HARASSMENT_BULLYING`, `HATE_SPEECH`, `NUDITY_SEXUAL`, `VIOLENCE_SELF_HARM`, `CSAM_CHILD_SAFETY`, `SCAM_FRAUD`, `COPYRIGHT_IP`, `IMPERSONATION`, `MISLEADING_AD`.
   - Deduplicated per `(reporter_id, target_type, target_id)` so one user cannot flood-report a post to game auto-hide.
   - Reporting a user optionally triggers an immediate prompt: *"Also block @username?"*
2. **Priority Triage Queue (`apps/super-admin`)**:
   - `CSAM_CHILD_SAFETY` and `VIOLENCE_SELF_HARM` route to **P0 Critical Queue** (immediate visibility quarantine on threshold >= 1–2 trusted reports or high-confidence signal, alerting on-call `MODERATOR`/`SUPER_ADMIN`).
   - Configurable **Auto-Quarantine Threshold** (e.g., `5` distinct verified reporters on a single post/reel temporarily sets `visibility = QUARANTINED_PENDING_REVIEW` until moderator decision).

---

## 4. Strike System & Progressive Enforcement

| Action | Trigger | Effect |
|---|---|---|
| **Content Takedown + Warning** | First minor/moderate violation | Content hidden (`REMOVED_BY_MOD`), localized notice sent to user with policy reason |
| **Feature Restriction (`Mute`)** | Repeated spam or comment abuse | Read-only mode for `24h` / `7d` (cannot post, comment, or initiate new chats) |
| **Temporary Account Suspension** | Severe harassment or repeated strikes (`>= 3`) | Access tokens revoked immediately; login blocked until `suspended_until` |
| **Permanent Ban + Device/Identifier Flag** | CSAM, severe fraud, ban evasion | Account permanently disabled, email/phone hash blocklisted from re-registration, active ads paused |

- Every enforcement action writes an immutable `moderation_actions` & `audit_logs` record (`moderator_id`, `target_type`, `target_id`, `action`, `reason_code`, `internal_note`, `created_at`).
- Users may submit one structured **Appeal** per takedown/suspension via an authenticated status screen or support form, routed to a *different* moderator/admin where available.

---

## 5. CSAM & Illegal Content Zero-Tolerance Protocol

- Uploading, sharing, or soliciting Child Sexual Abuse Material (CSAM) results in **immediate permanent account termination**, media quarantine (never served via CDN, preserved strictly in locked legal-hold storage if required for law enforcement reporting, or purged per legal counsel directive), and escalation per [INCIDENT_RESPONSE_PLAN.md](./INCIDENT_RESPONSE_PLAN.md).
