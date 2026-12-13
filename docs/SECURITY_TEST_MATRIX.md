# Security Test Matrix (`ASVS`, `MASVS`, Payments, SSV & Auth)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Automated & Manual Verification Gates Required Before Production Launch  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`

---

## 1. Security Verification Gates in CI/CD & Pre-Release

No release build may be promoted to production or submitted to Google Play / Apple App Store until all **P0/P1** checks in this matrix pass cleanly.

---

## 2. Domain Security Test Cases

### 2.1 Authentication, Sessions & Cross-App Isolation
| Test ID | Scenario | Expected Verification Outcome | Automation Level |
|---|---|---|---|
| `SEC-AUTH-01` | Present `zoomlefly-web` JWT to `/api/v1/admin/*` or `/api/v1/advertiser/*` | Rejected `401 Unauthorized` (`AUDIENCE_MISMATCH`) | Integration (Supertest) |
| `SEC-AUTH-02` | Replay previously rotated refresh token | Entire token `family_id` revoked immediately; `401` returned | Integration |
| `SEC-AUTH-03` | Brute-force OTP (`>5` wrong attempts) or Super Admin MFA | OTP invalidated on 5th fail; Admin account throttled/locked | Integration |
| `SEC-AUTH-04` | Super Admin login without TOTP MFA | Rejected `403 MFA_REQUIRED`; no admin session issued | Integration |
| `SEC-AUTH-05` | State-changing `POST`/`PATCH` on Web without valid `Origin` / CSRF token | Rejected `403 CSRF_FAILED` | E2E (Playwright) |
| `SEC-AUTH-06` | Mass-assignment `{ role: "SUPER_ADMIN" }` on `/auth/register` or `/users/me` | Rejected `400` (`forbidNonWhitelisted`) or ignored; role stays `USER` | Integration |

### 2.2 Authorization & IDOR Prevention
| Test ID | Scenario | Expected Verification Outcome | Automation Level |
|---|---|---|---|
| `SEC-IDOR-01` | User A queries User B's 1-to-1 chat thread or chat attachment presigned URL | Rejected `403` / `404` | Integration |
| `SEC-IDOR-02` | Advertiser A reads/edits/submits/pauses Advertiser B's campaign or invoice | Rejected `403` / `404` | Integration |
| `SEC-IDOR-03` | Community Moderator of Community A tries deleting post in Community B | Rejected `403` | Integration |
| `SEC-IDOR-04` | Blocked user attempts to view blocker's posts, stories, or send chat message | Rejected `403` and excluded from feed/search | Integration |
| `SEC-IDOR-05` | Non-enrolled user requests paid/restricted LMS lesson video access URL | Rejected `403` | Integration |

### 2.3 Payments, Ledger & IAP Integrity
| Test ID | Scenario | Expected Verification Outcome | Automation Level |
|---|---|---|---|
| `SEC-PAY-01` | Tamper `amountMinor` or `currency` in Razorpay/Cashfree/eSewa/Khalti order creation | Server ignores/rejects client price; authoritative DB plan/invoice price used | Integration |
| `SEC-PAY-02` | Replay or forge Razorpay/Cashfree webhook with altered body or invalid HMAC | Rejected `401/403`; zero ledger rows written | Integration |
| `SEC-PAY-03` | Forge eSewa Base64 callback with `status=COMPLETE` while S2S status API returns `PENDING` | Rejected; S2S verification authoritative | Integration (Mock S2S) |
| `SEC-PAY-04` | Concurrent `/verify` + webhook settlement on same `orderId` | Exactly 1 `ledger_journal` created; 1 subscription activated; second returns idempotent `200` | Concurrency Integration |
| `SEC-PAY-05` | Sum `INR` and `NPR` ledger totals across API reports | APIs return strictly separated `{ inr, npr }` objects; zero mixed summation | Unit + Integration |
| `SEC-PAY-06` | Submit User A's Google Play `purchaseToken` or Apple `transactionId` under User B | Rejected `409 PURCHASE_OWNED_BY_ANOTHER_ACCOUNT` | Integration |
| `SEC-PAY-07` | Trigger Google Play RTDN `SUBSCRIPTION_REVOKED` or Apple ASSN `REFUND` | Entitlement immediately revoked (`isPremium=false`), compensating ledger entry posted | Integration |

### 2.4 Google AdMob SSV & Rewarded Ad Security
| Test ID | Scenario | Expected Verification Outcome | Automation Level |
|---|---|---|---|
| `SEC-SSV-01` | Valid ECDSA P-256 SHA-256 SSV query string signed with test keypair matching `verifier-keys.json` | Verified `200 OK`; progress incremented / Ad-Free Reels unlocked | Unit + Integration |
| `SEC-SSV-02` | Alter 1 character in `custom_data`, `user_id`, or `reward_amount` before `&signature=` | Signature fails (`403 Forbidden`); zero reward granted | Unit + Integration |
| `SEC-SSV-03` | Parameter order changed or re-serialized query string vs raw `&signature=` slice | Verifier uses raw `req.originalUrl` before `&signature=`; valid raw passes, tampered fails | Unit |
| `SEC-SSV-04` | Concurrent duplicate callbacks with identical `transaction_id` (`Promise.all` x10) | Exactly 1 `admob_ssv_events` row inserted; counter increments +1 only; all return `200 OK` | Concurrency Integration |
| `SEC-SSV-05` | Flood endpoint with random unknown `key_id` values | Upstream `gstatic.com` fetch rate-limited (<= 1/60s); requests rejected `400`/`429` | Integration |

### 2.5 Storage, Media, Mobile & App Store Security
| Test ID | Scenario | Expected Verification Outcome | Automation Level |
|---|---|---|---|
| `SEC-STOR-01` | Upload HTML/SVG/JS disguised as `avatar.jpg` | Magic-byte check in `media-worker` rejects & deletes `quarantine/` object | Integration |
| `SEC-STOR-02` | Upload JPEG with GPS EXIF metadata | Processed image in `public-media/` contains zero EXIF GPS tags | Integration |
| `SEC-STOR-03` | Upload MP4 containing malicious HLS external URL (`http://169.254.169.254/...`) | FFmpeg `-protocol_whitelist file,pipe` blocks SSRF and fails safely | Integration |
| `SEC-MOB-01` | Static scan of APK/IPA & JS bundle (`gitleaks` + `strings`) | Zero gateway secrets, zero admin passwords, tokens strictly in `expo-secure-store` | CI / Pre-Release |
| `SEC-MOB-02` | Android/iOS launch with UMP consent declined / iOS ATT denied | Zero personalized AdRequests fired (`requestNonPersonalizedAdsOnly: true` or blocked) | Manual QA (Dev Build) |
