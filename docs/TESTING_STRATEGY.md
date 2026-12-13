# Zoomle Fly — Master Testing Strategy & Quality Gates

**Document Status**: Phase 1 Engineering Specification  
**Scope**: Backend (`Zoomle-Fly-Backend`), Web (`Zoomle-Fly-Web`), Mobile (`Zoomle-Fly-Mobile`), Security, Concurrency, and Full 40-Item AdMob Test Matrix.

---

## 1. Testing Pyramid & Coverage Targets

| Layer | Framework / Tools | Scope | Target / Gate |
| :--- | :--- | :--- | :--- |
| **Static & Secret Checks** | TypeScript (`strict`), ESLint, Prisma validate, `gitleaks` | All 3 repos on every PR | 0 errors, 0 leaked secrets |
| **Unit Tests** | Vitest / Jest | Domain rules, SSV crypto, quiz scoring, currency math, theme tokens | >= 85% coverage on financial/auth/reward modules |
| **Integration Tests** | Supertest + Real Postgres 16 + Real Redis 7 (Testcontainers/Docker) | NestJS controllers, Prisma transactions, BullMQ jobs, Socket.IO | 100% endpoint contract & RBAC coverage |
| **Web E2E Tests** | Playwright | `customer-web`, `super-admin`, `advertiser-dashboard` (Light + Dark) | Critical user/admin/advertiser journeys green |
| **Mobile E2E / Device QA** | Maestro + Custom Dev Builds (`expo-dev-client`) | Android & iOS physical/emulator flows, AdMob, IAP, Biometric Lock | All release journeys green on Android & iOS |
| **Performance & Load** | k6 + Clinic.js / Postgres `EXPLAIN ANALYZE` | Feed, Reels, Chat, Events, SSV, Payments | See `PERFORMANCE_TESTING_PLAN.md` & `LOAD_TEST_SCENARIOS.md` |

---

## 2. Security & Concurrency Verification Matrix

Every item below MUST have an automated integration or k6 concurrency test prior to Phase 20 sign-off:

| ID | Category | Test Case & Attack Vector | Expected System Behavior |
| :--- | :--- | :--- | :--- |
| **SEC-01** | Auth / Session | Cross-app cookie replay (`customer-web` token sent to `super-admin` API) | Rejected `401/403`; audience & role claims strictly isolated |
| **SEC-02** | Auth / Rotation | Refresh token reuse after rotation | Immediate session family revocation + `401` |
| **SEC-03** | Brute Force | >5 failed OTP / Login / Messaging Lock PIN attempts | `429 Too Many Requests` via Redis sliding-window limiter |
| **SEC-04** | IDOR | User A requests/edits User B's draft post, chat, or LMS progress | `403 Forbidden` enforced in service layer |
| **SEC-05** | Payment Tamper | Client submits modified `amount` or `currency=NPR` for INR plan | Ignored/rejected `400`; server uses authoritative DB plan price |
| **SEC-06** | Webhook Forgery | Razorpay / Khalti / eSewa / Play / Apple webhook with invalid HMAC/JWS | Rejected `401`; verified via `crypto.timingSafeEqual`; logged |
| **SEC-07** | Currency Isolation | Attempt to reconcile INR payment against NPR ledger or invoice | Blocked by DB currency enum constraint + service assertion |
| **SEC-08** | Upload Abuse | Upload `.exe` / oversized video / mismatched MIME to presigned URL | Rejected by MIME/magic-byte validator & R2 policy; size cap enforced |
| **SEC-09** | XSS / Injection | Script payload in post, bio, Dalle prompt, or community title | Stored safely, escaped on Web/Mobile, SQL parameterized via Prisma |
| **CON-01** | Event Overbooking | 50 concurrent `POST /events/:id/register` for 5 remaining seats | Exactly 5 succeed (`201`), 45 fail (`409 CAPACITY_FULL`), 0 negative seats |
| **CON-02** | Quiz Anti-Cheat | 10 concurrent quiz submissions + backdated client timer | Exactly 1 recorded (`unique(user_id, challenge_id)`), timer verified server-side |
| **CON-03** | Payment Idempotency | Duplicate `POST /payments/orders` with same `Idempotency-Key` | Returns identical order without double-charging |
| **CON-04** | SSV Replay | 20 concurrent AdMob SSV callbacks with identical `transaction_id` | Exactly 1 reward increment; 19 return `409`/idempotent ack without extra minutes |
| **CON-05** | Custom Ad Dedupe | 100 rapid impression/click pings from same device/session in 5s | Redis deduplication counts 1 billable impression/click per window |
| **CON-06** | IAP Double-Grant | Same Play purchaseToken / StoreKit transactionId submitted twice | Single active entitlement; duplicate rejected or idempotently mapped |

---

## 3. Full 40-Item Google AdMob Test Matrix

All 40 test cases MUST pass in Phase 21 using Google official Test Ad Unit IDs (and real sandbox device builds) before swapping to production IDs:

### A. Consent, Privacy & SDK Initialization (Items 1–8)
1. **ADM-01**: Google Mobile Ads SDK initializes asynchronously on app launch without blocking Splash/Feed startup (`< 500ms` JS impact).
2. **ADM-02**: UMP consent form displays automatically on first launch for EEA/UK simulated IP (`DebugGeography.EEA`).
3. **ADM-03**: Non-EEA simulated IP (`DebugGeography.NOT_EEA`) skips unnecessary GDPR dialog while remaining policy-compliant.
4. **ADM-04**: User chooses "Do Not Consent" in UMP → app requests non-personalized ads (`npa=1`) and remains fully functional.
5. **ADM-05**: User can reopen Privacy Settings from Profile/Settings to update UMP consent choice.
6. **ADM-06**: iOS App Tracking Transparency (`ATT`) prompt fires *after* UMP consent and *before* personalized ad load (`iOS 15.1+`).
7. **ADM-07**: iOS user denies ATT → AdMob falls back gracefully to limited/non-personalized ads with zero crash.
8. **ADM-08**: `app-ads.txt` reachable at root domain over HTTPS with HTTP `200` and exact AdMob publisher ID.

### B. Native Feed Ads — Positions 5 & 10 (Items 9–16)
9. **ADM-09**: Free user scrolls Home Feed → Native Ad 1 renders cleanly at Feed Slot 5 (index 4).
10. **ADM-10**: Free user continues scrolling → Native Ad 2 renders cleanly at Feed Slot 10 (index 9).
11. **ADM-11**: Native Ad matches Light theme Stitch tokens (`#FFFFFF` surface, `#E3E8EF` border, clear "Sponsored / Ad" badge).
12. **ADM-12**: Native Ad matches Dark theme Stitch tokens (`#161D26` surface, `#273244` border, legible contrast).
13. **ADM-13**: Native Ad includes required AdChoices icon & clickable Call-To-Action button opening destination safely.
14. **ADM-14**: Native Ad load failure (no-fill / airplane mode) collapses slot cleanly with zero blank gap or layout shift.
15. **ADM-15**: Feed refresh / pagination does not duplicate adjacent native ads or cause scroll jump.
16. **ADM-16**: **Premium subscriber** scrolls Home Feed → **0** Native Ads appear at positions 5, 10, or anywhere in feed.

### C. Reels Interstitial Ads — ~210s Active Timer (Items 17–24)
17. **ADM-17**: Active Reels watch timer counts foreground viewing time accurately up to configured threshold (~210s default).
18. **ADM-18**: Timer **pauses** immediately when user navigates away from Reels tab or backgrounds the app.
19. **ADM-19**: Timer **resumes** from saved elapsed seconds when user returns to Reels (does not reset unfairly on tab switch).
20. **ADM-20**: When threshold reaches ~210s, preloaded Interstitial displays cleanly at next swipe boundary (never mid-audio playback failure).
21. **ADM-21**: Reels video audio mutes/pauses automatically while Interstitial is open, and resumes cleanly upon dismissal.
22. **ADM-22**: Closing Interstitial resets active Reels timer back to `0s` for next ~210s interval.
23. **ADM-23**: Interstitial no-fill / load timeout does not freeze Reels swipe navigation; retries preload with backoff.
24. **ADM-24**: **Premium subscriber** OR **active Ad-Free Reels pass user** watches Reels past 210s → **0** Interstitials shown.

### D. Adaptive Top Banners (Items 25–29)
25. **ADM-25**: Adaptive Top Banner loads with exact anchored screen-width height (`getAdaptiveBannerSize`) on designated screens.
26. **ADM-26**: Banner never overlaps Notch, Dynamic Island, status bar, or sticky screen headers (`SafeAreaView` respected).
27. **ADM-27**: Banner renders without clipped text or broken border in both Light and Dark themes.
28. **ADM-28**: Banner collapses gracefully to `0px` height on no-fill without leaving an empty box.
29. **ADM-29**: **Premium subscriber** sees **0** Adaptive Top Banners across the entire app.

### E. Rewarded Video, Ad-Free Reels & SSV (Items 30–40)
30. **ADM-30**: Ad-Free Reels modal displays current Admin-configured tiers (default: `2 ads → 10 min`, `3 ads → 20 min`, `5 ads → 30 min`).
31. **ADM-31**: Selecting a tier opens Rewarded Video; closing before reward completion grants **0** progress.
32. **ADM-32**: Completing Rewarded Video attaches `userId`, `tierId`, and `sessionId` in `custom_data` SSV options.
33. **ADM-33**: Backend `GET /api/v1/ads/admob/ssv/callback` fetches Google keys from `verifier-keys.json` and verifies ECDSA P-256 SHA-256 signature.
34. **ADM-34**: Tampered SSV query string or invalid `key_id` returns `400/403` and grants **0** progress.
35. **ADM-35**: Duplicate SSV `transaction_id` replay returns idempotent ack and does **not** increment watch count twice.
36. **ADM-36**: Completing required ad count (`2`, `3`, or `5`) activates exact `ad_free_until` timestamp (`now + 10/20/30 min`) in DB & client state.
37. **ADM-37**: Active Ad-Free countdown banner/chip displays accurate remaining time and blocks Reels Interstitials until expiry.
38. **ADM-38**: Once `ad_free_until` expires, Reels ~210s Interstitial timer automatically re-engages on next eligible session.
39. **ADM-39**: Super Admin changes AdMob frequency (`210s → 180s`), disables placement, or updates Rewarded tiers → mobile reflects change on next config fetch without app rebuild.
40. **ADM-40**: AdMob Reporting API sync job populates Super Admin dashboard impressions, clicks, eCPM, and estimated earnings accurately.
