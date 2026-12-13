# Role & Permission Matrix (RBAC + Resource Ownership)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Authoritative Authorization Model across `Zoomle-Fly-Backend` and All Client Surfaces  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/api`, `packages/security`), `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`

---

## 1. Authorization Architecture

Zoomle Fly enforces **Deny-by-Default** server-side authorization combining:
1. **Surface Audience Verification (`aud`)**: Ensures token belongs to the intended app (`zoomlefly-mobile`, `zoomlefly-web`, `zoomlefly-advertiser`, `zoomlefly-admin`).
2. **Role-Based Access Control (`RBAC`)**: Evaluated via NestJS `@Roles(...)` + `RolesGuard` at every controller/handler entry point (never relying solely on Next.js middleware or UI hiding).
3. **Attribute / Resource Ownership Checks (`ABAC` / `IDOR` Prevention)**: Service-layer ownership verification (`post.authorId === actor.id`, `campaign.advertiserId === actor.advertiserId`, `communityMember.role IN ('OWNER', 'ADMIN', 'MODERATOR')`, `channel.ownerId === actor.id`).

---

## 2. System & Application Roles

| Role Identifier | Surface | Description |
|---|---|---|
| `USER` | `mobile`, `customer-web` | Standard social user (profiles, feed, reels, channels, 1:1 chat, communities, LMS, events, puzzles/quizzes, Dalle AI, subscriptions, rewarded ads). *(No separate creator/business roles per scope.)* |
| `ADVERTISER` | `advertiser-dashboard` | External/registered business user managing custom ad campaigns, creatives, targeting, and campaign invoices (`INR`/`NPR`). |
| `MODERATOR` | `super-admin` | Trust & Safety staff reviewing reported UGC (posts, comments, reels, stories, communities, messages metadata/reports) and executing content/user enforcement actions. |
| `AD_OPS_ADMIN` | `super-admin` | Reviews, approves, rejects, pauses, and completes Custom Ad campaigns; monitors AdMob config & reporting (cannot modify financial refunds or IAM roles). |
| `FINANCE_ADMIN` | `super-admin` | Views `INR`/`NPR` ledgers, reconciles payments, issues gateway refunds, marks offline custom ad invoices paid (cannot edit AdMob SSV keys or IAM super-admins). |
| `SUPPORT` | `super-admin` | Read-only lookup of user accounts, subscription status, and order status to resolve tickets (PII-masked where unnecessary; cannot issue refunds or delete users without escalation). |
| `SUPER_ADMIN` | `super-admin` | Full administrative authority across all Super Admin modules, feature flags, AdMob configuration, RBAC assignment, and system audit logs. |
| `SYSTEM_WORKER` | Internal BullMQ / Cron | Non-interactive service principal for background reconciliation, media transcoding, and reporting sync (no HTTP login). |

*(Note: Communities also carry **contextual group roles** inside `community_members`: `MEMBER`, `COMMUNITY_MODERATOR`, `COMMUNITY_ADMIN`, `COMMUNITY_OWNER`, scoped strictly to that single `community_id`.)*

---

## 3. Granular Permission Matrix

Legend: **C** = Create, **R** = Read, **U** = Update, **D** = Delete/Revoke, **Own** = Scoped to own resources, **—** = Denied (`403 Forbidden`)

| Domain / Capability | `USER` | `ADVERTISER` | `SUPPORT` | `MODERATOR` | `AD_OPS_ADMIN` | `FINANCE_ADMIN` | `SUPER_ADMIN` |
|---|---|---|---|---|---|---|---|
| **Social Posts, Reels, Stories, Comments** | C, R, U(Own), D(Own) | — | R (Reported/Public) | R, Hide/Remove | — | — | Full |
| **Channels (Normal User Profiles)** | C(Own), R, U(Own), D(Own) | — | R | Hide/Suspend | — | — | Full |
| **1-to-1 Chat & Messaging Lock** | C/R(Own Threads) | — | — (E2E/Privacy locked; metadata on report only) | Report snippet only | — | — | Audit/Legal hold only |
| **Communities** | Join, Post, Manage(Own Community) | — | R | Moderate / Suspend | — | — | Full |
| **LMS (Courses/Lessons/Progress)** | R, Progress(Own) | — | R | R | — | — | C, R, U, D |
| **Events (Create/Register/Capacity)** | C, R, Register(Own) | — | R | Moderate | — | — | Full |
| **Puzzles, Tasks & Quiz Challenges** | R, Attempt(Own) | — | R | R | — | — | C, R, U, D |
| **Dalle Text AI Assistant** | Use(Own Quota) | — | — | — | — | — | Config Quotas |
| **Consumer Subscriptions (Self)** | Read/Buy/Restore(Own) | — | R (Masked) | — | — | R, Grant/Revoke | Full |
| **India/Nepal Payment Orders & Refunds** | C(Own), R(Own) | C(Own Inv), R(Own) | R (Order status) | — | R (Ad Invoices) | R, Refund, Reconcile | Full |
| **Financial Ledger (`INR` / `NPR`)** | — | Own Invoices Only | — | — | — | R, Reconcile | R, Reconcile |
| **Custom Ad Campaigns** | View Active Ads, Report | C, R, U(Own Draft), Pause(Own) | — | — | R, Approve, Reject, Start, Pause, Complete | R (Billing) | Full |
| **AdMob Config, Units & Reward Tiers** | R (`/ads/config` public subset) | — | — | — | R, U (Non-prod / Units) | — | Full |
| **AdMob Reporting API Sync & Views** | — | — | — | — | R, Trigger Sync | R | Full |
| **User Accounts (Ban/Suspend/Verify)** | U/Delete(Own) | U(Own Adv Profile) | R | Warn/Suspend | Suspend Advertiser | — | Full |
| **Admin RBAC & System Settings** | — | — | — | — | — | — | Full |
| **Security & Financial Audit Logs** | — | — | — | R (Moderation) | R (Ad Ops) | R (Finance) | R (All, Immutable) |

---

## 4. Privilege Escalation & Audit Guards

1. **No Self-Role Elevation**: `PATCH /api/v1/users/me` and `POST /api/v1/auth/register` strip/reject any `role`, `roles`, `isAdmin`, or `tier` fields via strict Zod/class-validator DTO whitelisting (`forbidNonWhitelisted: true`).
2. **Last Super Admin Guard**: The system rejects revoking or deleting the final active `SUPER_ADMIN` account (`409 CANNOT_REMOVE_LAST_SUPER_ADMIN`).
3. **Dual-Control Sensitive Actions (Recommended)**: High-impact actions (changing production AdMob App/Unit IDs, issuing refunds above configured `HIGH_VALUE_REFUND_THRESHOLD`, or granting `SUPER_ADMIN` role) record mandatory `reason` text, MFA re-verification (`X-Admin-MFA-Code` recent check), and immutable `audit_logs` entries.
