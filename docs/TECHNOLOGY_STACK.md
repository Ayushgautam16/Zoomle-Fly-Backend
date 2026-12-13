# Zoomle Fly — Technology Stack

> All versions are pinned to the verified 2026 baseline documented in `PHASE_0_AUDIT.md` and `phase1_brief.md`.

---

## 1. Runtime & Language Baseline
| Layer | Choice | Version / Notes |
| :--- | :--- | :--- |
| **Language** | TypeScript (`strict: true`) | Shared across Backend, Web, and Mobile |
| **Node.js Runtime** | Node.js LTS (`v26.10.0` Active LTS observed; `nvm`/`fnm` pinned `.nvmrc`) | Consistent runtime across API, Workers, and Next.js SSR |
| **Package Manager** | `pnpm` (recommended workspace manager) | Fast monorepo linking for `Zoomle-Fly-Web` and `Zoomle-Fly-Backend` |

---

## 2. Backend (`Zoomle-Fly-Backend`)
| Component | Technology | Rationale |
| :--- | :--- | :--- |
| **API Framework** | **NestJS v12** (Modular Monolith) | Strong DI, module boundaries, OpenAPI decorators, WebSocket gateway, and enterprise maintainability. |
| **Database** | **PostgreSQL 16+** | ACID transactions, `SELECT ... FOR UPDATE`, partial/composite indexes, JSONB for dynamic configs/targets. |
| **ORM & SQL** | **Prisma ORM** + parameterized native SQL (`$queryRaw`) | Type-safe models/migrations combined with raw SQL control for locking, cursors, and ledgers. |
| **Cache & Broker** | **Redis 7+** (`ioredis`) | Feed/config caching, sliding-window rate limits, Socket.IO pub/sub, BullMQ job queues. |
| **Queue Engine** | **BullMQ** | Retries with exponential backoff, scheduled/cron jobs, rate-limited workers, Dead Letter Queue inspection. |
| **Realtime** | **Socket.IO** + `@socket.io/redis-adapter` | Reliable 1:1 chat rooms, typing indicators, presence, horizontal multi-instance scaling. |
| **Media Processing** | **FFmpeg** inside isolated `apps/media-worker` (adapter-ready for Cloudflare Stream) | Zero vendor lock-in HLS transcoding (`360p`–`1080p`) and thumbnail extraction. |
| **Validation & API Spec** | `class-validator` / `zod` + `@nestjs/swagger` (OpenAPI 3.1) | Fail-closed input validation and synchronized `OPENAPI_SPEC.yaml`. |
| **Logging & Telemetry** | **Pino** (`nestjs-pino`) + **OpenTelemetry** | Low-overhead structured JSON logs with `correlationId` propagation. |
| **Security & Crypto** | `argon2` (Argon2id), `helmet`, Node `crypto` (`ECDSA P-256`, `timingSafeEqual`, `HMAC-SHA256`) | Password security, AdMob SSV verification, payment webhook validation. |

---

## 3. Web Platform (`Zoomle-Fly-Web`)
| Component | Technology | Rationale |
| :--- | :--- | :--- |
| **Framework** | **Next.js v16** (App Router) + **React 19** | SSR/RSC performance, SEO for public posts/courses/events, isolated builds for 3 apps. |
| **Styling & Design System** | **Tailwind CSS** + **shadcn/ui** + **Lucide Icons** | Semantic CSS variables for Light & Dark themes matching Stitch tokens, 4px grid, 0px media radius. |
| **Typography** | `Inter` + `Noto Sans Devanagari` (`next/font`) | Crisp Latin + Hindi/Nepali Devanagari rendering. |
| **State & Data Fetching** | **TanStack Query v5** + **React Hook Form** + **Zod** | Optimistic updates, infinite cursor queries, type-safe form validation. |
| **Localization** | `next-intl` / shared `@zoomle/localization` (`en`, `hi`, `ne`) | Deterministic static string bundles shared with mobile keys. |
| **E2E Testing** | **Playwright** | Cross-origin testing across Customer Web, Super Admin, and Advertiser Dashboard. |

---

## 4. Mobile App (`Zoomle-Fly-Mobile`)
| Component | Technology | Rationale |
| :--- | :--- | :--- |
| **Framework** | **Expo SDK 58** (React Native `0.88.x`, React `19.3.0`, **New Architecture enabled**) | Single codebase targeting Android & iOS with modern Fabric/TurboModules performance. |
| **Build Workflow** | **Custom Dev Builds** (`expo-dev-client` + **EAS Build**) — **NOT Expo Go** | Mandatory because AdMob, Play Billing, StoreKit 2, and custom native modules require native linking. |
| **Navigation** | **Expo Router** | File-based typed routing, Universal Links (`https://zoomlefly.com/...`), and deep-link handling. |
| **Styling** | **NativeWind** (Tailwind tokens) + **Reanimated** | Instant Light/Dark theme switching with Stitch design tokens and 60/120fps animations. |
| **Data & State** | **TanStack Query** + **Zustand** | Server cache + lightweight client UI/theme/watch-timer state. |
| **Secure Storage** | `expo-secure-store` | Encrypted Keychain (iOS) / Keystore (Android) storage for tokens and Messaging Lock PIN hash. |
| **Monetization SDKs** | `react-native-google-mobile-ads` (Google UMP + iOS ATT) + `expo-iap` (Play Billing v9.1+ & StoreKit 2) | Native AdMob slots, SSV custom_data, and store-compliant IAP subscriptions. |
| **Push & Realtime** | `expo-notifications` (FCM/APNs) + `socket.io-client` | Background push delivery + foreground live chat/notifications. |

---

## 5. Infrastructure, Storage & DevSecOps
| Component | Technology | Rationale |
| :--- | :--- | :--- |
| **Object Storage & CDN** | **Cloudflare R2** (`$0.015/GB-mo`, `$0` egress) or **AWS S3 + CloudFront** (MinIO locally) | S3-compatible API; R2 eliminates bandwidth egress fees for heavy Reels/Video traffic. |
| **Containers & Local Dev** | **Docker** multi-stage builds + `docker-compose` | Reproducible local PG 16, Redis 7, MinIO, Mailpit, API, Worker, Media-Worker. |
| **CI/CD & Secret Scanning** | **GitHub Actions** + **Gitleaks** + **ESLint / Typecheck / Jest / Playwright** | Blocks leaked credentials, enforces lint/type/test gates prior to merge or deploy. |
| **Payment Gateways** | **Razorpay / Cashfree** (India INR), **eSewa / Khalti** (Nepal NPR) | Dual-region compliance with strict INR/NPR separation. |
| **Dalle AI Adapter** | Provider-agnostic `AiProvider` interface (default **Gemini API** Flash model) | Fast text responses for `en`/`hi`/`ne` with strict rate/token controls. |
