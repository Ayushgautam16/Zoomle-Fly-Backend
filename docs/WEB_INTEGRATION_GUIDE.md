# Zoomle Fly — Web Integration Guide (`Zoomle-Fly-Web`)

**Document Status**: Phase 1 Engineering Specification  
**Target Stack**: Next.js v16 (App Router), React 19, TypeScript strict, Tailwind CSS, shadcn/ui, Lucide Icons, TanStack Query, React Hook Form + Zod.

---

## 1. Three-App Boundary Architecture

`Zoomle-Fly-Web` houses three **strictly separated** Next.js applications sharing UI primitives (`packages/ui`), typed API hooks (`packages/api-client`), i18n bundles (`packages/localization`), and types (`packages/types`):

| App | Path | Deployment Origin | Auth Boundary & Cookie | Primary Audience |
| :--- | :--- | :--- | :--- | :--- |
| **Customer Web** | `apps/customer-web` | `https://zoomlefly.com` | `zf_cust_access` / `zf_cust_refresh` (`HttpOnly`, `SameSite=Lax`, `Secure`) | End users |
| **Super Admin Panel** | `apps/super-admin` | `https://admin.zoomlefly.com` | `zf_admin_access` / `zf_admin_refresh` (`HttpOnly`, `SameSite=Strict`, `Secure`) | Platform admins |
| **Advertiser Dashboard** | `apps/advertiser-dashboard` | `https://ads.zoomlefly.com` | `zf_adv_access` / `zf_adv_refresh` (`HttpOnly`, `SameSite=Lax`, `Secure`) | Custom advertisers |

### Mandatory Security Boundaries
1. **No Public Admin Links**: Never link `/admin` or `admin.zoomlefly.com` in `customer-web` headers or footers.
2. **Zero Client Secrets**: Never place secret keys, service tokens, or hardcoded admin credentials in `"use client"` components or `NEXT_PUBLIC_*` env vars.
3. **Server-Side Gatekeeping**: Protected routes in `super-admin` and `advertiser-dashboard` MUST verify session cookies inside Next.js Server Components / Route Handlers before rendering UI or fetching privileged data.

---

## 2. Dual-Theme Stitch Parity & Localization (`en` / `hi` / `ne`)

1. **Theme Engine (`packages/ui`)**:
   - CSS variables bound to `:root[data-theme="light"]` and `:root[data-theme="dark"]` matching Stitch Light (`#F6F8FB` / `#FFFFFF` / `#1756D1`) and Dark (`#0F1419` / `#161D26` / `#3B82F6`).
   - Persist preference in cookie + user profile (`PATCH /api/v1/users/me/preferences`) so SSR renders zero-flicker initial theme.
   - Enforce Stitch rules: `Inter` + `Noto Sans Devanagari` via `next/font/google`, `4px` spacing unit, `48px` min interactive target, `0px` media corners, zero gradients or glassmorphism.
2. **Localization (`packages/localization`)**:
   - Static UI dictionaries for English (`en`), Hindi (`hi`), and Nepali (`ne`).
   - **No automatic UGC translation**: Posts, comments, courses, and chat messages display in original authored language.

---

## 3. Typed API Client & Cookie-Backed Auth (`packages/api-client`)

- Generated from `Zoomle-Fly-Backend/docs/OPENAPI_SPEC.yaml` (OpenAPI 3.1).
- All requests use `credentials: 'include'` so `HttpOnly` cookies travel automatically without exposing JWTs to `localStorage` or JS `document.cookie`.
- Mutating endpoints (`payments`, `events/register`, `challenges/submit`, `chat/messages`, `ads/campaigns`) automatically attach a UUIDv4 `Idempotency-Key` header per user action.
- Uniform error interceptor maps `{ error: { code, message, correlationId, details } }` to form field errors or toast banners displaying `correlationId` for support debugging.

---

## 4. Feature-Specific Web Integration Notes

### 4.1 Customer Web (`apps/customer-web`)
- **Feed, Stories, Reels, Long Video**: HLS video playback via `hls.js` (non-Safari) / native HLS (Safari) inside `0px`-radius containers.
- **Custom Ads Rendering**: Fetch approved custom ad slots from `GET /api/v1/ads/custom/serve`; fire deduplicated `impression` via `IntersectionObserver` (`>= 50%` visible for `>= 1s`). *(Note: Google AdSense is explicitly excluded; Google AdMob runs on Mobile apps only).*
- **1-to-1 Chat**: Socket.IO client connects using cookie-authenticated handshake; Messaging Lock prompts PIN verification modal backed by `POST /api/v1/chat/lock/verify`.
- **Payments & Subscriptions (`SUB01`)**:
  - India users select **Razorpay** (`INR` checkout modal).
  - Nepal users select **Khalti** or **eSewa** (`NPR` redirect/callback flow to `/payments/callback/:provider`).
  - Always redirect/poll `GET /api/v1/payments/orders/:id` before displaying confirmation—never trust client callback params alone.
- **Dalle AI (`AI01`) & Challenges (`PZ01`)**:
  - Clean `AI01` text chat drawer/page and `PZ01` puzzle/quiz runner replacing out-of-scope Stitch `CR01–CR04` frames.

### 4.2 Advertiser Dashboard (`apps/advertiser-dashboard`)
- **Manual Lifecycle Only**: Create draft campaign → upload creative via presigned R2 URL → select location & category targets → pay invoice (INR or NPR) → submit for Admin approval → manually Pause/Resume approved campaigns.
- **Excluded UI**: Do NOT build daily/total auto-budget schedulers, automated start/end timers, RTB/bidding controls, or third-party ad network selectors.

### 4.3 Super Admin Panel (`apps/super-admin`)
- Full operational console: User/Content/Community/Event/LMS/Challenge moderation, Dalle quota controls, Custom Ad approval queue, AdMob config (frequencies, placement toggles, Rewarded tier editor), AdMob Reporting API dashboard, and **strictly separated INR vs. NPR revenue tables**.
- Every mutation shows a confirmation dialog for destructive actions and generates an immutable `audit_logs` entry.
