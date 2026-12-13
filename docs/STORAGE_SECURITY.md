# Storage Security Architecture (S3 / R2 & Media Worker Isolation)

> **Status**: Phase 1 Architecture & Specification  
> **Scope**: Object Storage Access Control, Upload Validation, FFmpeg Media Sanitization & Signed Delivery  
> **Applies To**: `Zoomle-Fly-Backend` (`apps/api`, `apps/media-worker`), `Zoomle-Fly-Web`, `Zoomle-Fly-Mobile`

---

## 1. Storage Topology & Bucket Isolation

Zoomle Fly uses S3-compatible Object Storage (**Cloudflare R2** `$0.015/GB-mo, $0 egress` or **AWS S3**) organized into strict security prefixes (or separate buckets):

| Prefix / Bucket | Visibility Policy | Contents |
|---|---|---|
| `quarantine/` | **Private** (No public/CDN access ever) | Raw unverified client uploads directly from presigned `PUT` URLs |
| `public-media/` | **Private Bucket -> CDN Origin Access Control (OAC)** | Sanitized, EXIF-stripped, transcoded avatars, public posts, reels, long videos, approved custom ad creatives |
| `private-media/` | **Strictly Private** (Signed URLs / Signed Cookies only) | 1-to-1 chat attachments, private-account posts/stories, LMS paid/enrolled course media, unpublished draft ad creatives |
| `exports/` | **Strictly Private** (24h lifecycle auto-delete) | User GDPR/data exports, finance CSV exports |
| `backups/` | **Immutable / Object Lock** | Encrypted PostgreSQL WAL & snapshot archives |

**Default Deny**: Public bucket listing (`s3:ListBucket`) and unauthenticated `s3:GetObject` are disabled globally.

---

## 2. Secure Direct-to-Storage Upload Flow

Large user media never buffers through NestJS API memory:

```
Client (Web/Mobile)              Zoomle-Fly-Backend (API)           S3/R2 (quarantine/)         media-worker
        |                                   |                                |                        |
 1. POST /api/v1/media/upload-intent ------>|                                |                        |
    { purpose, mimeType, sizeBytes, sha256 }|                                |                        |
        |                        2. Validate quota, MIME allowlist,          |                        |
        |                           size cap; INSERT media_assets (PENDING)  |                        |
        |                        3. Generate Presigned PUT URL               |                        |
        |                           (Content-Type + Content-Length exact)    |                        |
        |<-- 4. { assetId, uploadUrl, expiresIn: 300s }                      |                        |
        |                                   |                                |                        |
 5. HTTP PUT binary directly to S3/R2 -------------------------------------->|                        |
        |                                   |                                |                        |
 6. POST /api/v1/media/:assetId/complete -->|                                |                        |
        |                        7. HEAD object in S3; enqueue BullMQ job ----------------------------|
        |                                   |                                |                        |
        |                                   |                                |<-- 8. Stream & Inspect |
        |                                   |                                |    (Magic bytes,      |
        |                                   |                                |     ffprobe, strip     |
        |                                   |                                |     EXIF, transcode)   |
        |                                   |                                |                        |
        |                                   |                                |--- 9. Write clean ---->|
        |                                   |                                |    to public/private   |
        |                                   |<-- 10. Mark media_assets READY |    & delete quarantine |
```

### 2.1 Upload Allowlists & Hard Size Limits
| Purpose | Allowed MIME Types (Verified by Magic Bytes!) | Max Size |
|---|---|---|
| `AVATAR` / `BANNER` | `image/jpeg`, `image/png`, `image/webp` | `5 MB` |
| `POST_IMAGE` / `AD_IMAGE` / `STORY_IMAGE` | `image/jpeg`, `image/png`, `image/webp` | `10 MB` |
| `REEL_VIDEO` / `STORY_VIDEO` / `AD_VIDEO` | `video/mp4`, `video/quicktime` | `100 MB` (Stories/Ads `50 MB`) |
| `LONG_VIDEO` / `COURSE_VIDEO` | `video/mp4`, `video/quicktime`, `video/webm` | `1 GB` (multipart presigned) |
| `CHAT_ATTACHMENT` | `image/*` (above), `video/mp4`, `application/pdf` (safe download headers only) | `25 MB` |

- **Explicitly Blocked**: `image/svg+xml` (stored XSS risk), `text/html`, executables (`.exe`, `.apk`, `.sh`, `.js`), archives (`.zip`) in general UGC media slots.

---

## 3. Isolated `media-worker` Sanitization & Sandboxing

Because `FFmpeg` and image decoders parse untrusted binary streams (historically high-CVE attack surface):
1. **Container Hardening**: `apps/media-worker` runs in an isolated container with:
   - Non-root UID/GID, read-only root filesystem (`/tmp` mounted `noexec,nosuid,nodev` size-capped),
   - Dropped Linux capabilities (`cap_drop: [ALL]`), `no-new-privileges:true`,
   - Strict CPU/RAM cgroups and per-job execution timeout (`30s` images, `300s` videos).
2. **Magic-Byte Inspection**: Verify actual file header bytes (`file-type`) match declared MIME type before invoking FFmpeg/Sharp. Reject mismatches and delete quarantine object immediately.
3. **Metadata & EXIF Stripping**: Re-encode images via Sharp/libvips stripping all EXIF (GPS coordinates, camera serial), IPTC, and ICC profiles (optionally keeping safe sRGB profile).
4. **FFmpeg Safe Flags**: Disable network protocol handlers (`-protocol_whitelist file,pipe` — blocks SSRF via HLS/M3U8 playlists inside uploaded `.mp4`!), inspect stream counts/dimensions via `ffprobe` (`max 4096x4096`, `max duration` per surface) before transcoding.
5. **Safe Content-Disposition**: Any downloadable document (`application/pdf` in chat/LMS) is served with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff` from a sandboxed storage/CDN domain distinct from `customer-web` and `super-admin` origins.

---

## 4. Private Media Authorization & Lifecycle Cleanup

- Accessing `private-media/` assets (`1-to-1 chat`, `private accounts`, `LMS lessons`) NEVER returns raw permanent bucket URLs.
- Backend verifies ownership/enrollment/follower status on `GET /api/v1/media/:assetId/access-url` and returns a short-lived (`300s`) presigned `GET` URL (or signed CDN URL).
- **Orphan & Quarantine Sweeper**: Storage lifecycle rules + BullMQ cleanup job automatically purge:
  - Uncompleted `quarantine/` uploads older than `24 hours`,
  - Deleted post/story/user media objects within `24–72 hours` of soft-delete purge.
