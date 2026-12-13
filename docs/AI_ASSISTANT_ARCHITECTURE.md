# AI Assistant Architecture ("Dalle" Text AI) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — **Dalle** Text AI Assistant (`AI01`)  
**Excluded Scope**: AI Image Generation, Voice-Based AI Assistant, Custom AI Model Training / Fine-Tuning

---

## 1. Purpose & Functional Scope

**Dalle** is Zoomle Fly's in-app **text-only conversational AI assistant** helping members draft captions, summarize articles/lessons, brainstorm community topics, ask general Q&A, and converse fluently in **English (`en`), Hindi (`hi`), and Nepali (`ne`)**.
- **Strict Scope Boundaries**:
  - **Text-in / Text-out ONLY** (no image generation, no TTS/STT voice mode, no file/PDF upload training, no custom fine-tuning).
  - **Server-Proxied Provider**: Mobile and Web NEVER hold LLM API keys; all requests route through `apps/api` → `IAiTextProvider` (configurable upstream e.g. Gemini API / OpenAI-compatible text endpoint via server env secrets).
  - **Usage Quotas**: Free tier daily message cap (e.g., `20` prompts/day, configurable in Super Admin) vs Premium Subscription expanded cap (e.g., `200` prompts/day).

---

## 2. Conversation & Streaming Workflow

### 2.1 AI Turn State Machine

```mermaid
stateDiagram-v2
    [*] --> VALIDATING_QUOTA: POST /api/v1/ai/sessions/:id/messages
    VALIDATING_QUOTA --> REJECTED_QUOTA: Daily limit exceeded (429 AI_QUOTA_EXCEEDED)
    VALIDATING_QUOTA --> SAFETY_PRECHECK: Prompt moderation & length OK
    SAFETY_PRECHECK --> BLOCKED_SAFETY: Self-harm / CSAM / disallowed prompt
    SAFETY_PRECHECK --> STREAMING_RESPONSE: Upstream LLM stream opened (SSE)
    STREAMING_RESPONSE --> COMPLETED: Tokens persisted & quota committed
    STREAMING_RESPONSE --> FAILED_UPSTREAM: Provider timeout / error (quota NOT charged)
```

### 2.2 Streaming & Persistence Flow
1. Client sends `POST /api/v1/ai/sessions/:sessionId/messages` with `Idempotency-Key`, `promptText` (max `2,000` chars), and `Accept: text/event-stream` (or JSON fallback for mobile background).
2. Backend checks Redis sliding quota `ai:quota:<userId>:<yyyy-mm-dd>` against user's plan entitlement (`FREE` vs `PREMIUM`).
3. Backend prepends a hardened **system prompt** enforcing:
   - Identity: *"You are Dalle, the text assistant inside Zoomle Fly."*
   - Respond in user's prompt language (`en`, `hi`, or `ne` Devanagari) unless asked otherwise.
   - Refuse requests for image generation, voice synthesis, or private platform user data.
   - Include only last `10` turns (`max 6,000` context tokens) from `ai_messages` to bound cost and latency.
4. Streams `event: delta` chunks (`{ text }`) over SSE, followed by `event: done` (`{ messageId, remainingQuota }`), and commits user + assistant messages inside PostgreSQL only on clean completion (failed upstream calls do not decrement quota!).

---

## 3. REST API Contract (`/api/v1/ai/*`)

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/ai/quota` | Required | No | — | `200` `{ planTier, dailyLimit, usedToday, resetsAt }` |
| `GET /api/v1/ai/sessions` | Required | No | `cursor?`, `limit=20` | `200` Paginated `AiSessionDto[]` |
| `POST /api/v1/ai/sessions` | Required | Required | `title?`, `locale?` | `201` `AiSessionDto` |
| `GET /api/v1/ai/sessions/:sessionId/messages` | Required (Owner) | No | `cursor?`, `limit=30` | `200` Paginated `AiMessageDto[]` |
| `POST /api/v1/ai/sessions/:sessionId/messages` | Required (Owner) | Required | `promptText` | `200` SSE Stream (`delta`, `done`, `error`) or JSON |
| `DELETE /api/v1/ai/sessions/:sessionId` | Required (Owner) | No | — | `204` No Content |

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE ai_sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       VARCHAR(120) NOT NULL DEFAULT 'New Chat',
  locale      VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi', 'ne')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_sessions_user ON ai_sessions (user_id, updated_at DESC);

CREATE TABLE ai_messages (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    UUID NOT NULL REFERENCES ai_sessions(id) ON DELETE CASCADE,
  role          VARCHAR(16) NOT NULL CHECK (role IN ('USER', 'ASSISTANT')),
  content_text  TEXT NOT NULL CHECK (LENGTH(TRIM(content_text)) > 0),
  token_count   INTEGER NOT NULL DEFAULT 0 CHECK (token_count >= 0),
  safety_flag   BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE ai_daily_usage (
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  usage_date     DATE NOT NULL,
  requests_count INTEGER NOT NULL DEFAULT 0 CHECK (requests_count >= 0),
  tokens_total   INTEGER NOT NULL DEFAULT 0 CHECK (tokens_total >= 0),
  PRIMARY KEY (user_id, usage_date)
);
```

---

## 5. Security & Cost Guardrails

1. **Server-Side Secrets Only**: LLM provider API keys (`AI_PROVIDER_API_KEY`) live solely in `apps/api` env; fail closed (`503 AI_UNAVAILABLE`) if unconfigured.
2. **Prompt Injection & PII Isolation**: `Dalle` has **zero** tool access to database queries, other users' profiles, private DMs, or admin actions.
3. **Owner-Only Session Access**: Every `ai_sessions` lookup checks `WHERE id = $1 AND user_id = $2`.
4. **Upstream Circuit Breaker**: 15s first-token timeout + circuit breaker protecting against provider outages; token spend per day monitored via Pino structured metrics + Super Admin usage dashboard.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**: **Gap Screen `AI01` Dalle Text AI Assistant** (must be generated & built in both Light and Dark themes + Desktop Web panel).
- **UI Layout**:
  - Editorial chat layout matching `C02` restraint: user prompt bubbles in `#EAF1FF` (Light) / `#172554` (Dark); Dalle responses flush on `#FFFFFF` / `#161D26` with `1px` `#E3E8EF` / `#273244` dividers, copy-text button (`48px` touch target), remaining daily quota indicator in `metadata-sm` (`12px/16px`), and Devanagari script support (`Noto Sans Devanagari`) for Hindi/Nepali answers.
  - Strictly NO microphone/voice button and NO image-generation prompt button (excluded scope).
