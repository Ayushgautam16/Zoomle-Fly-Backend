# Zoomle Fly — Background Job & Outbox Architecture

## 1. Execution Model

`Zoomle-Fly-Backend` separates asynchronous execution into two dedicated worker apps backed by **Redis 7+ / BullMQ** and a PostgreSQL **Transactional Outbox (`outbox_events`)**:

- **`apps/worker`**: I/O-bound jobs (notifications, push dispatch, transactional email/SMS, AdMob Reporting API sync, subscription expiry sweeps, story expiry purge, account deletion anonymization, outbox relay).
- **`apps/media-worker`**: CPU/disk-bound FFmpeg video transcoding, HLS segmentation, poster thumbnail extraction, and image sanitization.

---

## 2. Transactional Outbox Pattern

To eliminate the dual-write failure mode (where PostgreSQL commits a mutation but Redis/BullMQ enqueue fails or vice versa):
1. Within the same PostgreSQL ACID transaction as the business write (e.g., `POST /events/:id/register`, `AdmobSsvService.verifyAndGrant`, `MessagesService.send`, `LearningService.completeLesson`), the service inserts a row into `outbox_events` (`status = 'pending'`).
2. After commit, an immediate best-effort trigger notifies the Outbox Relay (`apps/worker`), and a 2-second polling fallback sweeps any `pending` rows via `SELECT ... FOR UPDATE SKIP LOCKED` (`LIMIT 100`).
3. The Outbox Relay enqueues the typed job onto BullMQ using `jobId = outboxEvent.id` (guaranteeing at-most-once BullMQ job creation per outbox row) and marks `outbox_events.status = 'dispatched'`.

---

## 3. BullMQ Queue Registry

| Queue Name | Producer | Worker App | Concurrency | Retry Policy (Exponential Backoff) | Purpose |
| :--- | :--- | :--- | :---: | :--- | :--- |
| `media.transcode` | `MediaModule` | `media-worker` | `2`–`4` per pod | 3 attempts (`10s`, `30s`, `90s`) | `ffprobe`, magic-byte check, HLS 360p–1080p transcode, poster extraction |
| `media.image-optimize` | `MediaModule` | `media-worker` | `8` | 3 attempts (`5s`, `15s`, `45s`) | Strip EXIF metadata, generate WebP/JPEG variants |
| `notifications.push` | Outbox Relay | `worker` | `20` | 5 attempts (`2s`, `10s`, `30s`, `2m`, `10m`) | FCM (Android) & APNs (iOS) push + deactivate bounced tokens |
| `notifications.email_sms` | `AuthModule` / Outbox | `worker` | `10` | 4 attempts (`5s`, `20s`, `60s`, `5m`) | OTP SMS, password reset emails, payment/invoice receipts |
| `ads.custom_events_rollup` | `CustomAdsModule` | `worker` | `4` | 3 attempts (`5s`, `15s`, `60s`) | Batch-sync `custom_ad_events` counters & expiry check |
| `admob.reporting_sync` | Cron (`0 */6 * * *`) | `worker` | `1` | 4 attempts (`1m`, `5m`, `15m`, `30m`) | Pull Google AdMob Reporting API daily impressions/eCPM/earnings |
| `subscriptions.reconcile` | Cron (`*/15 * * * *`) | `worker` | `2` | 3 attempts (`30s`, `2m`, `10m`) | Expire lapsed grace periods, sync `subscription_entitlements` |
| `stories.expire_cleanup` | Cron (`*/15 * * * *`) | `worker` | `1` | 3 attempts (`10s`, `30s`, `60s`) | Hard-delete expired >24h stories & orphaned S3 assets |
| `accounts.purge` | Cron (`0 2 * * *`) | `worker` | `1` | 3 attempts (`1m`, `5m`, `15m`) | Anonymize PII for accounts past the 14-day deletion grace period |

---

## 4. Dead Letter Queue (DLQ) & Admin Replay
1. When a BullMQ job exhausts its `attempts`, BullMQ's failed-event listener writes a structured record into PostgreSQL `dead_letter_jobs` (`queue_name`, `job_id`, `payload`, `error_stack`, `status = 'open'`) and emits a structured Pino error alert.
2. Super Admins can inspect `dead_letter_jobs` in the Super Admin Panel (`GET /api/v1/admin/dlq`) and trigger a safe manual replay (`POST /api/v1/admin/dlq/:id/replay`), which re-enqueues the payload with a fresh attempt budget and logs the replay in `admin_audit_logs`.
