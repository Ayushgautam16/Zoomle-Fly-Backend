# Multilingual Architecture (EN / HI / NE) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Multi-Language UI Localization (`en`, `hi`, `ne`) with `Inter` + `Noto Sans Devanagari` Typography  
**Excluded Scope**: Automatic User-Generated Content (UGC) Translation

---

## 1. Purpose & Strict Scope Boundary

Zoomle Fly serves users across **Nepal and India** with first-class support for **three UI languages**:
1. **`en` — English** (default fallback)
2. **`hi` — Hindi (`हिन्दी`)** (Devanagari script)
3. **`ne` — Nepali (`नेपाली`)** (Devanagari script)

**Critical Scope Rule**: Localization applies to **all platform UI chrome, system emails, push notifications, validation errors, static/editorial labels, and language-tagged feeds**, plus UI typography support for Devanagari UGC. **Automatic machine translation of user-generated posts, comments, captions, or chat messages is EXPLICITLY EXCLUDED from scope** (never render a "Translate Post" button or call translation APIs on UGC).

---

## 2. Locale Resolution & Persistence Workflow

### 2.1 Locale Precedence Chain
1. **Authenticated User Profile**: `users.preferred_locale` (`en` | `hi` | `ne`).
2. **Pre-Auth Selection (`E01 Splash & Language Choice`)**: Stored in `expo-secure-store` / `AsyncStorage` (Mobile) or `zf_locale` cookie (Web) and synced to `users.preferred_locale` on registration/login.
3. **HTTP Request Override**: `Accept-Language` header (`en`, `hi`, `ne`) for unauthenticated endpoints (login errors, OTP messages, public certificate verification).
4. **Fallback**: `en`.

### 2.2 Localized System & Error Messages
- `apps/api` never hardcodes display strings inside business logic for user-facing error responses where translation is needed; instead, APIs return stable `error.code` (e.g. `AUTH_INVALID_CREDENTIALS`, `EVENT_CAPACITY_FULL`) plus localized `error.message` resolved via `packages/localization` ICU message bundles (`en.json`, `hi.json`, `ne.json`) using `Accept-Language` / user's `preferred_locale`.
- **Notifications & Transactional Emails**: `notifications` table stores `template_key` + `template_params` JSONB rather than pre-baked English strings, so push notifications (`FCM`/`APNs`), emails, and the `P05` Notifications feed render dynamically in the recipient's current `preferred_locale`.

---

## 3. REST API & Shared Package Architecture

### 3.1 API Endpoints
| Method & Path | Auth | Request / Query | Response |
|---|---|---|---|
| `PATCH /api/v1/users/me/locale` | Required | `{ locale: 'en' \| 'hi' \| 'ne' }` | `200` `{ preferredLocale }` |
| `GET /api/v1/meta/locales` | Public | — | `200` `{ supported: ['en','hi','ne'], default: 'en' }` |

### 3.2 Shared Localization Packages
- **`Zoomle-Fly-Web/packages/localization`**: Typed TypeScript ICU/JSON dictionaries (`en.ts`, `hi.ts`, `ne.ts`) consumed by `apps/customer-web` (`next-intl` or typed dictionary provider), `apps/super-admin`, and `apps/advertiser-dashboard` (compile-time key parity check in CI ensures zero missing Hindi/Nepali keys!).
- **`Zoomle-Fly-Mobile/src/localization`**: `i18next` / typed bundle synced with the exact same key schema, updating Expo `I18nManager` safely (note: all 3 languages are **LTR**, so no RTL flipping complexity).
- **Date, Number & Currency Formatting**:
  - Uses `Intl.NumberFormat` / `Intl.DateTimeFormat` with `en-IN` (INR `₹`) and `ne-NP` / `en-NP` (NPR `रू` / `NPR`) strictly segregated by country/gateway (never conflating INR and NPR totals!).

---

## 4. Database Support & Collation

```sql
-- Users & content locale hints
ALTER TABLE users
  ADD CONSTRAINT chk_users_locale CHECK (preferred_locale IN ('en', 'hi', 'ne'));
```
- PostgreSQL full-text search (`pg_trgm` + `to_tsvector('simple', ...)`) uses the `'simple'` configuration so Devanagari Unicode characters (`U+0900..U+097F`) and Latin characters index accurately without English-only stemmers mangling Hindi/Nepali words.
- Database stores all strings as `UTF-8` (`NFC` normalized in NestJS DTO validation pipe so composed/decomposed Devanagari matras match consistently in search & uniqueness checks).

---

## 5. Typography & Devanagari Rendering Guardrails

1. **Font Stack**:
   - Primary Latin: **`Inter`** (`400`, `500`, `600`, `700`).
   - Devanagari Fallback: **`Noto Sans Devanagari`** (`400`, `500`, `600`, `700`).
   - CSS Web stack: `'Inter', 'Noto Sans Devanagari', system-ui, -apple-system, sans-serif`.
   - Mobile (`expo-font`): Load both `Inter` and `NotoSansDevanagari` font weights at splash (`E01`) so Hindi/Nepali headlines (`24px/30px`) and body (`16px/24px`) never clip ascenders/matras (`lineHeight >= 1.45×` for Devanagari-heavy labels).
2. **CI Translation Completeness Gate**: GitHub Actions runs a script verifying `Object.keys(hi) === Object.keys(en)` and `Object.keys(ne) === Object.keys(en)` before merging PRs.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `E01 Splash & Language Choice` (`241ea9aca7654a09a7ce9e2280c07b9c`) — immediate language switcher before onboarding.
  - `P06 All Tools & Settings` (`c0aae7ee7efc405fbfd9cb42a61c0031`) — in-app Language Preference row (`48px` height).
- **Parity Rules**: Devanagari glyphs require slightly higher vertical clearance in `48px` buttons and chips; never use `overflow: hidden` with tight fixed heights under `24px` line-height on Hindi/Nepali text in either Light (`#FFFFFF`) or Dark (`#161D26`) themes.
