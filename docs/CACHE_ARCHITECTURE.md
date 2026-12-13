# Zoomle Fly — Cache Architecture (Redis 7+)

## 1. Roles of Redis in Zoomle Fly

Redis 7+ serves four distinct operational roles in `Zoomle-Fly-Backend`:
1. **Low-Latency Application Cache** (`cache-aside` with deterministic TTLs & explicit invalidation).
2. **Distributed Rate Limiting & Idempotency Store** (sliding window counters & `Idempotency-Key` response cache).
3. **Socket.IO Pub/Sub & Presence** (`@socket.io/redis-adapter` + ephemeral online presence keys).
4. **BullMQ Job Broker** (dedicated Redis key prefix / logical DB isolation for queue durability).

> **Reliability Rule**: Cache misses or transient Redis cache-key evictions must degrade gracefully by falling back to PostgreSQL (`cache-aside`) rather than failing user reads. BullMQ and Rate-Limit Redis connections should configure `maxmemory-policy noeviction` on the queue instance (or separate logical instances in production) so queued jobs are never evicted under memory pressure.

---

## 2. Key Namespace & TTL Registry

| Key Pattern | Value Type | TTL | Invalidation / Update Trigger |
| :--- | :--- | :--- | :--- |
| `zf:admob:config` | JSON (`admob_config` singleton) | 5 min | Explicitly invalidated on `PUT /api/v1/admin/admob/config` |
| `zf:admob:ssv:keys` | JSON (Google ECDSA P-256 keys from `gstatic`) | 12 hours | Refreshed on cache miss or unknown `key_id` |
| `zf:entitlement:{userId}` | JSON (`tier`, `adFreeAll`, `aiDailyLimit`, `adFreeReelsUntil`) | 2 min | Invalidated immediately on IAP verify, payment capture, or SSV pass grant |
| `zf:blocks:{userId}` | Set of blocked/blocking `userId`s | 10 min | Invalidated on `POST/DELETE /users/:id/block` |
| `zf:feed:explore:{lang}:{cat}` | JSON page 1 IDs | 60 sec | Short TTL expiration (high write throughput) |
| `zf:profile:{handleLower}` | JSON public profile summary | 3 min | Invalidated on `PATCH /users/me` or follow count change |
| `zf:sub:plans` | JSON active subscription plans (INR/NPR/IAP) | 15 min | Invalidated on Admin plan update |
| `zf:custom-ads:active:{placement}` | JSON active approved custom ad campaigns | 2 min | Invalidated on campaign review/pause/complete |
| `zf:ai:quota:{userId}:{YYYY-MM-DD}` | Integer prompt count | 26 hours | Atomic `INCR` synced alongside `ai_usage_quotas` |
| `zf:ratelimit:{scope}:{id}` | Sorted Set / Sliding counter | Window (60s–900s) | Auto-expires at end of window |
| `zf:idemp:{userId}:{method}:{path}:{key}` | JSON `{ status, body }` | 24 hours | Written on first successful completion |
| `zf:presence:{userId}` | `"1"` | 45 sec | Refreshed by Socket.IO `presence.ping` |

---

## 3. Cache Stampede & Penetration Protections
1. **Single-Flight Coalescing**: Hot global keys (`zf:admob:ssv:keys`, `zf:admob:config`, `zf:feed:explore`) use in-process/Redis promise coalescing so 1,000 concurrent requests on expiry trigger **only one** origin fetch/DB query.
2. **Negative Caching**: Lookups for non-existent `@handle` profiles store a short `30s` sentinel (`"__NULL__"`) to prevent repeated PostgreSQL lookups from bot scraping.
3. **Never Cache Sensitive Financial Ledgers or Private Messages**: `payment_orders`, `currency_ledgers`, `messages`, and `admin_audit_logs` are read directly from PostgreSQL to prevent stale financial or privacy state.
