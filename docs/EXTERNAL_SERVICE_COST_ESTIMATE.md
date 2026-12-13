# Zoomle Fly — External Service & Infrastructure Cost Estimate

**Document Status**: Phase 1 Engineering Specification (2026 Verified Pricing)  
**Currency Note**: Infrastructure & cloud SaaS costs are modeled in **USD (`$`)**; Nepal gateway fees include **NPR** equivalents. All operational cloud/API accounts are **Client-owned** and billed directly to the client, separate from the ₹3,80,000 Patkar Infotech development fee.

---

## 1. One-Time vs. Recurring Fee Separation

### 1.1 One-Time / Year-1 Store & Merchant Fees

| Item | Cost | Payer | Notes |
| :--- | :--- | :--- | :--- |
| **Google Play Console Registration** | **$25** (one-time) | **Developer-borne** (included in ₹3,80,000 quote) | Client-owned Google account |
| **Apple Developer Program (Year 1)** | **$99 / yr** (Year 1 included) | **Developer-borne Yr 1** (included in ₹3,80,000 quote) | Client-owned Apple ID; Year 2+ renewal ($99/yr) is Client-borne |
| **India Razorpay Onboarding** | **$0** setup / AMC | Client | 2.0% domestic MDR + 18% GST on fee |
| **Nepal Khalti Merchant Onboarding** | ~NPR 0–15,000 setup (varies by plan) | Client | ~1.5–2.0% TDR + annual AMC if applicable |
| **Nepal eSewa Merchant Onboarding** | **NPR 20,000–25,000** (~$150–$190 one-time) | Client | ~1–3% TDR + annual AMC (~NPR 10k–15k/yr) |
| **Domain (`zoomlefly.com`)** | ~$12–$18 / yr | Client | DNS hosted via Cloudflare (Free plan) |

---

## 2. Verified 2026 Unit Pricing Baseline

| Service | Verified 2026 Pricing |
| :--- | :--- |
| **Cloudflare R2** | Storage `$0.015/GB-mo` (10 GB free), Egress `$0`, Class A writes `$4.50/M`, Class B reads `$0.36/M` |
| **Cloudflare Stream** | Storage `$5.00 / 1,000 min/mo`, Delivery `$1.00 / 1,000 min delivered`, Ingress/Transcode `$0` |
| **Neon Postgres** | Free tier (`100 CU-hr`, `1 GB`); Paid Compute `$0.106/CU-hr`, Storage `$0.35/GB-mo`, Egress `$0.10/GB` after allowance |
| **Upstash Redis** | Pay-as-you-go `$0.20 / 100k commands`, or Fixed Pro `$10+/mo` |
| **Vercel Pro** | `$20 / seat / mo` (includes `$20` usage credit, `1 TB` Fast Data Transfer, `10M` edge requests) |
| **Backend / Worker Compute** | Docker VPS / Railway / Fly / Render (`2 vCPU / 4 GB` ~$20–$40/mo; scaled clusters ~$80–$300/mo) |
| **LLM (Dalle AI)** | **Gemini Flash-Lite**: `~$0.25–$0.30` in / `$1.50–$2.50` out per 1M tokens; **Gemini Flash**: `~$0.75–$1.50` in / `$3.75–$7.50` out per 1M tokens; **OpenAI Economy**: `~$0.10` in / `$0.50` out per 1M tokens |
| **SMS OTPs (India/Nepal)** | India DLT `~$0.0025/SMS`; Nepal `~$0.008–$0.015/SMS` |

---

## 3. Traffic & Usage Assumptions Across Scale Tiers

| Metric | **1,000 Users** (Launch) | **10,000 Users** (Early Growth) | **50,000 Users** (Scale) | **100,000 Users** (High Scale) |
| :--- | :---: | :---: | :---: | :---: |
| **DAU (20% of Registered)** | 200 | 2,000 | 10,000 | 20,000 |
| **Peak Concurrent Users** | 25 | 250 | 1,200 | 2,500 |
| **New Video Uploaded / mo** | 300 min (5 hr) | 3,000 min (50 hr) | 15,000 min (250 hr) | 30,000 min (500 hr) |
| **Cumulative Video Stored** | 600 min | 6,000 min | 30,000 min | 60,000 min |
| **Video Watch Minutes / mo** | 15,000 min | 150,000 min | 900,000 min | 1,800,000 min |
| **Images/Static Storage (R2)** | 15 GB | 120 GB | 600 GB | 1,200 GB (1.2 TB) |
| **R2 Reads (Class B) / mo** | 2M | 25M | 150M | 320M |
| **Postgres Storage** | 2 GB | 15 GB | 65 GB | 140 GB |
| **Postgres Compute (CU-hr/mo)** | 180 CU-hr | 720 CU-hr (1 CU 24/7) | 2,160 CU-hr (3 CU avg) | 4,320 CU-hr (6 CU avg) |
| **Redis Commands / mo** | 5M | 60M | 350M | 750M |
| **Dalle AI Queries / mo** | 4,000 | 45,000 | 250,000 | 500,000 |
| **AI Tokens (avg 600 in / 400 out)** | 2.4M in / 1.6M out | 27M in / 18M out | 150M in / 100M out | 300M in / 200M out |
| **SMS OTPs / mo** | 600 | 4,000 | 18,000 | 35,000 |

---

## 4. Monthly Recurring Cost Projections

### Option A — Recommended Cost-Optimized Architecture (R2 + Self-Hosted FFmpeg `media-worker`)
*(HLS video segments stored on Cloudflare R2 at $0.015/GB-mo and $0 egress; 1080p/720p/360p ≈ ~20 MB/min combined).*

| Line Item | **1k Users** | **10k Users** | **50k Users** | **100k Users** |
| :--- | ---: | ---: | ---: | ---: |
| **Vercel Pro (3 Next.js apps, 1 seat)** | $20.00 | $20.00 | $45.00 *(extra transfer)* | $85.00 *(extra transfer)* |
| **Backend API + Socket.IO + Workers** | $24.00 *(1x 2vCPU/4GB)* | $60.00 *(API + Worker)* | $180.00 *(Cluster + FFmpeg)* | $360.00 *(Auto-scaled)* |
| **Neon Postgres (Compute + Storage)** | $19.80 | $81.60 | $252.00 | $507.00 |
| **Upstash Redis** | $10.00 *(Fixed/Pro)* | $25.00 *(Pro)* | $75.00 *(Pro/Scale)* | $150.00 *(Dedicated)* |
| **Cloudflare R2 (Images + HLS + Ops)** | $1.20 | $13.00 | $75.00 | $155.00 |
| **Dalle AI (Gemini Flash-Lite)** | $3.80 | $42.75 | $237.50 | $475.00 |
| **SMS OTPs + Transactional Email** | $5.00 | $30.00 | $125.00 | $230.00 |
| **Monitoring / Sentry / Backups** | $0.00 *(Free tiers)* | $26.00 | $65.00 | $120.00 |
| **Total Monthly (Option A — R2 + FFmpeg)** | **~$83.80 / mo** | **~$298.35 / mo** | **~$1,054.50 / mo** | **~$2,082.00 / mo** |

### Option B — Managed Video Architecture (Cloudflare Stream instead of FFmpeg Worker)
*(Replaces FFmpeg worker scaling with Cloudflare Stream `$5/1k min stored + $1/1k min delivered`; zero transcode ops).*

| Line Item Delta vs. Option A | **1k Users** | **10k Users** | **50k Users** | **100k Users** |
| :--- | ---: | ---: | ---: | ---: |
| **Cloudflare Stream (Storage + Delivery)** | $18.00 | $180.00 | $1,050.00 | $2,100.00 |
| **Saved FFmpeg Worker Compute** | -$0.00 | -$15.00 | -$60.00 | -$120.00 |
| **Total Monthly (Option B — CF Stream)** | **~$101.80 / mo** | **~$463.35 / mo** | **~$2,044.50 / mo** | **~$4,062.00 / mo** |

---

## 5. LLM Provider Sensitivity (Dalle AI at 10k vs. 100k Users)

| LLM Tier | Token Pricing (per 1M) | **10k Users (27M in / 18M out)** | **100k Users (300M in / 200M out)** |
| :--- | :--- | ---: | ---: |
| **OpenAI Economy** | $0.10 in / $0.50 out | **$11.70 / mo** | **$130.00 / mo** |
| **Gemini Flash-Lite** | $0.25–0.30 in / $1.50–2.50 out | **$33.75–$53.10 / mo** | **$375.00–$590.00 / mo** |
| **Gemini Flash** | $0.75–1.50 in / $3.75–7.50 out | **$87.75–$175.50 / mo** | **$975.00–$1,950.00 / mo** |

> **Recommendation**: Default Dalle AI to **Gemini Flash-Lite** (or **OpenAI Economy** as secondary fallback) with strict daily free-tier caps (e.g., 10 prompts/day Free, 100 prompts/day Premium) and prompt/response length limits (`max_output_tokens <= 600`) to keep AI costs predictable at scale.

---

## 6. Transaction Fees (Pass-Through / Variable on Revenue)

- **Razorpay (India INR)**: 2.0% + 18% GST on fee (= **2.36%** effective) on domestic UPI/cards/netbanking.
- **Khalti / eSewa (Nepal NPR)**: **1.5% – 3.0%** TDR depending on merchant tier.
- **Google Play Billing / Apple App Store IAP**: 15% (Small Business Program `< $1M/yr` — requires enrollment) or 30% standard commission on mobile subscription sales.
- **Google AdMob**: Platform revenue share already netted out in AdMob Reporting API payouts (100% of reported AdMob earnings belong to client).

---

## 7. Optimization Recommendations for Launch

1. Start on **Option A (Cloudflare R2 + isolated FFmpeg `media-worker`)** if video volume is moderate; switch to **Cloudflare Stream** only if video upload spikes exceed single-worker throughput and zero-ops transcoding is prioritized.
2. Cache hot home feeds, story rings, and AdMob config in Redis (`Upstash`) to minimize Neon Postgres CU-hr consumption.
3. Use `gemini-flash-lite` / OpenAI Economy with response caching for common platform help queries in Dalle.
