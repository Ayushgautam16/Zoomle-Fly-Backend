# Advertisement Reporting Architecture (AdMob Reporting API & Custom Ads)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Real-Data Reporting for Google AdMob & First-Party Custom Ads (`Super Admin` + `Advertiser Dashboard`)  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/worker`, `apps/api`), `Zoomle-Fly-Web` (`apps/super-admin`, `apps/advertiser-dashboard`)

---

## 1. Zero Fake Telemetry Policy

Per Zoomle Fly's engineering rules, **synthetic, mocked, or estimated ad telemetry and revenue numbers MUST NEVER be displayed or stored as real data**:
- Google AdMob impressions, clicks, eCPM, and estimated earnings come **exclusively** from the official **Google AdMob Reporting API** (`accounts.networkReport.generate` / `accounts.mediationReport.generate`).
- If AdMob OAuth/Service credentials are not yet configured or an API sync has not run, the Super Admin AdMob dashboard MUST display `Not Configured` / `Last Synced: Never` / `N/A` — never hardcoded sample metrics.
- First-party Custom Ad metrics (`impressions`, `clicks`, `CTR`) come **exclusively** from server-verified `custom_ad_daily_stats` records, and Custom Ad revenue comes **exclusively** from settled `ledger_journals` grouped strictly by currency (`INR` vs `NPR`).

---

## 2. Google AdMob Reporting API Integration

### 2.1 Authentication & Credentials
- **Scope**: `https://www.googleapis.com/auth/admob.readonly`
- **Auth Mechanism**: OAuth 2.0 Offline Refresh Token (encrypted at rest via Secret Manager / KMS envelope encryption, authorized by client's AdMob account owner during Super Admin onboarding, since Google AdMob Reporting API requires user OAuth consent for the AdMob publisher account `pub-...`).
- **Publisher Account ID**: `ADMOB_PUBLISHER_ID` (`accounts/pub-xxxxxxxxxxxxxxxx`).

### 2.2 Scheduled Sync Pipeline (BullMQ Worker)
- **Schedule**: Every `6 hours` (`0 */6 * * *`) plus an on-demand **"Sync Now"** button in `apps/super-admin` (rate-limited to 1 sync per 15 minutes).
- **API Call**: `POST https://admob.googleapis.com/v1/accounts/{publisherId}/networkReport:generate`
  - **Date Range**: Last `7` rolling days (captures Google's retroactive finalized invalid-traffic deductions).
  - **Dimensions**: `DATE`, `AD_UNIT`, `FORMAT`, `PLATFORM`, `COUNTRY`.
  - **Metrics**: `AD_REQUESTS`, `MATCHED_REQUESTS`, `IMPRESSIONS`, `CLICKS`, `ESTIMATED_EARNINGS`, `IMPRESSION_RPM`, `MATCH_RATE`.
- **Currency Handling**: AdMob Reporting API returns `ESTIMATED_EARNINGS` in `microsValue` (1/1,000,000 of publisher's AdMob account currency, e.g., `USD` or `INR`). Store `admob_currency` + `estimated_earnings_micros (BIGINT)` verbatim — **never** auto-convert or merge into `INR`/`NPR` custom ad totals.

### 2.3 Storage (`admob_reporting_snapshots`)
```sql
CREATE TABLE admob_reporting_snapshots (
  id UUID PRIMARY KEY,
  report_date DATE NOT NULL,
  ad_unit_id VARCHAR(64) NOT NULL,
  format VARCHAR(32) NOT NULL,           -- NATIVE | INTERSTITIAL | BANNER | REWARDED
  platform VARCHAR(16) NOT NULL,         -- ANDROID | IOS
  country_code CHAR(2) NOT NULL,
  ad_requests BIGINT NOT NULL,
  matched_requests BIGINT NOT NULL,
  impressions BIGINT NOT NULL,
  clicks BIGINT NOT NULL,
  currency CHAR(3) NOT NULL,
  estimated_earnings_micros BIGINT NOT NULL,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (report_date, ad_unit_id, platform, country_code)
);
```

---

## 3. First-Party Custom Advertising Reporting

### 3.1 Real-Time Counters -> PostgreSQL Rollup
1. Verified `IMPRESSION` and `CLICK` events (after `deliveryToken` signature validation and Redis deduplication) increment Redis daily hash counters (`ad:stats:{YYYY-MM-DD}:{campaignId}:{countryCode}`) and append raw audit events to `custom_ad_events` (or buffered batch queue).
2. A BullMQ worker flushes deltas into `custom_ad_daily_stats` every `60 seconds` using idempotent `INSERT ... ON CONFLICT (stat_date, campaign_id, country_code) DO UPDATE`.
3. **Advertiser Dashboard (`apps/advertiser-dashboard`)** reads strictly campaigns belonging to the logged-in `advertiser_id`.
4. **Super Admin (`apps/super-admin`)** views platform-wide Custom Ad performance plus separate `INR` and `NPR` custom ad invoice revenue summaries.

---

## 4. Super Admin Unified Reporting Views (`apps/super-admin`)

The Super Admin Analytics & Monetization section presents **three clearly separated reporting tabs** (preventing currency or metric mixing):

1. **AdMob Performance Tab**:
   - Source: `admob_reporting_snapshots` + `admob_ssv_events` (internal SSV reward counts).
   - Shows Ad Requests, Match Rate, Impressions, Clicks, eCPM, and Estimated Earnings in AdMob's native `admob_currency`, alongside SSV Rewarded Ad completions & Ad-Free Reels unlocks.
   - Displays sync health banner (`Last Synced: <timestamp>` or `Sync Error: <reason>`).
2. **Custom Ads Performance Tab**:
   - Source: `custom_ad_daily_stats` + `custom_ad_campaigns`.
   - Filterable by Advertiser, Campaign Status, Placement (`FEED_CARD`, `REELS_SPONSORED`), Country (`IN`, `NP`), Date Range.
3. **Monetization Financial Summary Tab (`INR` vs `NPR` Split)**:
   - Displays **India (`INR`)** totals (Subscriptions + Custom Ad Invoices - Refunds) and **Nepal (`NPR`)** totals (Subscriptions + Custom Ad Invoices - Refunds) in distinct cards/tables.
   - Store IAP proceeds (Google Play / Apple StoreKit) appear per store-reported currency with explicit distinction between gross settled vs sandbox test transactions (`is_sandbox = false` only in financial totals).
