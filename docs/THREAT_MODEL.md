# Threat Model (STRIDE + Abuse Case Analysis)

> **Status**: Phase 1 Architecture & Specification  
> **Methodology**: STRIDE + OWASP ASVS / MASVS Threat Analysis tailored to Zoomle Fly  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`

---

## 1. System Trust Boundaries

1. **TB1 (Untrusted Clients -> API Edge)**: Mobile (`Android`/`iOS`), Customer Web, Advertiser Dashboard, Super Admin -> HTTPS Reverse Proxy / NestJS API.
2. **TB2 (Third-Party Callbacks -> Webhook Listeners)**: Razorpay, Cashfree, eSewa, Khalti, Google Play Pub/Sub, Apple ASSN v2, Google AdMob SSV -> `/api/v1/webhooks/*` and `/api/v1/ads/admob/ssv/callback`.
3. **TB3 (API -> Internal Data & Queues)**: NestJS API <-> PostgreSQL 16, Redis 7, BullMQ Workers (`worker`, `media-worker`), S3/R2 Object Storage.
4. **TB4 (Worker -> External Egress)**: `media-worker` processing untrusted user video/image bytes; `worker` calling OpenAI/LLM (Dalle AI), AdMob API, Play/App Store APIs.

---

## 2. STRIDE Threat Matrix & Mitigations

### 2.1 Spoofing (`S`)
| Threat | Target | Mitigation |
|---|---|---|
| Forged AdMob SSV callback claiming fake rewarded ad completion | `/api/v1/ads/admob/ssv/callback` | Verify ECDSA P-256 SHA-256 signature against `https://www.gstatic.com/admob/reward/verifier-keys.json` (<=24h cache) over exact raw query substring before `&signature=` + `transaction_id` uniqueness. |
| Forged eSewa/Khalti/Razorpay/Cashfree payment callback | Payment verification & webhooks | Verify HMAC-SHA256 (`crypto.timingSafeEqual`) + mandatory server-to-server status lookup (`eSewa status` / `Khalti lookup` / `Razorpay/Cashfree` order fetch). |
| Cross-app session reuse (e.g., Customer Web user hitting Super Admin API) | All Web & Admin endpoints | Separate subdomains, cookie names, JWT `aud` claim validation, and MFA required for `zoomlefly-admin`. |
| User impersonation on Socket.IO 1-to-1 chat | Socket.IO gateway | Authenticate socket handshake with signed JWT (`aud`), verify user participates in `conversation_id` on every room join/message emit. |

### 2.2 Tampering (`T`)
| Threat | Target | Mitigation |
|---|---|---|
| Modifying subscription price or custom ad invoice amount in client request | `POST /api/v1/payments/*/orders` | Server resolves authoritative price from `subscription_plans` or `custom_ad_invoices`; client-sent amounts rejected. |
| Manipulating mobile device clock to extend Ad-Free Reels timer | `Zoomle-Fly-Mobile` Reels timer | Entitlement expiry enforced server-side (`expires_at > now()`); client syncs `serverTime` offset and validates on feed/reels API calls. |
| Tampering with custom ad impression/click counts | `/api/v1/ads/custom/*` | Short-lived HMAC-signed `deliveryToken`, Redis nonce deduplication, per-user/IP hourly caps. |
| Malicious media upload (`polyglot` MP4/image exploiting FFmpeg or XSS via SVG) | S3/R2 + `media-worker` | Disallow `image/svg+xml` in UGC uploads; magic-byte sniff; process inside isolated `media-worker` container with non-root user, seccomp/no-new-privileges, memory/CPU limits, and strict timeout. |

### 2.3 Repudiation (`R`)
| Threat | Target | Mitigation |
|---|---|---|
| Admin denies approving a prohibited custom ad or issuing a refund | `apps/super-admin` | Append-only `audit_logs` capturing `actor_id`, `role`, `action`, `before_json`, `after_json`, `reason`, `ip_hash`, `correlation_id`. |
| User disputes payment or IAP revocation | `ledger_journals` & `payment_webhook_events` | Immutable double-entry ledger + retained cryptographic webhook/JWS evidence hashes. |

### 2.4 Information Disclosure (`I`)
| Threat | Target | Mitigation |
|---|---|---|
| IDOR exposing another user's private 1-to-1 chat messages or Messaging Lock status | `/api/v1/messages/*` | Mandatory `conversation_participants` membership check on every message query, media download presigned URL, and search endpoint. |
| IDOR exposing another advertiser's unpublished creatives or invoices | `/api/v1/advertiser/*` | Every query scoped by `advertiser_id = session.advertiserAccountId`. |
| Private media URL leaked via public S3 bucket | Object Storage | Bucket is **private**; private chat attachments & course videos use short-lived presigned GET URLs (`<= 5–15 min`) or signed CDN cookies only after authorization check. |
| EXIF/GPS coordinates leaked in user-uploaded photos | Feed/Profile/Ad images | `media-worker` strips all EXIF/IPTC/XMP metadata during image normalization before publishing to served media bucket prefix. |
| Dalle AI prompt injection leaking system prompts or other users' data | Dalle AI Assistant | Dalle AI operates strictly on stateless/user-scoped conversation context with zero database tool access to other users' tables and strict output sanitization. |

### 2.5 Denial of Service (`D`)
| Threat | Target | Mitigation |
|---|---|---|
| Cache-busting DoS via fake `key_id` on AdMob SSV endpoint | `/api/v1/ads/admob/ssv/callback` | Rate-limit unknown-`key_id` upstream fetches to `gstatic.com` (max 1 refresh / 60s) + edge IP rate limiting. |
| Oversized video upload / FFmpeg zip-bomb exhausting worker | `media-worker` | Enforce S3 presigned POST `content-length-range` policy, `ffprobe` stream/duration/resolution limits before transcode, isolated container `ulimit` and job timeout. |
| Event capacity race condition (overbooking limited events) | `/api/v1/events/:id/register` | Atomic PostgreSQL conditional update / `SELECT ... FOR UPDATE` on `events` row checking `registered_count < capacity`. |
| Quiz / Puzzle brute-force & Dalle AI token exhaustion | Challenges & Dalle AI | Redis per-user rate limits, daily Dalle token/message quotas, and single-attempt / cooldown enforcement on quiz submissions. |

### 2.6 Elevation of Privilege (`E`)
| Threat | Target | Mitigation |
|---|---|---|
| Mass assignment (`role: 'SUPER_ADMIN'`) on registration/profile update | `/api/v1/auth/*`, `/api/v1/users/me` | Strict DTO validation (`whitelist: true, forbidNonWhitelisted: true`) + explicit field mapping. |
| SSRF via Advertiser destination URL or profile webhook/avatar URL | `media-worker` / URL previewer | Block RFC 1918, loopback (`127.0.0.0/8`, `::1`), link-local (`169.254.169.254` cloud metadata!), and non-HTTPS schemes; resolve DNS and validate IP before outbound fetch. |
| Community moderator banning platform users globally | Community endpoints | Community roles (`COMMUNITY_MODERATOR`) mutate only `community_members` / `community_posts` within their `community_id`, never global `users.status`. |
