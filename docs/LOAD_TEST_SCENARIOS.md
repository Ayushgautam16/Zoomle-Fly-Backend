# Zoomle Fly — Load Test Scenarios (k6 & Socket.IO)

**Document Status**: Phase 1 Engineering Specification  
**Tooling**: `k6` (HTTP + WebSocket scenarios) executed against Staging environment mirroring production Postgres, Redis, and R2 topology.

---

## 1. Execution Tiers

| Tier | Concurrent Virtual Users (VUs) | Duration | Purpose |
| :--- | :---: | :---: | :--- |
| **Smoke** | 20 VUs | 2 min | Validate scripts & baseline zero-error run |
| **Nominal Peak** | 500 VUs | 15 min | Simulate 10k–25k registered users peak evening load |
| **Stress / Burst** | 1,500 VUs (spike to 2,500) | 20 min | Simulate 50k–100k user launch spike & viral reel surge |
| **Soak / Endurance** | 400 VUs | 2 hours | Detect Postgres connection leaks, Redis memory creep, WS fd leaks |

---

## 2. Core Load Test Scenarios

### Scenario L1 — Home Feed, Stories & Native Ad Config Read Storm
- **Mix**: 70% `GET /api/v1/feed/home?cursor=...`, 20% `GET /api/v1/stories/tray`, 10% `GET /api/v1/ads/config`.
- **Target**: 1,500 req/sec sustained.
- **Pass Criteria**: `http_req_failed < 0.1%`, `p95 < 150ms`, Redis hit ratio `> 85%`, DB CPU `< 65%`.

### Scenario L2 — Reels Burst & Custom Ad Impression Deduplication
- **Mix**: 65% `GET /api/v1/reels/feed`, 25% `POST /api/v1/reels/:id/view`, 10% `POST /api/v1/ads/custom/:id/impression`.
- **Target**: 1,000 req/sec.
- **Pass Criteria**: Impression deduplication in Redis holds DB write amplification `< 5%`; zero dropped watch-history updates.

### Scenario L3 — 1-to-1 Real-Time Messaging Fan-In (`Socket.IO`)
- **Mix**: 1,000 simultaneous WebSocket connections (500 active 1-to-1 chat pairs), each sending 1 message every 3 seconds + typing indicators.
- **Target**: ~330 messages/sec persisted to Postgres + routed via `@socket.io/redis-adapter` across 2+ API replicas.
- **Pass Criteria**: `ws_message_delivery_p95 < 100ms`, `0` lost messages, `0` unintended cross-conversation broadcasts.

### Scenario L4 — Atomic Event Capacity Stampede
- **Setup**: 1 Event with `capacity = 50`.
- **Burst**: 500 VUs fire `POST /api/v1/events/:id/register` simultaneously within 1 second (`k6` `shared-iterations` + `barrier`).
- **Pass Criteria**:
  - Exactly `50` HTTP `201 Created` responses.
  - Exactly `450` HTTP `409 Conflict` (`EVENT_CAPACITY_FULL`) responses.
  - Zero `500` deadlocks/timeouts; DB `registered_count == 50`.

### Scenario L5 — Section 14A Quiz Launch & Concurrent Submissions
- **Setup**: Live Quiz Challenge published; 1,000 VUs call `POST /challenges/:id/start` then `POST /challenges/:id/submit`.
- **Pass Criteria**: `p95 < 250ms`; duplicate submissions from same VU rejected cleanly (`409`); leaderboard sorted accurately.

### Scenario L6 — Payment Webhook & AdMob SSV Callback Flood
- **Setup**: Mixed `POST /payments/webhooks/razorpay` (valid + duplicate replays) and `GET /ads/admob/ssv/callback` (valid ECDSA signatures + duplicate `transaction_id`).
- **Burst**: 300 req/sec for 5 min.
- **Pass Criteria**: Zero double-credited subscriptions or ad-free minutes; SSV public key cache prevents outbound fetches to `gstatic.com` per request (`<= 1` fetch/hour).

### Scenario L7 — Media Upload & FFmpeg Transcode Queue Saturation
- **Setup**: 50 VUs concurrently request presigned R2 URLs, upload 15s test MP4s, and trigger `POST /media/complete`.
- **Pass Criteria**: API response stays `< 150ms` while `apps/media-worker` drains BullMQ queue smoothly without OOM or API latency degradation.

---

## 3. Abort & Failure Gates

A load test run is marked **FAILED** if any of the following occur:
1. Unhandled `5xx` rate `> 0.1%`.
2. Any financial, event capacity, or SSV reward race condition detected.
3. API container memory grows monotonically across the 2-hour soak test (`> 15%` slope after warmup).
4. Postgres connection pool exhaustion (`FATAL: sorry, too many clients already`).
