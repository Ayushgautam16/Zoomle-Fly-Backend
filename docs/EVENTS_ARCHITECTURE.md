# Events Architecture (Creation, Atomic Capacity & RSVP) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Events (`EV01`, `EV02`, `EV04`): Event Creation, Discovery, Registration/RSVP, Atomic Capacity Enforcement, Attendee Management  
**Excluded Scope**: Paid Ticketing Marketplace / Live Event Video Streaming

---

## 1. Purpose & Functional Scope

Enables members and communities to host local or online community events (meetups, workshops, clean-up drives, cultural festivals across Nepal and India) with deterministic seat capacity guarantees.

### Key Capabilities
- **Discovery (`EV01`)**: Filter by city/region (`IN`, `NP`), category, date range (`Today`, `This Week`, `Upcoming`), or community.
- **Detail & RSVP (`EV02`)**: View schedule, venue/map text or virtual meeting link (revealed only to registered attendees when `hide_link_until_rsvp = true`), seat availability, and Going/Cancel RSVP action.
- **Event Creation & Attendee Roster (`EV04`)**: Host sets `capacity` (`null` = unlimited, or `>= 1`), `rsvp_deadline`, checks in attendees via registration code, and sends event update announcements.

---

## 2. Atomic Capacity & Registration Workflow

### 2.1 Event & Registration State Machines

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: POST /api/v1/events
    SCHEDULED --> CANCELLED: Host or Super Admin cancels
    SCHEDULED --> COMPLETED: end_at elapsed
```

```mermaid
stateDiagram-v2
    [*] --> REGISTERED: Atomic capacity check passes
    REGISTERED --> CANCELLED_BY_USER: User cancels RSVP (frees 1 seat atomically)
    REGISTERED --> REMOVED_BY_HOST: Host removes attendee
    REGISTERED --> CHECKED_IN: Host checks in attendee on event day
```

### 2.2 Concurrency-Safe RSVP Transaction (`POST /api/v1/events/:eventId/register`)
Under high concurrency (e.g., last 1 seat with 50 simultaneous taps), overbooking is prevented **at the database row level** inside a single PostgreSQL transaction:
1. Validate `Idempotency-Key`; if user already holds `status = 'REGISTERED'`, return `200` idempotently.
2. Execute conditional atomic update on `events`:
   ```sql
   UPDATE events
   SET registered_count = registered_count + 1
   WHERE id = $1
     AND status = 'SCHEDULED'
     AND start_at > now()
     AND (rsvp_deadline IS NULL OR rsvp_deadline > now())
     AND (capacity IS NULL OR registered_count < capacity)
   RETURNING id, registered_count, capacity;
   ```
3. If `0` rows updated: inspect reason (`EVENT_FULL`, `RSVP_CLOSED`, `EVENT_CANCELLED`) and return `409 EVENT_CAPACITY_FULL` (never `500`).
4. Insert into `event_registrations` (`UNIQUE (event_id, user_id)`), generate `check_in_code` (8-char alphanumeric), and enqueue `EVENT_RSVP_CONFIRMED` notification via transactional outbox.
5. On cancellation (`DELETE /api/v1/events/:eventId/register`), transition registration to `CANCELLED_BY_USER` and atomically decrement `registered_count = registered_count - 1` (guarded by `CHECK (registered_count >= 0)`).

---

## 3. REST API Contract (`/api/v1/events/*`)

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/events` | Required | No | `city?`, `country?`, `category?`, `timeframe?`, `communityId?`, `cursor?` | `200` Paginated `EventSummaryDto[]` |
| `POST /api/v1/events` | Required | Required | `title`, `description`, `category`, `mode` (`IN_PERSON`\|`ONLINE`), `venueAddress?`, `onlineLink?`, `city?`, `countryCode`, `startAt`, `endAt`, `capacity?`, `bannerMediaId?` | `201` `EventDto` |
| `GET /api/v1/events/:eventId` | Required | No | — | `200` `EventDetailDto` (masks `onlineLink` if not registered) |
| `PATCH /api/v1/events/:eventId` | Required (Host) | No | `title?`, `description?`, `startAt?`, `endAt?`, `capacity?` (`>= registered_count`) | `200` `EventDto` |
| `POST /api/v1/events/:eventId/cancel` | Required (Host/Admin) | No | `reason` | `200` `{ status: 'CANCELLED' }` |
| `POST /api/v1/events/:eventId/register` | Required | Required | — | `201` `EventRegistrationDto` |
| `DELETE /api/v1/events/:eventId/register` | Required | No | — | `204` No Content |
| `GET /api/v1/events/:eventId/attendees` | Required (Host) | No | `status?`, `cursor?` | `200` Paginated `EventAttendeeDto[]` |
| `POST /api/v1/events/:eventId/check-in` | Required (Host) | No | `registrationId` or `checkInCode` | `200` `{ checkedInAt }` |
| `GET /api/v1/events/me/attending` | Required | No | `upcomingOnly=true`, `cursor?` | `200` Paginated `EventSummaryDto[]` |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE events (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  community_id      UUID REFERENCES communities(id) ON DELETE SET NULL,
  title             VARCHAR(160) NOT NULL,
  description       VARCHAR(4000) NOT NULL,
  category          VARCHAR(40) NOT NULL,
  mode              VARCHAR(16) NOT NULL CHECK (mode IN ('IN_PERSON', 'ONLINE')),
  venue_address     VARCHAR(300),
  online_link       VARCHAR(500),
  city              VARCHAR(80),
  country_code      CHAR(2) NOT NULL CHECK (country_code IN ('IN', 'NP')),
  banner_media_id   UUID,
  start_at          TIMESTAMPTZ NOT NULL,
  end_at            TIMESTAMPTZ NOT NULL,
  rsvp_deadline     TIMESTAMPTZ,
  capacity          INTEGER CHECK (capacity IS NULL OR capacity >= 1),
  registered_count  INTEGER NOT NULL DEFAULT 0 CHECK (registered_count >= 0),
  status            VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN ('SCHEDULED', 'CANCELLED', 'COMPLETED')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_event_time_order CHECK (end_at > start_at),
  CONSTRAINT chk_event_capacity_bound CHECK (capacity IS NULL OR registered_count <= capacity)
);
CREATE INDEX idx_events_upcoming ON events (country_code, status, start_at ASC) WHERE status = 'SCHEDULED';

CREATE TABLE event_registrations (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id       UUID NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status         VARCHAR(24) NOT NULL DEFAULT 'REGISTERED'
                 CHECK (status IN ('REGISTERED', 'CHECKED_IN', 'CANCELLED_BY_USER', 'REMOVED_BY_HOST')),
  check_in_code  VARCHAR(12) NOT NULL,
  registered_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  checked_in_at  TIMESTAMPTZ,
  UNIQUE (event_id, user_id)
);
```

---

## 5. Security & Privacy Rules

1. **Attendee PII Protection**: Public viewers see only aggregate `registeredCount` and optional public mutual-friend avatars (respecting `user_blocks`); full attendee roster (`event_registrations`) is strictly gated to `event.host_id === req.user.id`.
2. **Online Link Gating**: `online_link` is stripped from `GET /api/v1/events/:id` unless caller is the host or holds `status IN ('REGISTERED', 'CHECKED_IN')`.
3. **Capacity Reduction Guard**: Host cannot reduce `capacity` below current `registered_count` (`409 CAPACITY_BELOW_REGISTERED`).

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `EV01 Events & Challenges Hub` (`143882587b8e4e22bf5712b375a833ee`), `EV02 Event Detail & RSVP` (`9e2d8d9fbef6495a94d9352aca5c0607`), `EV04 Create Event` (`611e7e596d8f40ee8a881812e25a69ea`).
- **Gap Screens**: Dark mode variants for `EV01`, `EV02`, `EV04`, Host Attendee Check-in modal (`EV05`), and Desktop Web Events layout (`W_EVENTS`).
- **Parity Rules**: Event banners use `0px` corner radius; seat capacity bars & RSVP buttons (`48px` min height) use `#1756D1` (Light) / `#3B82F6` (Dark); sold-out state disables CTA cleanly with `#526175` / `#94A3B8` label.
