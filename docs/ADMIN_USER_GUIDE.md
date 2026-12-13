# Zoomle Fly — Super Admin & Advertiser Operations Guide

**Document Status**: Phase 1 Specification / Operations Handbook  
**Target Apps**: `apps/super-admin` (`https://admin.zoomlefly.com`) & `apps/advertiser-dashboard` (`https://ads.zoomlefly.com`)

---

## 1. Access & Security Best Practices

1. **Isolated Portal**: Super Admin runs exclusively on `admin.zoomlefly.com` with its own session cookies (`zf_admin_*`). Never reuse end-user passwords for Admin accounts.
2. **Audit Accountability**: Every create, edit, approval, suspension, or configuration change writes an immutable record in **Settings → Audit Logs** capturing Admin ID, timestamp, IP, target entity, and before/after diff.
3. **Theme & Language**: Admins can toggle Light / Dark theme and UI language (`en`, `hi`, `ne`) from the top navigation bar without affecting end-user defaults.

---

## 2. Super Admin Panel (`apps/super-admin`) Modules

### 2.1 User & Moderation Operations
- **Users (`ADM-Users`)**: Search by handle/email/phone; inspect profile, subscription status, and report history; issue warnings, temporary suspensions, or permanent bans.
- **Content Moderation (`ADM-Moderation`)**: Review reported Posts, Comments, Stories, Reels, Long Videos, and Chat abuse flags (meet `<= 24h` App Store UGC moderation SLA). Remove violating content or dismiss false flags.
- **Communities & Events (`ADM-Ecosystem`)**: Approve/suspend Communities, edit/cancel Events, export attendee lists, and audit LMS courses/lessons.

### 2.2 Puzzles, Tasks & Quiz Challenges (Section 14A)
- Create/edit Puzzles, Daily/Milestone Tasks, and Timed Quiz Challenges (`PZ01`).
- Configure question banks, correct answers, time limits, and leaderboard visibility.
- Flag or disqualify suspicious submissions flagged by server anti-cheat rules.

### 2.3 Dalle Text AI Controls (`AI01`)
- Adjust daily query/token quotas per tier (Free vs. Premium).
- Review flagged AI outputs reported by users and manage blocked prompt patterns.

### 2.4 Google AdMob Controls & Reporting
- **Placement Toggles**: Enable/disable Native Feed Ads, Reels Interstitials, Adaptive Top Banners, and Rewarded Ad-Free Reels globally without pushing a mobile app update.
- **Frequency & Reward Tiers**:
  - Set Reels Interstitial active foreground timer (default `~210 seconds`).
  - Configure Feed Native insertion slots (default positions `5` and `10`).
  - Manage Rewarded Ad-Free Reels tiers (default: `2 ads → 10 min`, `3 ads → 20 min`, `5 ads → 30 min`).
- **AdMob Reporting**: View daily impressions, clicks, match rate, eCPM, and estimated revenue synced via the Google AdMob Reporting API.

### 2.5 Custom Advertising Approval Queue
- Review Advertiser-submitted campaigns (creatives, target locations, categories, payment verification).
- **Approve**, **Reject (with reason)**, or **Force Pause** non-compliant creatives.
- *(Note: Campaigns operate on manual lifecycle—no automated RTB/bidding or auto-budgeting).*

### 2.6 Finance, Subscriptions & Separated INR / NPR Ledgers
- **India Ledger (`INR`)**: Razorpay/Cashfree transactions, subscription invoices, custom ad payments, and refund triggers.
- **Nepal Ledger (`NPR`)**: eSewa/Khalti transactions, subscription invoices, and custom ad payments.
- **Mobile IAP Ledger**: Google Play Billing & Apple StoreKit 2 verified subscription events and renewal/grace states.
- **Strict Rule**: INR and NPR totals are always displayed in separate ledger tabs and CSV exports—never summed together without explicit accounting treatment.

---

## 3. Advertiser Dashboard (`apps/advertiser-dashboard`) Quick Guide

1. **Sign In**: Register/login on `ads.zoomlefly.com` with Advertiser credentials.
2. **Create Campaign**: Enter campaign title, destination URL, upload image/video creative, and choose **Location** and **Category** targets.
3. **Pay Invoice**: Complete payment in **INR** (Razorpay) or **NPR** (Khalti/eSewa).
4. **Submit & Manage**: Submit for Super Admin approval. Once approved and active, monitor **Impressions**, **Clicks**, **CTR**, and **Spend**, or manually **Pause / Resume** the campaign at any time.
