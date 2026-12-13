# Zoomle Fly — Repository Structure

> **Parent Workspace**: `/Users/ayush/Documents/Zoomlefly` (no `.git` directory in parent; houses three independent Git repositories).

---

## 1. Multi-Repository Layout

```text
/Users/ayush/Documents/Zoomlefly/
├── docs/
│   └── reference/                        # Phase 0 audit, master spec summary, reference diagrams, brand logos
├── Zoomle-Fly-Backend/                   # Git Repo 1: Central API, Workers, DB, Infra & Docs
├── Zoomle-Fly-Web/                       # Git Repo 2: Consumer Web, Super Admin & Advertiser Portals
└── Zoomle-Fly-Mobile/                    # Git Repo 3: Android & iOS Expo React Native App
```

---

## 2. `Zoomle-Fly-Backend/` Structure

```text
Zoomle-Fly-Backend/
├── apps/
│   ├── api/                              # NestJS v12 Modular Monolith REST + Socket.IO Gateway
│   │   ├── src/
│   │   │   ├── modules/                  # auth, users, social, feed, posts, stories, videos, channels,
│   │   │   │                             # media, messaging, notifications, communities, learning,
│   │   │   │                             # events, challenges, ai, payments, subscriptions,
│   │   │   │                             # custom-ads, admob, admin, search, health
│   │   │   ├── common/                   # Guards, interceptors, filters, decorators, correlationId
│   │   │   ├── app.module.ts
│   │   │   └── main.ts
│   │   └── Dockerfile
│   ├── worker/                           # BullMQ Async Worker (outbox, push, emails, SSV/Reporting sync, crons)
│   │   ├── src/
│   │   │   ├── processors/               # notification, outbox, admob-reporting, story-expiry, cleanup
│   │   │   └── main.ts
│   │   └── Dockerfile
│   └── media-worker/                     # Isolated FFmpeg Worker (HLS transcoding, thumbnails, magic-byte validation)
│       ├── src/
│       │   ├── processors/               # video-transcode, image-optimize
│       │   └── main.ts
│       └── Dockerfile
├── packages/
│   ├── database/                         # Prisma schema, SQL migrations, seed scripts, PG pool helpers
│   ├── contracts/                        # Shared DTOs, Zod schemas, OpenAPI types, error codes, Socket event contracts
│   ├── security/                         # Argon2id, JWT helpers, HMAC/ECDSA SSV verifiers, constant-time compare
│   ├── config/                           # Env validation schema, feature flags, default sandbox configs
│   ├── logger/                           # Pino structured logger + OpenTelemetry instrumentation
│   └── providers/                        # Adapter interfaces & implementations (S3/R2, Razorpay/Cashfree,
│                                         # eSewa/Khalti, Play/Apple IAP, FCM/APNs, Dalle LLM, AdMob Reporting)
├── infrastructure/
│   ├── docker/                           # docker-compose.yml (PG16, Redis7, MinIO, Mailpit), nginx/edge configs
│   ├── deployment/                       # Production compose / container deploy scripts & health probes
│   └── monitoring/                       # Prometheus scrape config, Grafana dashboards, alert rules
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── docs/                                 # Phase 1 comprehensive architecture, DB, API, security & QA docs
├── package.json
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

---

## 3. `Zoomle-Fly-Web/` Structure

> Strict rule: `customer-web`, `super-admin`, and `advertiser-dashboard` share workspace packages (`packages/*`) but maintain separate Next.js configurations, deployments, cookie names, and auth realms.

```text
Zoomle-Fly-Web/
├── apps/
│   ├── customer-web/                     # Public & authenticated social/ecosystem web app (Next.js v16)
│   ├── super-admin/                      # Internal Super Admin console (Next.js v16, isolated auth/origin)
│   └── advertiser-dashboard/             # Advertiser self-serve portal (Next.js v16, isolated auth/origin)
├── packages/
│   ├── ui/                               # Shared shadcn/ui + Tailwind components, Stitch Light/Dark tokens
│   ├── api-client/                       # Typed REST & Socket.IO clients generated/aligned with OPENAPI_SPEC.yaml
│   ├── config/                           # ESLint, Tailwind, TS configs, env validators
│   ├── localization/                     # Shared en / hi / ne message catalogs
│   └── types/                            # Shared web domain & UI types
├── tests/
│   ├── unit/
│   └── e2e/                              # Playwright multi-app E2E suites
├── docs/                                 # Web-specific developer notes
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

---

## 4. `Zoomle-Fly-Mobile/` Structure

```text
Zoomle-Fly-Mobile/
├── app/                                  # Expo Router screens
│   ├── (auth)/                           # Login, Register, OTP, Forgot Password
│   ├── (tabs)/                           # Home Feed, Reels, Communities/Explore, Chat, Profile
│   ├── post/                             # Post detail, thread composer, comments
│   ├── video/                            # Long video player, Watch History, Channel view
│   ├── story/                            # Story viewer & camera/upload
│   ├── chat/                             # 1:1 thread screen, Messaging Lock setup/unlock
│   ├── lms/                              # Courses, lessons, achievements
│   ├── events/                           # Event detail & atomic ticket registration
│   ├── challenges/                       # Section 14A Puzzles, Tasks, Quizzes, Leaderboard
│   ├── ai/                               # Dalle Text AI Assistant
│   ├── settings/                         # Privacy, Language (en/hi/ne), Theme (Light/Dark), Account Deletion
│   └── subscription/                     # Free/Premium (Play Billing / StoreKit 2) & Ad-Free Reels Modal
├── src/
│   ├── features/                         # Domain hooks & feature components (ads, feed, reels, chat, iap, etc.)
│   ├── components/                       # Stitch Light/Dark atomic & composite UI components
│   ├── services/                         # API client, Socket.IO manager, AdMob SSV session service, IAP bridge
│   ├── hooks/                            # useReelsActiveTimer, useThemeTokens, usePushNotifications
│   ├── store/                            # Zustand stores (auth, theme, adFreePass, watchTimer)
│   ├── localization/                     # en, hi, ne i18n setup
│   ├── security/                         # expo-secure-store wrapper, Messaging Lock PIN/biometric helper
│   ├── config/                           # Env config, AdMob test/prod unit ID mapping
│   └── types/
├── assets/                               # Fonts (Inter, Noto Sans Devanagari), app icons, splash, logos
├── modules/                              # Local Expo native config/modules if needed
├── tests/                                # Jest unit tests + Detox/Maestro E2E smoke flows
├── docs/                                 # Mobile EAS & store release notes
├── app.config.ts                         # Dynamic Expo config (com.zoomlefly.app, AdMob plugin, UMP/ATT)
├── eas.json                              # development, preview, production EAS profiles
└── package.json
```
