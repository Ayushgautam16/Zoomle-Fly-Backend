# Data Privacy & Retention Policy

> **Status**: Phase 1 Architecture & Specification  
> **Regulatory Alignment**: India DPDP Act (2023), Nepal Individual Privacy Act (2075), GDPR / EEA (Google UMP), Apple App Store 5.1.1(v) Account Deletion, Google Play Account Deletion Policy  
> **Applies To**: `Zoomle-Fly-Backend`, `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`

---

## 1. Privacy By Design Principles

1. **Purpose Limitation & Data Minimization**: Collect only data required for Zoomle Fly's active features (no contact-book scraping, no background GPS tracking, no IDFA access without iOS ATT opt-in).
2. **Regional Consent Compliance**:
   - **Mobile Ads**: Google UMP SDK + iOS ATT gate personalized vs non-personalized AdMob ads ([ADMOB_INTEGRATION.md](./ADMOB_INTEGRATION.md)).
   - **Web Analytics/Cookies**: `apps/customer-web` uses strictly necessary authentication/CSRF/theme cookies by default; any optional analytics requires explicit consent banner where applicable.
3. **Zero Third-Party Data Selling**: User PII, private 1-to-1 chats, Dalle AI prompts, and Messaging Lock metadata are never sold or shared with external data brokers.

---

## 2. Retention Schedule by Data Category

| Data Category | Active Retention | Post-Deletion / Expiry Behavior | Rationale |
|---|---|---|---|
| **24-Hour Stories** | `24 hours` live | Automatically hidden from feed at 24h; media + rows purged/archived per retention window (`<= 7 days` after expiry unless flagged in active moderation/legal hold) | Core 24h ephemeral story spec |
| **User Account & Profile** | While active | On user deletion: soft-delete + `14-day` grace recovery window (optional/configurable, or immediate irreversible anonymization per Store UX) -> hard-purge PII (`email`, `phone`, `bio`, `avatar`), replace `username` with `deleted_<shortid>` | Apple 5.1.1(v) & Google Play Deletion Policy |
| **1-to-1 Chat Messages** | While both participants active | If a user deletes their account, their sender profile displays as `Deleted User`; media attachments orphaned by both users deleting conversation are purged within `30 days` | Chat continuity vs privacy |
| **Dalle AI Conversation History** | `90 days` rolling (or until user clears) | User can clear Dalle AI history anytime (`DELETE /api/v1/ai/history`); purged immediately on account deletion | Minimize sensitive prompt storage |
| **OTP / Rate-Limit / Session Tokens** | OTP `5m`; Refresh `12h–30d` | Auto-expire via Redis TTL; revoked sessions purged `30 days` after expiry | Security hygiene |
| **Application & Pino Logs** | `30–90 days` | PII-redacted; rotated and purged automatically | Debugging & SRE |
| **Security & Moderation Audit Logs** | `2 years` | Retained without direct raw PII where possible (UUID + reason) for abuse/ban-evasion tracking | Trust & Safety / Compliance |
| **Financial Ledger, Invoices & Payment Records** | **7–8 years** | **NEVER deleted** upon user account deletion; PII on the user record is anonymized while preserving accounting integrity, tax IDs on issued business invoices, `currency`, `amount_minor`, and gateway transaction IDs | Indian Income Tax / GST & Nepal Tax statutory retention |
| **AdMob SSV Events (`admob_ssv_events`)** | `180 days` | Anonymize `user_id` reference on account deletion while keeping `transaction_id` hash during replay window | Anti-fraud & reconciliation |

---

## 3. User Account Deletion Flow (App Store 5.1.1(v) & Google Play Requirement)

Both **in-app** (`Zoomle-Fly-Mobile` Settings -> Account -> Delete Account) AND **web** (`apps/customer-web` + dedicated public deletion info/request URL required by Google Play Console) MUST support self-service account deletion:

### 3.1 Execution Steps (`POST /api/v1/users/me/delete`)
1. **Re-Authentication**: Require fresh password entry or recent OTP verification (`<= 5 min` auth age) + confirmation prompt.
2. **Active Subscription Warning**: If the user has an active Google Play or Apple StoreKit auto-renewing subscription, display an explicit warning that deleting the Zoomle Fly account does **not** automatically cancel store-managed recurring billing, with deep links to Play/Apple subscription settings.
3. **Atomic Anonymization & Revocation**:
   - Revoke all `user_sessions`, FCM/APNs push tokens, and `subscription_entitlements` cache.
   - Enqueue BullMQ `user-deletion-purge` job to delete/anonymize PII (`email = null`, `phone = null`, `display_name = 'Deleted User'`), delete avatar/private media from S3/R2, remove active Dalle AI history, and cancel event registrations.
   - Preserve anonymized `ledger_journals` / `payment_orders` / `custom_ad_invoices` for statutory accounting.
4. **No Dark Patterns**: Account deletion must NOT require emailing support or waiting indefinitely when initiated inside the app.

---

## 4. Data Export (Right of Access)

- Users may request a machine-readable JSON export of their profile, posts list, Dalle history, courses progress, and subscription summary via `POST /api/v1/users/me/export` (rate-limited to 1 request / 24h), delivered via a signed, expiring (`24h`) private S3/R2 link.
