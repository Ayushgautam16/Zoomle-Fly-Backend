# Puzzles, Tasks & Quiz Challenges Architecture (Section 14A) — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Section 14A (Retained at no extra cost): Interactive Puzzles, Daily/Weekly Engagement Tasks, Quiz Challenges, Points/Streaks/Leaderboards (`EV01`/`EV03` + `PZ01`)  
**Excluded Scope**: Internal Transferable Cash Wallet, Cash Withdrawals, Real-Money Gambling/Betting, Advanced Proctored Exams

---

## 1. Purpose & Non-Monetary Reward Boundaries

Section 14A provides an **in-app engagement & gamification hub** featuring:
1. **Interactive Puzzles**: Word/logic/trivia/image-pair puzzles published by Super Admin with scheduled active windows (`starts_at` .. `ends_at`).
2. **Engagement Tasks**: Platform activity challenges (e.g., *"Complete 1 lesson"*, *"Post in a community"*, *"Maintain a 5-day check-in streak"*) verified automatically via domain events.
3. **Quiz Challenges**: Timed or untimed multi-question trivia/knowledge quizzes (distinct from LMS `L04` course certification quizzes).
4. **Points, Streaks & Badges**: Users earn **non-monetary XP / Challenge Points** and digital profile badges (`challenge_badges`) displayed on leaderboards (`Daily`, `Weekly`, `All-Time`). Points are **non-transferable and non-withdrawable** (zero cash wallet).

---

## 2. Workflows & State Machines

### 2.1 Challenge & Submission Lifecycle

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED: Super Admin creates Puzzle/Quiz/Task
    SCHEDULED --> ACTIVE: starts_at reached
    ACTIVE --> ENDED: ends_at reached (submissions rejected)
```

### 2.2 Anti-Cheat Puzzle / Quiz Attempt Workflow
1. **Start Attempt (`POST /api/v1/challenges/:challengeId/start`)**:
   - Checks challenge `status = 'ACTIVE'` and user hasn't exceeded `max_attempts` (default `1` for scored quizzes/puzzles).
   - Creates `challenge_attempts` row with `started_at = now()`, `expires_at = started_at + time_limit_sec`, and returns questions/puzzle board **without** solution keys.
2. **Submit Attempt (`POST /api/v1/challenges/:challengeId/submit`)**:
   - Requires `Idempotency-Key`.
   - Enforces `now() <= attempt.expires_at + 5s` (network grace).
   - Evaluates answers server-side against `solution_payload_json` (exact match for puzzles, answer-key comparison for quizzes).
   - Inside PostgreSQL transaction:
     - Updates `challenge_attempts` (`score`, `points_awarded`, `completed_at`).
     - Inserts immutable ledger entry in `user_points_ledger` (`UNIQUE (user_id, source_type, source_id)` preventing double-crediting!).
     - Updates `user_challenge_stats` (`total_points`, `current_streak_days`, `longest_streak_days`) and Redis sorted set `leaderboard:weekly:<yyyy-ww>`.
3. **Event-Driven Task Completion**:
   - BullMQ consumer `challenges.task-tracker` listens to domain events (`post.created`, `lesson.completed`, `event.registered`) and increments `user_task_progress` atomically; once `current_count >= target_count`, credits points idempotently.

---

## 3. REST API Contract (`/api/v1/challenges/*`)

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/challenges` | Required | No | `type=ALL\|PUZZLE\|TASK\|QUIZ`, `locale?`, `cursor?` | `200` `{ activeTasks: TaskDto[], puzzlesAndQuizzes: ChallengeSummaryDto[], myStats: UserStatsDto }` |
| `GET /api/v1/challenges/:id` | Required | No | — | `200` `ChallengeDetailDto` |
| `POST /api/v1/challenges/:id/start` | Required | Required | — | `201` `{ attemptId, expiresAt, payload }` |
| `POST /api/v1/challenges/:id/submit` | Required | Required | `attemptId`, `answersJson` | `200` `{ correctCount, totalCount, pointsAwarded, badgeUnlocked? }` |
| `GET /api/v1/challenges/leaderboard` | Required | No | `window=WEEKLY\|ALL_TIME`, `country?`, `cursor?` | `200` `{ entries: LeaderboardEntryDto[], myRank }` |
| `GET /api/v1/challenges/me/badges` | Required | No | — | `200` `BadgeDto[]` |

*Challenge authoring & task configuration routes live under `/api/v1/admin/challenges/*`.*

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE challenges (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_type    VARCHAR(16) NOT NULL CHECK (challenge_type IN ('PUZZLE', 'QUIZ', 'TASK')),
  title             VARCHAR(160) NOT NULL,
  description       VARCHAR(1500) NOT NULL,
  locale            VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi', 'ne')),
  difficulty        VARCHAR(16) NOT NULL DEFAULT 'MEDIUM' CHECK (difficulty IN ('EASY', 'MEDIUM', 'HARD')),
  points_reward     INTEGER NOT NULL CHECK (points_reward BETWEEN 1 AND 10000),
  time_limit_sec    INTEGER CHECK (time_limit_sec IS NULL OR time_limit_sec >= 15),
  max_attempts      SMALLINT NOT NULL DEFAULT 1 CHECK (max_attempts >= 1),
  prompt_json       JSONB NOT NULL,
  solution_json     JSONB NOT NULL,
  task_event_type   VARCHAR(40),
  task_target_count INTEGER CHECK (task_target_count IS NULL OR task_target_count >= 1),
  status            VARCHAR(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'ENDED', 'ARCHIVED')),
  starts_at         TIMESTAMPTZ NOT NULL,
  ends_at           TIMESTAMPTZ NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_challenge_dates CHECK (ends_at > starts_at)
);

CREATE TABLE challenge_attempts (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id    UUID NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attempt_number  SMALLINT NOT NULL DEFAULT 1,
  status          VARCHAR(16) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'SUBMITTED', 'EXPIRED')),
  answers_json    JSONB,
  score           INTEGER NOT NULL DEFAULT 0,
  points_awarded  INTEGER NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at      TIMESTAMPTZ,
  submitted_at    TIMESTAMPTZ,
  UNIQUE (challenge_id, user_id, attempt_number)
);

CREATE TABLE user_points_ledger (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_type     VARCHAR(24) NOT NULL CHECK (source_type IN ('PUZZLE', 'QUIZ', 'TASK', 'STREAK_BONUS', 'ADMIN_ADJUST')),
  source_id       UUID NOT NULL,
  points_delta    INTEGER NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, source_type, source_id)
);

CREATE TABLE user_challenge_stats (
  user_id              UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  total_points         BIGINT NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  current_streak_days  INTEGER NOT NULL DEFAULT 0 CHECK (current_streak_days >= 0),
  longest_streak_days  INTEGER NOT NULL DEFAULT 0 CHECK (longest_streak_days >= 0),
  last_activity_date   DATE
);
```

---

## 5. Security & Anti-Abuse Guardrails

1. **Zero Client Scoring**: `solution_json` is stripped at the repository/DTO mapper layer; client never sees correct puzzle moves or quiz answers prior to submission.
2. **Idempotent Ledger**: `UNIQUE (user_id, source_type, source_id)` prevents replay attacks from awarding duplicate challenge points.
3. **No Cash Conversion**: Points exist solely for in-app badges & leaderboards; APIs never expose withdrawal, payout, or peer-to-peer point transfer endpoints.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `EV01 Events & Challenges Hub` (`143882587b8e4e22bf5712b375a833ee`), `EV03 Challenge Detail & Entries` (`30ff9c788e684e45852a7ccb061b3da0`).
- **Gap Screens**:
  - `PZ01 Puzzles, Tasks & Quiz Challenges Hub` (dedicated Light & Dark screens separating Puzzles/Tasks/Quiz Challenges & Weekly Leaderboard cleanly from Event RSVPs, as required by Revised Quotation Section 14A).
- **Parity Rules**: Crisp editorial tables for leaderboards (`1px` `#E3E8EF` / `#273244` row rules, zero arcade neon gradients), `48px` answer option touch targets, timer badge in `#1756D1` / `#3B82F6` transitioning to `#BA1A1A` / `#EF4444` under 15 seconds remaining.
