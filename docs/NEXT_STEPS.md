# Zoomle Fly — Next Steps (Phase 1 Review & Phase 2 Entry Checklist)

**Current Gate**: **Phase 1 → Phase 2 Approval Gate**  
**Rule**: No application code, framework scaffolding, or Phase 2 execution begins until all Phase 1 review items below are approved.

---

## 1. Exact Phase 1 Review Items (Client & Developer Sign-Off)

Please review and confirm each of the following items from the Phase 1 documentation suite:

| # | Decision / Confirmation Item | Proposed Baseline in Phase 1 Docs | Action Needed |
| :---: | :--- | :--- | :--- |
| **1** | **Scope Lock (~187 Points)** | Revised ₹3,80,000 scope: includes Puzzles/Tasks/Quizzes (14A), Dalle Text AI, EN/HI/NE, India & Nepal Gateways, Subscriptions + IAP, Custom Ads, Google AdMob + SSV. Excludes group chat, A/V calling, creator profiles/payouts (`CR01–CR04`), local business directory, RTB/AdSense, AI image/voice. | Confirm final scope lock |
| **2** | **Mobile Package / Bundle ID** | `com.zoomlefly.app` (Android & iOS) | Approve or provide alternate reverse-DNS ID |
| **3** | **Video Storage & Transcoding Mode** | **Option A**: Cloudflare R2 ($0 egress) + isolated FFmpeg `media-worker` (~$84/mo @ 1k users, ~$298/mo @ 10k users). Alternative **Option B**: Cloudflare Stream (~$102/mo @ 1k users, ~$463/mo @ 10k users). | Select Option A or Option B |
| **4** | **Dalle AI Default Provider** | **Gemini Flash-Lite** (primary) / **OpenAI Economy** (fallback) with daily Free vs. Premium prompt caps | Approve provider & tier caps |
| **5** | **Rewarded Ad-Free Reels Tiers** | Proposed default: `2 ads → 10 min`, `3 ads → 20 min`, `5 ads → 30 min` (Admin-editable post-launch) | Confirm launch defaults |
| **6** | **Stitch UI Remapping & Dual Themes** | Build Light + Dark themes from Stitch `7090709111570468803` (88 mapped items); archive `CR01–CR04` out-of-scope; finalize remaining missing screens (`MISSING_SCREEN_INVENTORY.md`) | Approve Stitch parity baseline |
| **7** | **Client Account Provisioning Lead Times** | Start KYC early for **Nepal eSewa/Khalti** (1–3 wk lead time), **India Razorpay**, **Google Play Console** ($25), **Apple Developer** ($99 Yr-1), **AdMob**, **Cloudflare**, **Neon**, **Upstash**, **Vercel** | Client initiates account creation |
| **8** | **Workspace Folder Naming** | Keep `/Users/ayush/Documents/Zoomlefly` as-is (avoid breaking IDE workspace) vs. renaming to `Zoomle-Fly` | Confirm keep as-is |

---

## 2. Phase 2 Entry Checklist (Execute Immediately After Approval)

Once Phase 1 is approved, perform these exact steps to enter **Phase 2 (Monorepo & Infrastructure Bootstrap)**:

### A. Local Machine Setup (`macOS arm64`)
1. [ ] Install `pnpm` (`corepack enable && corepack prepare pnpm@10 --activate`)
2. [ ] Install `JDK 17` (`brew install --cask temurin@17`) + configure `JAVA_HOME` & `ANDROID_HOME`
3. [ ] Install full **Xcode** from Mac App Store + run `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` + `xcodebuild -downloadPlatform iOS`
4. [ ] Install **CocoaPods** (`brew install cocoapods`)
5. [ ] Install **Watchman**, **FFmpeg**, **Gitleaks**, **GitHub CLI** (`brew install watchman ffmpeg gitleaks gh`)
6. [ ] Install **EAS CLI** (`npm install -g eas-cli`) and authenticate (`eas login`)

### B. Repository & Infrastructure Bootstrap
1. [ ] Scaffold `Zoomle-Fly-Backend` (`apps/{api,worker,media-worker}`, `packages/{database,contracts,security,config,logger,providers}`, `infrastructure/docker`)
2. [ ] Start local Docker stack (`postgres:16-alpine`, `redis:7-alpine`, `minio`, `mailpit`) and apply initial Prisma migration
3. [ ] Scaffold `Zoomle-Fly-Web` (`apps/{customer-web,super-admin,advertiser-dashboard}`, `packages/{ui,api-client,config,localization,types}`) with Light + Dark Stitch design tokens
4. [ ] Scaffold `Zoomle-Fly-Mobile` (`Expo SDK 58`, `RN 0.88.x`, `React 19.3.0`, New Architecture, `expo-dev-client`, Light + Dark tokens)
5. [ ] Enable GitHub Actions CI + `gitleaks` pre-commit hooks on all 3 repositories
6. [ ] Pass **Phase 2 Exit Gate** (Docker healthy, CI green, Light + Dark token preview verified) before moving to Phase 3 (Identity & Auth).
