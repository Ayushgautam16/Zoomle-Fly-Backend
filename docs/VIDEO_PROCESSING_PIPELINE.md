# Video Processing Pipeline — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Feed Video, 24h Video Stories, Reels (≤ 90s), Long Videos (up to 60m), Course Lesson Videos (`media-worker`)  
**Excluded Scope**: Live Video Streaming, Live Classes, WebRTC Video Calling

---

## 1. Purpose & Pipeline Architecture

The `apps/media-worker` service (deployed as an isolated Docker container with `FFmpeg` + `ffprobe` and non-root execution) asynchronously transforms user-uploaded raw video into adaptive HLS (`.m3u8` + `.ts`/fMP4 segments) and poster thumbnails.

### Provider Strategy (Configurable via `VIDEO_PROVIDER`)
1. **Self-Hosted Isolated `media-worker` (Default for Launch Cost Control)**:
   - Runs BullMQ consumers on queue `media.transcode` using FFmpeg 7+ inside `apps/media-worker` (isolated from `apps/api` CPU/memory).
   - Writes HLS output back to S3 / Cloudflare R2 (`$0.015/GB-mo`, `$0` egress via R2).
2. **Cloudflare Stream Adapter (Optional Scale Toggle)**:
   - Implement behind `IVideoTranscoderProvider` interface (`$5 / 1,000 min stored + $1 / 1,000 min delivered`) so switching providers requires zero API contract changes.

---

## 2. Transcoding Profiles & State Machine

### 2.1 Job Processing State Machine

```mermaid
stateDiagram-v2
    [*] --> QUEUED: POST /api/v1/media/complete
    QUEUED --> VALIDATING: Worker pulls BullMQ job
    VALIDATING --> TRANSCODING: ffprobe magic bytes, codec & duration OK
    VALIDATING --> REJECTED: Corrupt / exceeds max duration / malware
    TRANSCODING --> PACKAGING_HLS: Adaptive ladders encoded
    PACKAGING_HLS --> UPLOADING_OUTPUT: Master playlist + poster uploaded
    UPLOADING_OUTPUT --> READY: DB updated + domain event emitted
    TRANSCODING --> RETRYING: Transient worker error (attempts < 3)
    RETRYING --> TRANSCODING: Exponential backoff
    RETRYING --> FAILED: Max attempts exhausted (DLQ + user retry UI)
```

### 2.2 Encoding Ladder Specifications

| Context | Max Duration | Max Source Size | Output Aspect / Ladder | Audio | Segment Length |
|---|---|---|---|---|---|
| **Story Video** | `30s` | `100 MB` | `720×1280` (2.2 Mbps), `480×854` (1.0 Mbps) | AAC-LC 96 kbps | `2s` |
| **Reel (Short Video)** | `90s` | `250 MB` | `1080×1920` (4.5 Mbps), `720×1280` (2.2 Mbps), `480×854` (900 kbps) | AAC-LC 128 kbps | `2s` |
| **Feed Video Post** | `10 min` | `500 MB` | `1080p` (4.5 Mbps), `720p` (2.2 Mbps), `480p` (900 kbps), `360p` (500 kbps) | AAC-LC 128 kbps | `4s` |
| **Long Video / LMS Lesson** | `60 min` | `2 GB` | `1080p` (5.0 Mbps), `720p` (2.4 Mbps), `480p` (1.0 Mbps), `360p` (500 kbps) | AAC-LC 128 kbps | `6s` |

- **Poster & Sprite Extraction**: Generates `poster.jpg` (first non-black frame at `t = 1s` or `0s`, `0px` corners, WebP + JPEG fallback) and seek preview thumbnails every `10s` for Long Videos & LMS lessons.
- **Metadata Stripping**: FFmpeg runs `-map_metadata -1` to strip GPS coordinates, EXIF device serials, and camera PII from output streams.

---

## 3. Internal Job & Webhook Contracts

### 3.1 BullMQ Job Payload (`media.transcode`)
```json
{
  "mediaId": "uuid",
  "ownerId": "uuid",
  "usageContext": "REEL",
  "quarantineBucket": "zf-quarantine",
  "quarantineKey": "raw/2026/12/uuid.mp4",
  "maxDurationSec": 90,
  "correlationId": "req_01J..."
}
```

### 3.2 Progress & Completion Events
- Worker publishes progress (`0%..100%`) to Redis Pub/Sub channel `media:progress:<mediaId>`.
- `apps/api` WebSocket gateway forwards `media:job_update` (`{ mediaId, status, progressPct, errorCode? }`) exclusively to `ownerId`'s socket room.
- On `READY`, `apps/api` transactional handler transitions dependent entity (`posts`, `stories`, `reels`, `videos`, or `course_lessons`) from `PROCESSING` → `PUBLISHED`/`ACTIVE` and sends a push/in-app notification if upload took > 15s.

---

## 4. Database Schema (`media_processing_jobs`)

```sql
CREATE TABLE media_processing_jobs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_id        UUID NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  provider        VARCHAR(24) NOT NULL DEFAULT 'FFMPEG_WORKER' CHECK (provider IN ('FFMPEG_WORKER', 'CLOUDFLARE_STREAM')),
  status          VARCHAR(24) NOT NULL DEFAULT 'QUEUED'
                  CHECK (status IN ('QUEUED', 'VALIDATING', 'TRANSCODING', 'PACKAGING', 'READY', 'FAILED', 'REJECTED')),
  progress_pct    SMALLINT NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  attempts        SMALLINT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  duration_ms     INTEGER,
  width           INTEGER,
  height          INTEGER,
  video_codec     VARCHAR(32),
  audio_codec     VARCHAR(32),
  error_code      VARCHAR(64),
  error_detail    TEXT,
  started_at      TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_media_jobs_status ON media_processing_jobs (status, created_at ASC);
```

---

## 5. Security & Resource Hardening

1. **Container Isolation**: `apps/media-worker` runs with `--cap-drop=ALL`, read-only rootfs except `/tmp/transcode`, strict memory (`2GB`–`4GB`) and CPU limits, and FFmpeg `-protocol_whitelist file,pipe` (disabling `http`, `tcp`, `concat` external network fetches inside FFmpeg to prevent SSRF via malicious `.m3u8` / `.mov` atom references!).
2. **Bomb & Polyglot Defense**: `ffprobe` inspects container before transcode, enforces pixel dimension cap (`<= 4096×4096`), frame rate cap (`<= 120 fps`), and `timeout` proportional to max allowed duration so malformed zip/video bombs cannot stall workers.
3. **Quarantine First**: Unverified uploads sit in `zf-quarantine` (zero public/CDN access) until validated and transcoded to `zf-public`/`zf-private` buckets.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `F02 Upload Progress & Failure States` (`3acd979a9cca45ddb2be08ce238e716a`) — upload bar, transcoding status badge, retry button (`48px` height).
  - `S04 Reel Upload, Processing & Retry` (`c864f7aa63e74741b90f90be9f1991e5`) — vertical preview placeholder + retry CTA.
  - `V04 Video Upload & Metadata` (`092b04c6144c4327a59ee4850b4883e3`) — long video upload, thumbnail selection, channel assignment.
- **Parity Rules**: Progress tracks use `#1756D1` (Light) / `#3B82F6` (Dark) over `#E3E8EF` / `#273244` track background; error states use `#BA1A1A` / `#EF4444`; zero heavy shadows on upload banners.
