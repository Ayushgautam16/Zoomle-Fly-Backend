# Advertiser Dashboard Specification (`apps/advertiser-dashboard`)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Dedicated Next.js v16 Web Portal for Zoomle Fly Advertisers  
> **Applies To**: `Zoomle-Fly-Web` (`apps/advertiser-dashboard`), `Zoomle-Fly-Backend` (`apps/api`)

---

## 1. Deployment & Security Boundary

- **Application**: `Zoomle-Fly-Web/apps/advertiser-dashboard` (Next.js v16 App Router, React 19, Tailwind CSS, shadcn/ui, Lucide Icons, TanStack Query, React Hook Form + Zod).
- **Separate Origin & Auth Isolation**:
  - Deployed on its own subdomain (e.g., `ads.zoomlefly.com`) separate from `apps/customer-web` (`zoomlefly.com`) and `apps/super-admin` (`admin.zoomlefly.com`).
  - Uses dedicated `HttpOnly`, `Secure`, `SameSite=Lax` cookies (`zf_adv_access`, `zf_adv_refresh`) scoped strictly to the advertiser domain and JWT `aud: "zoomlefly-advertiser"`.
  - A `USER` or `SUPER_ADMIN` cookie from another Zoomle Fly web app cannot authenticate against `advertiser-dashboard` endpoints without an explicit `ADVERTISER` account session.
- **Dual Theme & Localization**: Supports **Light** (`#F6F8FB` / `#FFFFFF` / `#1756D1`) and **Dark** (`#0F1419` / `#161D26` / `#3B82F6`) Stitch tokens, `Inter` + `Noto Sans Devanagari`, and `en` / `hi` / `ne` UI localization.

---

## 2. Functional Modules & Screens

### 2.1 Advertiser Onboarding & Account Profile (`/login`, `/register`, `/settings`)
- Separate Advertiser sign-up / login flow with email verification & optional 2FA.
- Profile fields: Business/Brand Name, Contact Person, Contact Email/Phone, Country (`IN`, `NP`, etc.), Default Billing Currency (`INR` or `NPR` — locked once invoices exist to preserve ledger integrity), Tax ID (optional GSTIN for India / PAN-VAT for Nepal).
- Account Verification Status banner: `PENDING`, `VERIFIED`, `SUSPENDED` (unverified advertisers can draft campaigns, or submit for review once verified per admin policy).

### 2.2 Overview Dashboard (`/dashboard`)
- **KPI Cards (Real Data Only — Zero Synthetic Figures)**:
  - Active Campaigns count
  - Total Verified Impressions (selected date range)
  - Total Verified Clicks & Computed CTR (`clicks / impressions`, showing `0.00%` when impressions = 0)
  - Billing Summary strictly in the advertiser's currency (`INR` or `NPR` — never mixed)
- **Campaign Performance Chart**: Daily Impressions & Clicks time-series sourced from `custom_ad_daily_stats`. Empty state renders clean zero-state message when no campaigns have run.

### 2.3 Campaign Manager (`/campaigns`, `/campaigns/new`, `/campaigns/[id]`)
- **Campaign List**: Filterable by manual status (`DRAFT`, `PENDING_REVIEW`, `CHANGES_REQUESTED`, `APPROVED`, `ACTIVE`, `PAUSED`, `COMPLETED`, `REJECTED`, `ARCHIVED`).
- **Campaign Creation / Edit Form (Zod-Validated)**:
  - Campaign Title (max 100 chars)
  - Placement Type: `FEED_CARD` or `REELS_SPONSORED`
  - Creative Upload: Presigned S3/R2 upload with client preview (Image: JPG/PNG/WebP <= 5 MB; Video for Reels: MP4 <= 50 MB, aspect ratio guidance) processed asynchronously via `media-worker`
  - Headline (max 60 chars), Body Copy (max 180 chars), CTA Label (enum: `LEARN_MORE`, `SHOP_NOW`, `SIGN_UP`, `DOWNLOAD`, `VISIT_SITE`), Destination URL (`https://` mandatory)
  - Targeting:
    - **Location**: Country multi-select (`IN`, `NP`, etc.) + Region/State/Province selector
    - **Category**: Content categories matching Zoomle Fly taxonomy
  - *Explicitly Absent UI Controls*: No daily budget slider, no CPC/CPM bid input, no automated start/end date scheduler, no RTB audience lookalike toggles (per revised scope).
- **Review Feedback Panel**: Displays Super Admin `review_note` when status is `CHANGES_REQUESTED` or `REJECTED`, allowing edit & resubmit.
- **Manual Controls**: Advertiser may `Pause` an `ACTIVE` campaign or `Archive` a `COMPLETED`/`REJECTED` campaign. Resuming an admin-paused campaign (`admin_pause_lock = true`) is disabled with clear explanation.

### 2.4 Billing & Invoices (`/billing`)
- Lists `custom_ad_invoices` issued for the advertiser's campaigns in their currency (`INR` or `NPR`).
- Pay Invoice action:
  - If `currency === 'INR'`: Launches Razorpay or Cashfree Checkout.
  - If `currency === 'NPR'`: Launches eSewa or Khalti checkout.
- Displays payment receipt reference, status (`UNPAID`, `PAID`, `VOID`), and downloadable invoice summary (PDF/print view).

### 2.5 Campaign Analytics (`/analytics`)
- Breakdown of Impressions, Clicks, CTR by Campaign, Placement (`FEED_CARD` vs `REELS_SPONSORED`), Country, and Date.
- CSV export of campaign performance rows (formula-injection-sanitized: prefix cells starting with `=`, `+`, `-`, `@` with `'`).

---

## 3. Backend API Endpoints (`/api/v1/advertiser/*`)

| Method & Path | Purpose | Auth & Guard |
|---|---|---|
| `POST /api/v1/advertiser/auth/register` | Create advertiser account | Public (rate-limited + email verify) |
| `POST /api/v1/advertiser/auth/login` | Issue advertiser cookies (`aud=zoomlefly-advertiser`) | Public (rate-limited) |
| `GET /api/v1/advertiser/dashboard/summary` | Real aggregated KPIs & daily series | `ADVERTISER` |
| `GET /api/v1/advertiser/campaigns` | Cursor-paginated list of own campaigns | `ADVERTISER` (tenant-scoped `advertiser_id`) |
| `POST /api/v1/advertiser/campaigns` | Create `DRAFT` campaign | `ADVERTISER` |
| `PATCH /api/v1/advertiser/campaigns/:id` | Edit `DRAFT` / `CHANGES_REQUESTED` campaign | `ADVERTISER` + ownership check |
| `POST /api/v1/advertiser/campaigns/:id/submit` | Transition to `PENDING_REVIEW` | `ADVERTISER` + ownership check |
| `POST /api/v1/advertiser/campaigns/:id/pause` | Pause `ACTIVE` campaign | `ADVERTISER` + ownership check |
| `GET /api/v1/advertiser/invoices` | List own invoices (`INR` or `NPR`) | `ADVERTISER` + ownership check |
| `POST /api/v1/advertiser/invoices/:id/checkout` | Initiate India (`INR`) or Nepal (`NPR`) payment order | `ADVERTISER` + `Idempotency-Key` |

---

## 4. Tenant Isolation & Security Controls

- Every service query MUST filter by `advertiser_id = currentUser.advertiserAccountId` (IDOR prevention). Accessing another advertiser's `:campaignId` or `:invoiceId` returns `404` or `403`.
- Uploaded ad creatives undergo magic-byte validation, EXIF stripping, FFmpeg transcoding in isolated `media-worker`, and remain hidden from delivery until `SUPER_ADMIN` / `AD_OPS_ADMIN` approval.
- Destination URLs are checked against a SSRF/phishing blocklist (no private IP ranges, no raw IP literals, no `http://` in production) and inspected during admin moderation.
