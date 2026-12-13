# Zoomle Fly — Media & Video Provider Comparison

> **Document Status**: Phase 1 Engineering & Cost Analysis  
> **Scope Alignment**: Revised ₹3,80,000 Quotation — Stories (<= 30s), Reels (<= 90s), Long Videos (<= 60m), LMS Course Videos, and Image Assets  
> **Baseline Traffic Alignment**: Matches `EXTERNAL_SERVICE_COST_ESTIMATE.md` scale tiers (`1k`, `10k`, `50k`, `100k` users).

---

## 1. Providers Evaluated

1. **AWS S3 + CloudFront** *(with AWS Elemental MediaConvert or self-hosted EC2 FFmpeg)*
2. **Cloudflare R2 + Self-Managed FFmpeg (`apps/media-worker`) + Cloudflare CDN** *(Option A — Recommended Launch Default)*
3. **Cloudflare Stream** *(Option B — Managed Video Alternative, plus R2 for still images/PDFs)*
4. **Mux Video** *(Managed Developer Video API, plus R2/S3 for still images/PDFs)*

---

## 2. Traffic & Bitrate Modeling Assumptions

Consistent with `EXTERNAL_SERVICE_COST_ESTIMATE.md` Section 3:

| Metric | **1k Users** | **10k Users** | **50k Users** | **100k Users** |
| :--- | ---: | ---: | ---: | ---: |
| **New Video Uploaded / mo** | 300 min | 3,000 min | 15,000 min | 30,000 min |
| **Cumulative Video Stored** | 600 min | 6,000 min | 30,000 min | 60,000 min |
| **Video Watch Minutes / mo** | 15,000 min | 150,000 min | 900,000 min | 1,800,000 min |
| **Images / Static Storage** | 15 GB | 120 GB | 600 GB | 1,200 GB |
| **R2 / S3 Class B Reads / mo** | 2M | 25M | 150M | 320M |

**Derived Storage & Bandwidth Equivalents** (for byte-metered S3/R2/CloudFront comparisons):
- **HLS Ladder Storage Footprint**: `~20 MB / stored minute` combined across `360p / 480p / 720p / 1080p` renditions + poster + raw archive (`600 min = 12 GB`, `6,000 min = 120 GB`, `30,000 min = 600 GB`, `60,000 min = 1,200 GB`).
- **Blended ABR Delivery Bitrate**: `~1.5 Mbps` weighted across mobile Reels/Feed (`480p`/`720p`) and desktop/Wi-Fi (`1080p`) ≈ **`11.25 MB / watched minute`** (or `~0.011 GB/min`):
  - `1k`: `15,000 * 11.25 MB ≈ 169 GB/mo` video egress (+ `~30 GB` images ≈ **`~200 GB/mo`**)
  - `10k`: `150,000 * 11.25 MB ≈ 1,688 GB/mo` video egress (+ `~300 GB` images ≈ **`~2.0 TB/mo`**)
  - `50k`: `900,000 * 11.25 MB ≈ 10,125 GB/mo` video egress (+ `~1.8 TB` images ≈ **`~11.9 TB/mo`**)
  - `100k`: `1,800,000 * 11.25 MB ≈ 20,250 GB/mo` video egress (+ `~3.8 TB` images ≈ **`~24.0 TB/mo`**)

---

## 3. Monthly Cost Comparison (`1k / 10k / 50k / 100k` Users)

### 3.1 Unit Pricing Reference (2026 Verified Baseline)

| Provider | Storage | Encoding / Transcoding | Delivery / Egress |
| :--- | :--- | :--- | :--- |
| **AWS S3 + CloudFront** | S3 Standard `$0.023–$0.025/GB-mo` (Mumbai) | MediaConvert `~$0.015/min` (HD/multi-rendition) or self-hosted EC2 FFmpeg (`$15–$120/mo`) | CloudFront India/APAC egress `$0.085–$0.109/GB` (1 TB free/mo; ~$0.085/GB blended at scale) |
| **Cloudflare R2 + FFmpeg (`Option A`)** | R2 `$0.015/GB-mo` (10 GB free) | Isolated `apps/media-worker` VPS/Container (`$0` incremental at 1k -> `~$120/mo` dedicated at 100k) | **`$0.00/GB` Egress** + Class B reads `$0.36 / 1M` (cached heavily by Cloudflare CDN) |
| **Cloudflare Stream (`Option B`)** | `$5.00 / 1,000 min stored/mo` (+ R2 for images) | **`$0.00`** (included in storage rate) | **`$1.00 / 1,000 min delivered`** |
| **Mux Video** | `~$0.003–$0.004 / min stored/mo` (after free tier) | `~$0.015–$0.040 / min ingested` (HD/ABR) | `~$0.00096–$0.0012 / min delivered` (plus R2/S3 for still images) |

### 3.2 Projected Monthly Media Cost (Video + Images Combined)

| Architecture | **1k Users** | **10k Users** | **50k Users** | **100k Users** |
| :--- | ---: | ---: | ---: | ---: |
| **1. Cloudflare R2 + Self-Managed FFmpeg + CDN (`Option A` — Default)** | **`~$1.20` (R2+Ops) + `$0` ded. FFmpeg = `~$1.20/mo`** *(shares base worker)* | **`$13.00` (R2) + `$15.00` (FFmpeg slice) = `~$28.00/mo`** | **`$75.00` (R2) + `$60.00` (FFmpeg worker) = `~$135.00/mo`** | **`$155.00` (R2) + `$120.00` (FFmpeg workers) = `~$275.00/mo`** |
| **2. Cloudflare Stream (`Option B`) + R2 for Images** | `$18.00` (Stream) + `$0.50` (R2 img) = **`~$18.50/mo`** | `$180.00` (Stream) + `$3.00` (R2 img) = **`~$183.00/mo`** | `$1,050.00` (Stream) + `$15.00` (R2 img) = **`~$1,065.00/mo`** | `$2,100.00` (Stream) + `$30.00` (R2 img) = **`~$2,130.00/mo`** |
| **3. AWS S3 + CloudFront (with self-hosted FFmpeg)** | `~$1.00` (S3) + `$0` (CF 1TB free) = **`~$1.00–$10/mo`** | `~$6` (S3) + `~$90` (CF India egress) + `$15` (FFmpeg) = **`~$111.00/mo`** | `~$30` (S3) + `~$930` (CF India egress) + `$60` (FFmpeg) = **`~$1,020.00/mo`** | `~$60` (S3) + `~$1,950` (CF India egress) + `$120` (FFmpeg) = **`~$2,130.00/mo`** |
| **4. Mux Video + R2 for Images** | `~$9` (ingest/store) + `$15` (delivery) + `$0.50` = **`~$24.50/mo`** | `~$85` (ingest/store) + `~$150` (delivery) + `$3` = **`~$238.00/mo`** | `~$420` (ingest/store) + `~$900` (delivery) + `$15` = **`~$1,335.00/mo`** | `~$840` (ingest/store) + `~$1,800` (delivery) + `$30` = **`~$2,670.00/mo`** |

*(Note: AWS S3 + CloudFront using AWS MediaConvert instead of self-hosted FFmpeg adds another `~$45/mo` at 10k, `~$225/mo` at 50k, and `~$450/mo` at 100k users. Notice how Cloudflare R2's `$0` egress eliminates the ~$1,950/mo India CloudFront bandwidth bill at 100k users!)*

---

## 4. Security Comparison: Signed HLS Manifests AND Private Segments

In Zoomle Fly, **Private Account posts/stories**, **1-to-1 Chat video attachments**, **Paid/Enrolled LMS Course videos**, and **Draft Custom Ad creatives** MUST NOT be leaked via guessable public URLs.

> **Critical Security Pitfall**: Signing *only* the master `.m3u8` playlist is **insufficient**. An attacker who downloads a signed `master.m3u8` once can inspect the relative/absolute `.ts` or `.m4s` segment URLs inside and scrape every segment directly if segments are stored in a public bucket. Both **manifests AND media segments** must require valid authorization.

| Security Dimension | **AWS S3 + CloudFront** | **Cloudflare R2 + FFmpeg + CDN (`Option A`)** | **Cloudflare Stream (`Option B`)** | **Mux Video** |
| :--- | :--- | :--- | :--- | :--- |
| **Signed Manifest + Private Segment Mechanism** | **CloudFront Signed Cookies** (wildcard `Resource: https://media.zoomlefly.com/private/{mediaId}/*`) or Signed URLs with prefix policy | **Cloudflare Worker / Edge HMAC Token Validation** on path prefix `/private/{mediaId}/*` (validates `exp`, `mediaId`, `HMAC-SHA256` signature on **every** `.m3u8` and `.ts`/`.m4s` request before reading private R2 bucket; or short-lived token query passed down manifest paths by Worker) | **Signed RS256 JWT Playback Tokens** (`requireSignedURLs: true`); Cloudflare automatically signs both the manifest and every segment path internally | **Signed RS256 Playback JWTs** (`playback_policy: "signed"`); Mux CDN enforces JWT on both `.m3u8` and all `.ts`/`.m4s` segments |
| **Mobile Player Compatibility (`expo-video`)** | Signed Cookies can be finicky across Android `ExoPlayer` redirects; wildcard path token in query/header or CloudFront custom policy works reliably | Edge Worker verifying `?token=<hmac>` injected into playlist segment URLs OR path-prefix signed token `/private/{mediaId}/{hmac}/{exp}/master.m3u8` (cleanest for `AVPlayer` + `ExoPlayer` relative segment resolution!) | Native `.m3u8?token=<jwt>` works cleanly on both `AVPlayer` and `ExoPlayer` | Native `.m3u8?token=<jwt>` works cleanly on both `AVPlayer` and `ExoPlayer` |
| **Quarantine & Malware Sanitization** | Full control (`quarantine/` bucket -> `media-worker` magic bytes, `ffprobe`, `-protocol_whitelist file,pipe`, EXIF strip) | Full control (`quarantine/` bucket -> `media-worker` magic bytes, `ffprobe`, `-protocol_whitelist file,pipe`, EXIF strip) | Stream accepts direct TUS/upload URLs; less granular pre-FFmpeg byte inspection unless uploaded to R2 first | Mux ingests via URL; requires R2/S3 staging bucket for pre-ingest magic-byte inspection |
| **AES-128 / DRM Support** | Supports HLS AES-128 key delivery via authenticated API endpoint | Supports HLS AES-128 segment encryption with auth-gated key URI (`/api/v1/media/:id/hls-key`) | Signed URLs + domain restriction (enterprise DRM separate) | Signed JWT + optional DRM add-on (enterprise) |

> **Recommended Option A Private HLS Pattern**: Store private HLS outputs in `zf-media-private/{mediaId}/`. Serve via a lightweight Cloudflare Worker fronting R2 using **path-prefix HMAC signing** (`https://private-media.zoomlefly.com/v1/{exp}/{sig}/{mediaId}/master.m3u8`). Because HLS players resolve relative segment URLs (`720p/seg_001.ts`) against the base path `/v1/{exp}/{sig}/{mediaId}/`, the exact same cryptographic signature covers the master playlist, variant playlists, AND every `.ts`/`.m4s` segment without modifying playlist text per user!

---

## 5. Adaptive Bitrate (ABR), Operational Complexity & Regional Suitability

| Evaluation Axis | **AWS S3 + CloudFront** | **Cloudflare R2 + FFmpeg + CDN** | **Cloudflare Stream** | **Mux Video** |
| :--- | :--- | :--- | :--- | :--- |
| **Adaptive Bitrate (ABR) Control** | Full custom ladder control (`360p/480p/720p/1080p`, H.264 High/Main + AAC-LC, exact `2s`/`4s`/`6s` GOP alignment) | **Full custom ladder control** (identical FFmpeg control tuned for budget Android hardware decoders in India/Nepal) | Fixed Cloudflare Stream ABR ladder (auto-generated up to `1080p`; limited custom codec tuning) | Excellent JIT ABR & per-title encoding (optimizes bitrate per scene complexity) |
| **Operational Complexity** | **High** (IAM/OAC, CloudFront policies, MediaConvert/EC2 scaling, FFmpeg CVE patching if self-hosted) | **Medium** (must maintain `apps/media-worker` Docker image, BullMQ scaling, FFmpeg security patches; R2 + CDN is simple) | **Very Low** (zero FFmpeg servers, zero transcoding queues, simple webhook on ready) | **Very Low** (zero transcoding infra, best-in-class playback QoE telemetry) |
| **India & Nepal Network Suitability** | **Strong in India** (Mumbai, Delhi, Chennai, Bangalore, Hyderabad, Kolkata edge PoPs); good peering to Nepal via India transit | **Excellent across India & Nepal** (Cloudflare operates edge PoPs in Mumbai, Delhi, Chennai, Bangalore, Hyderabad, Kolkata, **and Kathmandu** with direct local ISP peering to WorldLink, NTC, Ncell, Jio, Airtel) | **Excellent across India & Nepal** (same Cloudflare global Anycast edge including Kathmandu PoP) | **Good** (multi-CDN routing via Fastly/Cloudflare/Akamai; higher cost per minute) |
| **Vendor Lock-In** | Low-Medium (standard S3 + CloudFront) | **Very Low** (standard S3 API + standard HLS `.m3u8`/`.ts` files portable anywhere) | Medium (re-encoding/export needed to leave Stream smoothly) | Medium-High (Mux asset IDs & playback IDs) |

---

## 6. Final Architectural Verdict

1. **Launch & Growth Default (1k–100k Users): Cloudflare R2 + Self-Managed FFmpeg (`apps/media-worker`) + Cloudflare CDN (`Option A`)**
   - Saves **`~$1,855–$1,980/mo` at 100k users** compared to Cloudflare Stream or AWS CloudFront egress, benefits directly from Cloudflare's **Kathmandu + Indian metro PoPs**, enforces strict **Quarantine -> Sanitized** security, and avoids vendor lock-in.
2. **Scale-Out Escape Hatch (`Option B`): Cloudflare Stream**
   - Kept behind `IVideoTranscoderProvider` if sudden UGC upload spikes outpace `media-worker` concurrency and zero-ops transcoding outweighs the `$1/1,000 min` delivery cost.
3. **Why Not AWS CloudFront or Mux as Primary**:
   - CloudFront's APAC/India egress (`~$0.085–$0.109/GB`) makes short-form Reels delivery expensive rapidly (`~$1,950/mo` at 100k users).
   - Mux provides premier QoE analytics and JIT encoding, but at `~$2,670/mo` for 100k users it exceeds the target cost envelope for a consumer social app in India/Nepal.
