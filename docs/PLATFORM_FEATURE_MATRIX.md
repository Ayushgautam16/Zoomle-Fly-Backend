# Zoomle Fly — Platform Feature Matrix

## 1. Legend
- **Full**: Full native/web feature parity implemented for v1.
- **View / Consume**: Read/consumption or partial interaction appropriate to surface.
- **Excluded (Scope)**: Explicitly out of scope per Revised Quotation across all platforms.
- **N/A (Surface)**: Feature belongs to another specialized surface (e.g., Super Admin or Advertiser Portal).

---

## 2. Cross-Platform Capability Matrix

| Feature / Module | Android (Expo RN) | iOS (Expo RN) | Customer Web (Next.js) | Super Admin Panel (Next.js) | Advertiser Dashboard (Next.js) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Auth: Email / Phone OTP / Password Reset** | Full | Full | Full | Admin Auth + MFA | Advertiser Auth |
| **Auth: Google Sign-In** | Full | Full | Full | N/A | Optional / Email-first |
| **Auth: Apple Sign-In** | N/A (Optional) | **Mandatory** (Guideline 4.8) | Optional | N/A | N/A |
| **Profiles, Privacy, Block, Mute, Report** | Full | Full | Full | Moderate Reports & Bans | Business Profile Only |
| **Global Search** | Full | Full | Full | Admin Search (Users/Content) | Campaign Search Only |
| **Home & Explore Feeds (Cursor Paginated)** | Full | Full | Full | Content Moderation View | Ad Preview Only |
| **Posts (Text, Multi-Image, Video, Threads, Reposts, Likes, Comments, Bookmarks)** | Full | Full | Full | View / Hide / Delete | N/A |
| **24-Hour Stories (Create, View, Replies)** | Full | Full | Full (View & Web Upload) | Moderate / Remove | N/A |
| **Reels & Short Videos (Vertical Player + Upload)** | Full | Full | Full (Responsive Player) | Moderate / Remove | N/A |
| **Long Videos, HLS Streaming & Watch History** | Full | Full | Full | Moderate / Remove | N/A |
| **Normal-Profile Channels & Subscribe** | Full | Full | Full | Moderate / Disable | N/A |
| **1:1 Real-Time Messaging + Media + Search** | Full (Socket.IO) | Full (Socket.IO) | Full (Socket.IO) | Metadata/Abuse Audit Only | N/A |
| **Messaging Lock** | Full (inc. Biometric/PIN UI) | Full (inc. FaceID/PIN UI) | Full (Privacy Mode Lock) | Policy Override (Abuse) | N/A |
| **Group Chat, Audio Calls, Video Calls, Conferencing** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** |
| **Dedicated Creator Profiles / Analytics / Payouts (`CR01–CR04`)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** |
| **Local Business Directory / Marketplace / Discovery** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** |
| **Communities (Public/Private, Roles, Moderation)** | Full | Full | Full | Global Community Admin | N/A |
| **LMS (Courses, Sections, Lessons, Progress, Achievements)** | Full | Full | Full | Author / Publish / Manage | N/A |
| **Events (Create, Atomic Registration, Capacity, Attendees)** | Full | Full | Full | Approve / Manage / Cancel | N/A |
| **Puzzles, Tasks & Quiz Challenges (Section 14A)** | Full | Full | Full | Author / Schedule / Leaderboard | N/A |
| **Multi-Language UI (`en`, `hi`, `ne`)** | Full | Full | Full | English (with i18n keys) | English (+ `hi`/`ne` optional) |
| **Dalle Text AI Assistant** | Full | Full | Full | Quota Config & Safety Logs | N/A |
| **AI Image Gen / Voice AI / Custom Training** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** | **Excluded (Scope)** |
| **India Payments (INR — Razorpay / Cashfree)** | WebView / Native Checkout (Non-IAP items if applicable) | Policy-compliant External Web Checkout | **Full** (Subscriptions & Web) | INR Ledger & Reconciliation | INR Ad Invoice Payment |
| **Nepal Payments (NPR — eSewa / Khalti)** | External/Web Checkout | Policy-compliant External Web Checkout | **Full** (Subscriptions & Web) | NPR Ledger & Reconciliation | NPR Ad Invoice Payment |
| **In-App Subscriptions (Free / Premium Mo & Yr)** | **Google Play Billing v9.1+** | **StoreKit 2** | Web Checkout (INR / NPR) | Plan Catalog & Entitlements | N/A |
| **Google AdMob: Native Feed (5 & 10)** | Full (`react-native-google-mobile-ads`) | Full (`react-native-google-mobile-ads`) | N/A (AdSense Excluded) | Toggle & Slot Config | N/A |
| **Google AdMob: Reels Interstitial (~210s)** | Full (Active Timer) | Full (Active Timer) | N/A | Toggle & Timer Config | N/A |
| **Google AdMob: Adaptive Top Banner** | Full | Full | N/A | Toggle & Screen Config | N/A |
| **Google AdMob: Rewarded Ad-Free Reels (SSV)** | Full (2/3/5 → 10/20/30m) | Full (2/3/5 → 10/20/30m) | Displays Active Pass Status | Tier Config & SSV Logs | N/A |
| **Google AdMob Reporting API & Consent (UMP / ATT)** | UMP SDK | UMP + iOS ATT Prompt | N/A | **Reporting API Dashboard** | N/A |
| **Custom Ads (Manual Lifecycle + Location/Category)** | Render & Impression/Click | Render & Impression/Click | Render & Impression/Click | **Approve / Reject / Pause / Invoice** | **Create / Target / Report** |
| **Push Notifications** | FCM | APNs (via FCM/APNs) | In-App Realtime + Web Toast | System Broadcasts | Campaign Status Alerts |
| **Dual Theme (Light + Dark Stitch Tokens)** | Full | Full | Full | Full | Full |
