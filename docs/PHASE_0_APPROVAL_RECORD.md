# Zoomle Fly — Phase 0 Approval Record & Baseline Lock

**Document Status**: Formally Recorded & Approved  
**Approval Date**: 2026-12-13  
**Project**: Zoomle Fly — Social Media, Digital Ecosystem & Advertisement Monetization Platform  
**Client**: Mr. Lokesh Rawal  
**Vendor / Engineering Lead**: Patkar Infotech  

---

## 1. Formal Phase 0 Audit Approval

Phase 0 Workspace, Commercial Scope, Repository, and Environment Audit (`docs/reference/PHASE_0_AUDIT.md`) is formally **APPROVED** as the governing execution baseline for Phase 1 documentation and Phase 2+ engineering delivery.

### Governing Precedence & Scope Lock
1. **Primary Commercial Scope (`Rank 1`)**: `Zoomle_Fly_Revised_Quotation_Patkar_Infotech.pdf` (10 December 2026, 26 pages)
   - **Approved Contract Value**: **₹3,80,000** (revised down from ₹5,00,000 Package 6; ₹1,20,000 client savings / 24% reduction).
   - **Delivery Window & Support**: **80–110 days** target execution + **90 days** post-launch bug-fix support.
   - **Requirement Points**: **~187 requirement points** (156 retained features including Section 14A Puzzles, Tasks & Quiz Challenges at no extra cost + 31 Google AdMob & Rewarded Ad-Free Reels requirements).
   - **Store Fees Included**: Developer-borne **$25 Google Play Console** one-time registration fee and **$99 Year-1 Apple Developer Program** fee (both provisioned on **client-owned** developer accounts).
   - **Explicitly Excluded Modules**: Group messaging, audio/video calling, group conferencing, dedicated creator profiles & creator analytics/monetization (`CR01–CR04`), local business directory/service marketplace/discovery, automated ad budgeting/scheduling/RTB/programmatic advertising, additional external ad networks, Google AdSense website integration, AI image generation, voice-based AI assistant, custom AI model training, live streaming classes, advanced examination engines, automatic UGC translation, and internal transferable cash wallets/withdrawals.
2. **Engineering Blueprint (`Rank 2`)**: Master Development Specification (Sections 5–97; summarized in `docs/reference/MASTER_SPECIFICATION.md`).
3. **UI Design Authority (`Rank 2B`)**: Google Stitch Project `Zoomle Fly Social App` (`projects/7090709111570468803`), subject to Rank 1 scope exclusions.

---

## 2. Retained Workspace & Multi-Repository Baseline

- **Retained Parent Workspace Path**: `/Users/ayush/Documents/Zoomlefly`
  - *Decision*: Retained without hyphenation (Master Spec Section 5 proposed `~/Documents/Zoomle-Fly`) to preserve active IDE workspace bindings and prevent path disruption.
  - *Parent Git Check*: No `.git` directory exists at `/Users/ayush/Documents/Zoomlefly` (verified compliant).
  - *Reference Assets*: Stored under `/Users/ayush/Documents/Zoomlefly/docs/reference/` (`PHASE_0_AUDIT.md`, `MASTER_SPECIFICATION.md`, `README.md`, `architecture-overview.png`, `repository-structure.png`, and official Zoomle Fly vector/PNG logos).

### Three Independent Repositories

| Repository | Local Path | GitHub Remote | Phase 0 Observed State | Role in Platform |
| :--- | :--- | :--- | :--- | :--- |
| **1. Backend** | `/Users/ayush/Documents/Zoomlefly/Zoomle-Fly-Backend` | `https://github.com/Ayushgautam16/Zoomle-Fly-Backend.git` | `main` (empty at audit; houses Phase 1 `docs/` suite) | NestJS Modular Monolith API, Socket.IO, BullMQ Workers, FFmpeg `media-worker`, Prisma/Postgres, Infra, Canonical Docs & OpenAPI |
| **2. Web** | `/Users/ayush/Documents/Zoomlefly/Zoomle-Fly-Web` | `https://github.com/Ayushgautam16/Zoomle-Fly-Web.git` | `main` (`e4bf465 Initial commit` — `LICENSE`, `README.md`) | Monorepo housing 3 isolated Next.js v16 apps (`customer-web`, `super-admin`, `advertiser-dashboard`) + shared `packages/*` |
| **3. Mobile** | `/Users/ayush/Documents/Zoomlefly/Zoomle-Fly-Mobile` | `https://github.com/Ayushgautam16/Zoomle-Fly-Mobile.git` | `main` (empty at audit) | Expo SDK 58 (`React Native 0.88.x`, New Architecture) Android & iOS application (`expo-dev-client`, AdMob, `expo-iap`) |

---

## 3. Stitch UI Project Baseline (`7090709111570468803`)

- **Stitch Project**: `Zoomle Fly Social App` (`projects/7090709111570468803`)
- **Dual-Theme Design Systems**:
  - **Light Theme (`Zoomle Fly`)**: `assets/7e0951fb5e4b4fa39e75e25e09220523` (`#F6F8FB` canvas, `#FFFFFF` surface, `#1756D1` primary, `#111827`/`#526175` text, `#E3E8EF` hairline).
  - **Dark Theme (`Zoomle Fly Dark`)**: `assets/40e1a9d8dd704512ad43eb1cfca99903` (`#0F1419` canvas, `#161D26` surface, `#1E2733` elevated, `#3B82F6` primary, `#F7F9FC`/`#94A3B8` text, `#273244` hairline).
- **Mandatory Visual & Localization Directives**:
  - Dual Light + Dark theme parity implemented from day one across all Web and Mobile surfaces.
  - Typography: `Inter` + `Noto Sans Devanagari` (for English `en`, Hindi `hi`, and Nepali `ne` UI copy; zero automatic UGC translation).
  - Strict geometric discipline: `4px` spacing grid, `48px` minimum touch target, `0px` corner radius on all media containers, zero gradients, zero glassmorphism, zero fake verified badges.
- **Screen Disposition**:
  - 67 original Stitch UI screens + 4 brand/photo assets (71 total entries), of which 8 screens (`CR01–CR04` Light & Dark) are **explicitly excluded** as out-of-scope creator monetization/withdrawal screens.
  - Phase 1 gap screens (`SUB01`, `AI01`, `PZ01`, `E02`, `P03`, `L03`, `ST01`, `W02`, `ADV01`, `ADM01`, `ADM02`) generated in Stitch project `7090709111570468803` and cataloged in `UI_DESIGN_SYSTEM_AND_SCREEN_INVENTORY.md`.

---

## 4. Local macOS Tooling Audit & Mandatory Remediation Notes

**Audited Host**: `macOS 27.2.1 arm64` (Apple Silicon)

### 4.1 Observed Present Tools
| Tool | Observed Version | Status | Notes |
| :--- | :--- | :--- | :--- |
| `git` | `2.54.0` | Ready | Enforce `gitleaks` pre-commit hooks before Phase 2 commits |
| `node` | `v26.10.0` | Ready | Active LTS baseline; pin `26.10.0` via `.nvmrc` / `engines` across all 3 repos |
| `npm` | `11.19.1` | Ready | Available for global `eas-cli` bootstrap |
| `docker` | `29.9.1` | Ready | Used for `postgres:16-alpine`, `redis:7-alpine`, `minio`, `mailpit` |
| `python3` | `3.9.6` | Ready | Utility scripting support |

### 4.2 Missing Tools & Required Phase 2 Remediation Steps
No application code or mobile native builds may proceed to Phase 2/Phase 18 until the following host remediation actions are executed (detailed commands in `ENVIRONMENT_SETUP.md`):

1. **Package Manager (`pnpm` v10)**: Enable Corepack (`corepack enable && corepack prepare pnpm@10 --activate`) — required for all three monorepo/workspace setups.
2. **JDK 17 (`temurin@17`) + Android Studio SDK**: `java` and `javac` are currently absent. Install Eclipse Temurin JDK 17 (`brew install --cask temurin@17`), set `JAVA_HOME` and `ANDROID_HOME`, and install Android SDK Platform 36, Build-Tools `36.0.0`, NDK, and `arm64-v8a` emulator — **blocks local Android Gradle / `expo-dev-client` builds**.
3. **Full Xcode + iOS Simulator Runtime**: Currently only CommandLineTools are installed (`xcodebuild` fails). Install full **Xcode** from the Mac App Store, switch developer dir (`sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`), accept license, and run `xcodebuild -downloadPlatform iOS` — **blocks iOS native builds and Simulator QA**.
4. **CocoaPods (`pod`)**: Install via `brew install cocoapods` after full Xcode setup — **blocks iOS native module linking (`react-native-google-mobile-ads`, `expo-iap`)**.
5. **Watchman, FFmpeg, Gitleaks, GitHub CLI (`gh`)**: Install via `brew install watchman ffmpeg gitleaks gh` — required for Metro stability, local `media-worker` HLS testing, pre-commit secret scanning, and PR automation.
6. **EAS CLI**: Install via `npm install -g eas-cli` and authenticate (`eas login`) for cloud/dev-client Android & iOS builds.

---

## 5. Gate Sign-Off

- **Phase 0**: Completed & Approved (2026-12-13).
- **Phase 1**: Documentation suite authored in `Zoomle-Fly-Backend/docs/`, `Zoomle-Fly-Web/docs/`, and `Zoomle-Fly-Mobile/docs/`.
- **Next Gate**: Phase 1 Documentation Review & Sign-Off (`NEXT_STEPS.md`) prior to Phase 2 infrastructure & repository scaffolding.
