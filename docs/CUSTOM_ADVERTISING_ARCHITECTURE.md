# Custom Advertising Architecture

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Zoomle Fly First-Party Custom Advertising System (Manual Campaign Lifecycle)  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/api`, `apps/worker`), `Zoomle-Fly-Web` (`apps/advertiser-dashboard`, `apps/super-admin`, `apps/customer-web`), `Zoomle-Fly-Mobile`

---

## 1. Scope & Strict Boundaries

Zoomle Fly includes a **first-party Custom Advertising system** enabling advertisers to run sponsored placements inside Zoomle Fly feeds and Reels via a dedicated **Advertiser Dashboard** (`apps/advertiser-dashboard`) and **Super Admin** moderation/operations workflow (`apps/super-admin`).

### 1.1 Explicitly Included Capabilities
- Advertiser registration/account onboarding and role-isolated dashboard access.
- Campaign & Creative creation (image/video media uploaded securely, headline, body copy, CTA label, destination URL).
- **Location Targeting** (Country — e.g., India, Nepal, or specific regions/cities) and **Category Targeting** (content/interest categories matching Zoomle Fly post/channel taxonomy).
- **Manual Campaign Lifecycle**: Submission -> Super Admin Review -> Approve / Request Changes / Reject -> Manual Activate / Pause / Complete / Archive.
- **Invoice & Payment Recording**: Manual or gateway-linked invoice settlement in `INR` (India) or `NPR` (Nepal), strictly separated by currency.
- **Metrics Tracking**: Server-verified Impressions, Clicks, CTR, and currency-separated Spend/Revenue totals.

### 1.2 Explicitly Excluded Capabilities (Out of Scope)
Per the Revised ₹3,80,000 Quotation (`10 Dec 2026`):
- **NO** automated daily/total ad budgeting & pacing algorithms.
- **NO** automated campaign start/end scheduling timers.
- **NO** automated bidding (CPC/CPM auction), Real-Time Bidding (RTB), or programmatic ad exchanges.
- **NO** ML/automated conversion optimization.
- **NO** external ad networks besides Google AdMob, and **NO** Google AdSense.

---

## 2. Manual Campaign Lifecycle State Machine

```
+-------+    Submit     +----------------+   Approve    +----------+   Manual Start   +--------+
| DRAFT |-------------->| PENDING_REVIEW |------------->| APPROVED |----------------->| ACTIVE |
+-------+               +----------------+              +----------+                  +--------+
    ^                     |            |                                                |    ^
    |   Edit & Resubmit   | Request    | Reject                                  Pause  |    | Resume
    +---------------------+ Changes    v                                                v    |
                          |       +----------+                                      +--------+
                          v       | REJECTED |                                      | PAUSED |
                   +-------------------+                                            +--------+
                   | CHANGES_REQUESTED |                                                |
                   +-------------------+                                  Manual End    |
                                                                                        v
                                                                                  +-----------+
                                                                                  | COMPLETED |
                                                                                  +-----------+
                                                                                        |
                                                                                        v
                                                                                  +----------+
                                                                                  | ARCHIVED |
                                                                                  +----------+
```

### 2.1 Transition Rules & Authority
| Transition | Permitted Actor | Preconditions |
|---|---|---|
| `DRAFT` -> `PENDING_REVIEW` | `ADVERTISER` | Valid creative asset uploaded & processed, valid destination URL (`https://`), >=1 target location or category selected, non-empty CTA |
| `PENDING_REVIEW` -> `APPROVED` / `CHANGES_REQUESTED` / `REJECTED` | `SUPER_ADMIN` / `AD_OPS_ADMIN` | Mandatory review note for `CHANGES_REQUESTED` or `REJECTED`; policy compliance check passed |
| `APPROVED` -> `ACTIVE` | `SUPER_ADMIN` / `AD_OPS_ADMIN` | Linked invoice marked `PAID` (or explicit admin `COMPLIMENTARY`/`OFFLINE_SETTLED` verification) |
| `ACTIVE` <-> `PAUSED` | `SUPER_ADMIN`, `AD_OPS_ADMIN`, or owning `ADVERTISER` (pause only; resume requires Admin if paused by Admin) | `admin_pause_lock` prevents advertiser from unpausing an admin-paused campaign |
| `ACTIVE` / `PAUSED` -> `COMPLETED` | `SUPER_ADMIN` / `AD_OPS_ADMIN` | Manual termination of campaign delivery |

---

## 3. Data Model (`packages/database`)

- `advertiser_accounts`: `id`, `user_id (UNIQUE FK)`, `business_name`, `contact_email`, `country_code ('IN' | 'NP' | ...)`, `billing_currency ('INR' | 'NPR')`, `verification_status ('PENDING' | 'VERIFIED' | 'SUSPENDED')`, `created_at`.
- `custom_ad_campaigns`: `id`, `advertiser_id (FK)`, `title`, `status`, `placement_type ('FEED_CARD' | 'REELS_SPONSORED')`, `destination_url`, `cta_type`, `target_countries (TEXT[])`, `target_regions (TEXT[])`, `target_categories (TEXT[])`, `admin_pause_lock (BOOLEAN)`, `reviewed_by`, `reviewed_at`, `review_note`, `activated_at`, `completed_at`.
- `custom_ad_creatives`: `id`, `campaign_id (FK)`, `media_asset_id (FK -> media_assets.id)`, `headline`, `body_text`, `aspect_ratio`, `moderation_status`.
- `custom_ad_invoices`: `id`, `campaign_id (FK)`, `advertiser_id (FK)`, `currency ('INR' | 'NPR')`, `amount_minor (BIGINT)`, `status ('UNPAID' | 'PAID' | 'VOID')`, `payment_order_id (FK NULL)`, `paid_at`.
- `custom_ad_events` (or partitioned append-only + Redis HyperLogLog/counters flushed to `custom_ad_daily_stats`):
  - `campaign_id`, `event_type ('IMPRESSION' | 'CLICK')`, `user_id (NULL for anon web)`, `session_hash`, `placement`, `country_code`, `event_token (HMAC signed token)`, `occurred_at`.

---

## 4. Ad Delivery, Targeting & AdMob Coexistence

### 4.1 Eligible Audience Filtering
1. **Premium Suppression**: Users with `subscription_entitlements.isPremium === true` NEVER receive custom ads.
2. **Rewarded Ad-Free Reels Suppression**: Users with an active `ad_free_reels_entitlements` window do NOT receive `REELS_SPONSORED` custom ads during their unlocked ad-free interval (Feed custom ads remain subject to Premium-only suppression).
3. **Targeting Match**:
   - Filter `status = 'ACTIVE'`.
   - Match user's inferred/profile `country_code` / `region` against `target_countries` / `target_regions` (or global if campaign targets `ALL`).
   - Match feed context/user interest categories against `target_categories`.
4. **Coexistence with Google AdMob Feed Slots (Positions 5 & 10)**:
   - Custom Feed Ads MUST NOT collide with AdMob Native Feed Ad slots (positions 5 & 10) or violate AdMob's policy against overlapping/excessive ad density.
   - Example slot cadence: Custom Feed Ad eligible at feed offset **index 15** (or replacing slot 5 only when explicitly configured as `FEED_CUSTOM_FIRST` and AdMob slot shifts cleanly with >= 4 organic posts between any two ads). Minimum spacing between any two ads (Custom or AdMob) is **4 organic posts**.

---

## 5. Impression & Click Integrity (Anti-Fraud)

1. **Signed Impression / Delivery Token (`deliveryToken`)**:
   - When the feed/reels API returns a custom ad item, it attaches a short-lived HMAC-SHA256 `deliveryToken` encoding `{ campaignId, creativeId, userIdOrAnonHash, placement, issuedAt, nonce }` (TTL `30 minutes`).
2. **Impression Recording (`POST /api/v1/ads/custom/impression`)**:
   - Client fires impression only after **>= 50% viewport visibility for >= 1,000 ms** (MRC viewability baseline).
   - Backend validates `deliveryToken` signature + expiry, then deduplicates `(campaignId, nonce)` in Redis (`SETNX`, TTL 35 min) and caps per-user/per-IP impressions per campaign per hour (e.g., max 3 counted impressions/user/hour) so refresh-spam cannot inflate advertiser metrics.
3. **Click Recording (`POST /api/v1/ads/custom/click`)**:
   - Validates `deliveryToken`, deduplicates `(campaignId, nonce, 'CLICK')` in Redis, enforces destination URL scheme allowlist (`https://` only, no `javascript:` / `data:` / internal IPs), and increments `custom_ad_daily_stats.clicks`.
   - **Zero Fake Telemetry**: Impressions and clicks start at `0` and increment strictly from verified user interactions.
