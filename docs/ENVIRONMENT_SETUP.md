# Zoomle Fly — Local & CI Environment Setup Guide

**Document Status**: Phase 1 Engineering Specification  
**Verified Host Baseline (`PHASE_0_AUDIT.md`)**: `macOS 27.2.1 arm64` (Apple Silicon)

---

## 1. Local Mac Audit Summary (Actual Observed Tooling)

During Phase 0 audit on `/Users/ayush/Documents/Zoomlefly`, the following environment state was recorded:

| Tool | Audit Status | Observed Version / Gap | Required Action |
| :--- | :--- | :--- | :--- |
| **git** | Installed | `2.54.0` | Ready |
| **Node.js** | Installed | `v26.10.0` (Active LTS) | Ready (pin `26.10.0` via `.nvmrc` / `fnm`) |
| **npm** | Installed | `11.19.1` | Ready |
| **Docker** | Installed | `29.9.1` | Ready (ensure Docker Desktop daemon running) |
| **python3** | Installed | `3.9.6` | Ready for helper scripts |
| **pnpm / yarn** | **Missing** | Not installed | Install `corepack enable && corepack prepare pnpm@10 --activate` |
| **JDK 17** | **Missing** | `java` / `javac` absent | **Mandatory** for Android Gradle builds |
| **Xcode (Full)** | **Missing** | Only CommandLineTools installed (`xcodebuild` errors) | **Mandatory** for iOS builds & Simulator |
| **CocoaPods (`pod`)** | **Missing** | Not installed | **Mandatory** for iOS native modules |
| **Watchman** | **Missing** | Not installed | **Mandatory** for Metro bundler stability |
| **FFmpeg** | **Missing** | Not installed | **Mandatory** for local `media-worker` video/HLS testing |
| **Gitleaks** | **Missing** | Not installed | **Mandatory** for pre-commit secret scanning |
| **EAS CLI & `gh`** | **Missing** | Not installed | Needed for EAS dev/prod builds & GitHub PR workflows |

---

## 2. Step-by-Step Remediation for Missing Tools (macOS arm64)

Run these commands during **Phase 2 Entry** before starting code development:

### 2.1 Package Manager, Watchman, FFmpeg, Gitleaks, GitHub CLI
```bash
# Enable pnpm via Corepack
corepack enable
corepack prepare pnpm@10 --activate

# Install Watchman, FFmpeg, Gitleaks, GitHub CLI via Homebrew
brew install watchman ffmpeg gitleaks gh

# Verify installations
pnpm --version
watchman --version
ffmpeg -version | head -n 2
gitleaks version
gh --version
```

### 2.2 JDK 17 & Android Studio (Android Builds)
```bash
# Install Eclipse Temurin JDK 17
brew install --cask temurin@17

# Add to ~/.zshrc
export JAVA_HOME=$(/usr/libexec/java_home -v 17)
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$PATH:$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools"
```
- Install **Android Studio**, open **SDK Manager**, and install:
  - Android SDK Platform `36` (and `35`)
  - Android SDK Build-Tools `36.0.0`
  - NDK (Side by side) matching React Native `0.88.x`
  - Android Emulator + `arm64-v8a` System Image

### 2.3 Full Xcode & CocoaPods (iOS Builds)
1. Install full **Xcode** (latest 2026 App Store release supporting iOS 19/26 SDK) from the Mac App Store.
2. Point developer tools to full Xcode and install iOS Simulator runtime:
   ```bash
   sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
   sudo xcodebuild -license accept
   xcodebuild -downloadPlatform iOS
   ```
3. Install **CocoaPods**:
   ```bash
   brew install cocoapods
   pod --version
   ```

### 2.4 Expo & EAS CLI
```bash
npm install -g eas-cli
eas login
```

---

## 3. Workspace & Repository Layout

```text
/Users/ayush/Documents/Zoomlefly/   (No .git at parent root)
├── docs/reference/                 (Phase 0 reference diagrams & audit)
├── Zoomle-Fly-Backend/             (Git repo 1)
├── Zoomle-Fly-Web/                 (Git repo 2)
└── Zoomle-Fly-Mobile/              (Git repo 3)
```

---

## 4. Environment Variables Matrix

Never commit `.env` files. Only `.env.example` with non-functional placeholders is committed.

### 4.1 `Zoomle-Fly-Backend/.env`
- **Core**: `NODE_ENV`, `PORT=4000`, `API_PREFIX=api/v1`, `LOG_LEVEL=debug`
- **Databases**: `DATABASE_URL` (Postgres 16), `REDIS_URL` (Redis 7)
- **JWT & Sessions**: `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ADMIN_JWT_SECRET`, `ADVERTISER_JWT_SECRET`, `COOKIE_DOMAIN`
- **Storage / Media**: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_CDN_URL`, `CF_STREAM_ACCOUNT_ID`, `CF_STREAM_API_TOKEN`
- **Payments**: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `KHALTI_SECRET_KEY`, `ESEWA_MERCHANT_CODE`, `ESEWA_SECRET_KEY`
- **IAP & AdMob**: `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_B64`, `APPLE_ASC_KEY_ID`, `APPLE_ASC_ISSUER_ID`, `APPLE_ASC_PRIVATE_KEY_B64`, `ADMOB_SSV_KEYS_URL=https://www.gstatic.com/admob/reward/verifier-keys.json`, `ADMOB_REPORTING_OAUTH_JSON_B64`
- **AI & Messaging**: `GEMINI_API_KEY`, `OPENAI_API_KEY`, `FCM_SERVICE_ACCOUNT_JSON_B64`, `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_P8_B64`, `SMTP_URL`, `SMS_PROVIDER_KEY`

### 4.2 `Zoomle-Fly-Web` (Per-App `.env.local`)
- `apps/customer-web`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`
- `apps/super-admin`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_ADMIN_APP_URL` (strictly isolated domain/cookies)
- `apps/advertiser-dashboard`: `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_ADS_APP_URL`, `NEXT_PUBLIC_RAZORPAY_KEY_ID`

### 4.3 `Zoomle-Fly-Mobile/.env`
- `EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_WS_URL`, `EXPO_PUBLIC_ADMOB_ANDROID_APP_ID`, `EXPO_PUBLIC_ADMOB_IOS_APP_ID`
- *(Zero payment secrets, AI keys, or admin credentials allowed in `EXPO_PUBLIC_*`!)*

---

## 5. Local Development Services (`docker-compose.dev.yml`)

Phase 2 provides a local Docker stack in `Zoomle-Fly-Backend/infrastructure/docker/docker-compose.dev.yml`:
- `postgres:16-alpine` (Port `5432`)
- `redis:7-alpine` (Port `6379`)
- `minio/minio` (Ports `9000` S3 API / `9001` Console — simulates Cloudflare R2 locally)
- `axllent/mailpit` (Ports `1025` SMTP / `8025` Web UI — local email OTP inspection)

---

## 6. Pre-Commit & CI Gate Baseline

Install local Git hooks in all 3 repositories during Phase 2:
```bash
# Run Gitleaks before every commit
gitleaks protect --staged --verbose
```
CI workflows on GitHub Actions will enforce:
1. `gitleaks` secret scan
2. `tsc --noEmit` & ESLint
3. Unit & Integration test suites
4. Docker build & Prisma migration check (`prisma migrate diff` drift check)
