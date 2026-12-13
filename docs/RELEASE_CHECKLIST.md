# Zoomle Fly — Master Release & Go-Live Checklist

**Document Status**: Phase 1 Engineering Specification  
**Usage**: Gate check executed across Phases 21–24 before promoting Staging → Production and submitting `.aab`/`.ipa` builds.

---

## 1. Security, Secrets & Isolation Sign-Off

- [ ] `gitleaks detect` passes with `0` findings across `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, and `Zoomle-Fly-Mobile`.
- [ ] Production secrets rotated and distinct from Staging/Dev (`JWT_*`, `RAZORPAY_*`, `KHALTI_*`, `ESEWA_*`, `GEMINI_API_KEY`).
- [ ] Zero server secrets present in `NEXT_PUBLIC_*` or `EXPO_PUBLIC_*` client bundles.
- [ ] `customer-web`, `super-admin`, and `advertiser-dashboard` deployed on isolated origins with distinct `HttpOnly`, `SameSite`, `Secure` cookies.
- [ ] No public links to `admin.zoomlefly.com` / `/admin` exist in `customer-web`.
- [ ] Every payment, IAP, and AdMob SSV webhook verified with constant-time / JWS / ECDSA signature checks.
- [ ] Security & Concurrency matrix (`SEC-01..09`, `CON-01..06`) 100% passing.

---

## 2. Database, Infra & Observability Sign-Off

- [ ] `prisma migrate status` reports zero pending migrations on Production Postgres.
- [ ] Postgres PITR + automated daily backups enabled; restore dry-run verified.
- [ ] Redis `noeviction` policy configured on BullMQ instance; `apps/worker` and `apps/media-worker` healthy.
- [ ] Cloudflare R2 CORS & lifecycle rules configured (temp uncompleted uploads expire after 24h; Stories media cleaned after expiry).
- [ ] TLS 1.3 enforced across `api.zoomlefly.com`, `zoomlefly.com`, `admin.zoomlefly.com`, `ads.zoomlefly.com`, `media.zoomlefly.com`.
- [ ] OpenTelemetry + Pino JSON logs + Sentry alerts active and tested via synthetic alert trigger.
- [ ] k6 Load Tests (`L1–L7`) passed within SLOs (`p95 < 250ms`, `0` event overbooking, `0` SSV double-credits).

---

## 3. Functional & Dual-Theme Stitch Parity Sign-Off

- [ ] All ~187 in-scope requirement points verified on Web (`customer-web`, `super-admin`, `advertiser-dashboard`) and Mobile (Android & iOS).
- [ ] Explicitly excluded features confirmed **absent** (no group chat, no A/V calls, no creator-only profiles, no local business directory, no RTB/AdSense, no AI image/voice, no internal cash wallet).
- [ ] Both **Light** and **Dark** Stitch themes verified across every screen (`Inter` + `Noto Sans Devanagari`, `48px` min targets, `0px` media radius).
- [ ] Localization verified for English (`en`), Hindi (`hi`), and Nepali (`ne`) without clipping or broken layouts.
- [ ] In-app **Delete Account** + web `https://zoomlefly.com/account/delete` verified end-to-end.

---

## 4. Monetization & Payments Sign-Off

- [ ] **India (`INR`)**: Live/sandbox Razorpay checkout, webhook, and refund flows verified; INR totals isolated in Super Admin.
- [ ] **Nepal (`NPR`)**: Khalti and eSewa checkout + server lookup/status verification tested; NPR totals isolated in Super Admin.
- [ ] **Subscriptions (`SUB01`)**: Free / Premium Monthly / Premium Yearly transitions, expiry downgrades, and "Restore Purchases" tested on Web, Android (Play Billing v9.1+), and iOS (StoreKit 2).
- [ ] **Custom Ads (`ADV*`)**: Advertiser campaign upload → payment → Super Admin approval → Customer Web/Mobile render → deduplicated impression/click metrics verified.
- [ ] **Google AdMob**: All **40 items** in the AdMob Test Matrix passed; Production Ad Unit IDs swapped in prior to final store build; `https://zoomlefly.com/app-ads.txt` returns HTTP `200`.

---

## 5. Store Packaging & Submission Sign-Off

- [ ] **Android**: Signed `.aab` (`targetSdk 36`, `Kotlin 2.2.0`, `Play Billing v9.1+`) uploaded to client's Play Console; Data Safety, Ads declaration, Content Rating, and Reviewer Demo Account completed.
- [ ] **iOS**: Signed `.ipa` (`deploymentTarget 15.1+`, UMP + ATT + `PrivacyInfo.xcprivacy`) uploaded to client's App Store Connect; Privacy Nutrition Labels, StoreKit 2 review screenshots, and Reviewer Demo Account completed.
- [ ] **Client Handover**: `ADMIN_USER_GUIDE.md` walkthrough completed; 90-day bug-fix support start date logged.
