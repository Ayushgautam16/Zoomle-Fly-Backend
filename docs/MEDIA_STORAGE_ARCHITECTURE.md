# Media Storage Architecture — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Presigned Object Storage (S3 / Cloudflare R2), Image Optimization, Quarantine & Malware/MIME Checks, Signed Delivery

---

## 1. Purpose & Storage Topology

Zoomle Fly abstracts object storage behind `IStorageProvider` supporting **Cloudflare R2** (recommended default: `$0.015/GB-mo`, `$0` egress) or **AWS S3** with CDN distribution. All uploads go **direct-to-object-storage** via short-lived presigned URLs so `apps/api` never buffers multi-megabyte media payloads in Node.js memory.

### Bucket / Prefix Isolation
| Logical Zone | Bucket / Prefix | Public CDN? | Purpose |
|---|---|---|---|
| **Quarantine** | `zf-quarantine/raw/{yyyy}/{mm}/{mediaId}` | No (Private) | Direct client uploads before magic-byte, dimension, and safety checks |
| **Processed Public Media** | `zf-media-public/{type}/{yyyy}/{mm}/{mediaId}/...` | Yes (CDN + Signed for private accounts) | Public avatars, post images, thumbnails, HLS segments |
| **Protected / Entitlement Media** | `zf-media-private/{type}/{mediaId}/...` | Never public (Signed URLs only) | Private-account media, DM attachments, paid/enrolled LMS course videos, advertiser creative originals |

---

## 2. Upload, Validation & Serving Workflow

### 2.1 Upload State Machine

```mermaid
stateDiagram-v2
    [*] --> PRESIGNED: POST /api/v1/media/presign (TTL 15m)
    PRESIGNED --> UPLOADED: Client PUTs to S3/R2 & calls POST /media/complete
    PRESIGNED --> EXPIRED: 15m elapsed without completion
    UPLOADED --> VALIDATING: BullMQ media.validate (images/docs) or media.transcode (video)
    VALIDATING --> READY: Magic bytes + Exif strip + WebP variants / HLS done
    VALIDATING --> REJECTED: MIME mismatch / corrupted / oversized
    READY --> SOFT_DELETED: Parent entity deleted (7d grace)
    SOFT_DELETED --> PURGED: Lifecycle / GC deletes object
```

### 2.2 Step-by-Step Upload Flow
1. **Presign (`POST /api/v1/media/presign`)**:
   - Client sends `usageContext` (`AVATAR`, `COVER`, `POST_IMAGE`, `POST_VIDEO`, `STORY`, `REEL`, `LONG_VIDEO`, `DM_MEDIA`, `COMMUNITY_BANNER`, `COURSE_THUMBNAIL`, `COURSE_VIDEO`, `EVENT_BANNER`, `AD_CREATIVE`), `mimeType`, `sizeBytes`, `sha256Base64`.
   - Server validates against strict per-context size & MIME allowlists (e.g., `AVATAR <= 5MB`, `POST_IMAGE <= 15MB`, `DM_MEDIA <= 25MB`, `LONG_VIDEO <= 2GB`).
   - Issues presigned PUT URL (strict `Content-Length`, `Content-Type`, `x-amz-checksum-sha256`, `15m` expiry) + `mediaId` in `media_assets`.
2. **Direct Upload**: Client uploads binary to Quarantine using `PUT` (or S3 multipart upload for files > `50 MB`, handled via `/api/v1/media/multipart/*`).
3. **Completion & Verification (`POST /api/v1/media/:mediaId/complete`)**:
   - Server issues `HEAD` on Quarantine object to verify actual stored `contentLength` and ETag/SHA-256.
   - For **Images**: `media-worker` inspects magic bytes (`sharp` / `file-type`), strips EXIF/GPS metadata, rejects decompression bombs (`> 100 MP`), generates `full` (`max 1920px`), `feed` (`max 1080px`), and `thumb` (`320px`) WebP + JPEG variants, and moves clean variants out of quarantine.
   - For **Documents** (LMS lesson PDFs): validates `%PDF-` header, runs ClamAV/signature scan if enabled, moves to `zf-media-private`.

---

## 3. REST API Contract (`/api/v1/media/*`)

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `POST /api/v1/media/presign` | Required | Optional | `usageContext`, `mimeType`, `sizeBytes`, `sha256Base64` | `201` `{ mediaId, uploadUrl, headers, expiresAt }` |
| `POST /api/v1/media/multipart/init` | Required | Optional | `usageContext`, `mimeType`, `sizeBytes` | `201` `{ mediaId, uploadId, partSizeBytes, totalParts }` |
| `POST /api/v1/media/multipart/:mediaId/part-url` | Required | No | `uploadId`, `partNumber` | `200` `{ uploadUrl }` |
| `POST /api/v1/media/:mediaId/complete` | Required (Owner) | Required | `multipartParts?: [{ partNumber, etag }]` | `202` `{ mediaId, status: 'VALIDATING' \| 'READY' }` |
| `GET /api/v1/media/:mediaId/status` | Required (Owner) | No | — | `200` `{ mediaId, status, progressPct, variants? }` |
| `GET /api/v1/media/:mediaId/signed-url` | Required (Authorized viewer) | No | `variant?` | `200` `{ url, expiresAt }` |

---

## 4. Database Schema (`media_assets`)

```sql
CREATE TABLE media_assets (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_context   VARCHAR(24) NOT NULL,
  visibility      VARCHAR(16) NOT NULL DEFAULT 'PUBLIC'
                  CHECK (visibility IN ('PUBLIC', 'PRIVATE_SIGNED')),
  status          VARCHAR(16) NOT NULL DEFAULT 'PRESIGNED'
                  CHECK (status IN ('PRESIGNED', 'UPLOADED', 'VALIDATING', 'READY', 'REJECTED', 'SOFT_DELETED', 'PURGED')),
  mime_type       VARCHAR(100) NOT NULL,
  size_bytes      BIGINT NOT NULL CHECK (size_bytes > 0),
  sha256_hex      CHAR(64),
  quarantine_key  TEXT NOT NULL,
  variants_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
  width           INTEGER,
  height          INTEGER,
  duration_ms     INTEGER,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at      TIMESTAMPTZ
);
CREATE INDEX idx_media_assets_owner_status ON media_assets (owner_id, status, created_at DESC);
```

---

## 5. Security Controls

1. **Zero Trust on Client MIME Types**: Never trust file extensions or HTTP `Content-Type` alone; `media-worker` validates actual binary file headers before marking `READY`.
2. **SVG Prohibition**: User-uploaded `image/svg+xml` is **explicitly rejected** for UGC/avatars/posts to eliminate stored XSS via SVG `<script>` payloads.
3. **Orphan & Soft-Delete Garbage Collection**: Daily BullMQ cron purges `PRESIGNED` records > 24h old and unreferenced `READY` assets > 48h old without an owning post/story/message/course/ad.
4. **Private Signed Delivery**: DM attachments, private-account media, and enrolled LMS media serve via CloudFront/R2 HMAC-signed URLs (`TTL 15m`) scoped to authorized sessions.

---

## 6. Dual-Theme UI Parity Notes

- Media previews across `F01`, `F02`, `S01`, `S03`, `V04`, `C02` render rectangular frames with **`0px` corner radius** (`rounded-none`), paired with `12px` vertical spacing to metadata/captions.
- Placeholder skeletons during signed-URL/image decode use `#E6E8EB` / `#ECEEF1` (Light) and `#1E2733` / `#252A30` (Dark) with flat solid pulse (no shimmer gradients).
