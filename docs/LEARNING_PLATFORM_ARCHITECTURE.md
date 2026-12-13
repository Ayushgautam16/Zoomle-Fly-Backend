# Learning Management System (LMS) Architecture — Zoomle Fly

**Document Status**: Phase 1 Canonical Specification  
**Scope Alignment**: Revised ₹3,80,000 Quotation — Courses, Sections, Lessons, Enrollment, Progress Tracking, Basic Course Quizzes & Completion Certificates (`L01`–`L04`)  
**Excluded Scope**: Live Classes / Classroom Streaming, Advanced Proctored Examination Systems, Paid Course Checkout (courses are free/open or gated by standard platform rules; payments module covers Subscriptions & Custom Ads)

---

## 1. Purpose & Functional Scope

Zoomle Fly includes an integrated **self-paced Learning Platform** (`L01`–`L04`) enabling structured educational content:
- **Hierarchy**: `Course` → `Sections` (ordered modules) → `Lessons` (`VIDEO`, `ARTICLE`, or `DOWNLOADABLE_RESOURCE`) + optional `Module/Course Quiz`.
- **Learner Journey**: Browse Learn Hub (`L01`) → View Syllabus (`L02`) → Enroll → Watch/Read Lessons with resume & completion tracking (`L03`) → Pass Quiz (`L04`) → Earn verifiable Completion Achievement/Certificate.

---

## 2. Workflows & State Machines

### 2.1 Course & Enrollment Lifecycle

```mermaid
stateDiagram-v2
    [*] --> ENROLLED: POST /api/v1/courses/:id/enroll (0% progress)
    ENROLLED --> IN_PROGRESS: First lesson started/completed
    IN_PROGRESS --> COMPLETED: All required lessons completed + Quiz passed (if any)
    COMPLETED --> CERTIFICATE_ISSUED: Atomic certificate_code generated
```

### 2.2 Lesson Progress & Quiz Grading Flow
1. **Course Authoring**: Authorised educators / Super Admin (`SUPER_ADMIN` or approved instructor role flag on `courses.author_id`) publish courses in `DRAFT` → `PUBLISHED` state (`ARCHIVE` supported without breaking existing issued certificates).
2. **Enrollment (`POST /api/v1/courses/:courseId/enroll`)**: Idempotent enrollment inserts `course_enrollments` and increments `courses.enrolled_count` transactionally.
3. **Lesson Completion (`POST /api/v1/courses/:courseId/lessons/:lessonId/progress`)**:
   - Tracks `watched_sec` (for `VIDEO`) or `read_completed` (for `ARTICLE`).
   - Automatically marks lesson completed once `watched_sec >= 0.9 * duration_sec` or user taps "Mark Complete" on article lessons.
   - Recomputes `course_enrollments.progress_pct = round(completed_required / total_required * 100)`.
4. **Course Quiz & Certificate (`L04`)**:
   - Multiple-choice questions (`SINGLE_CHOICE` / `MULTI_CHOICE`) graded strictly **server-side** (`correct_option_ids` NEVER sent to client before submission!).
   - Passing score (e.g., `>= 70%`) + `100%` required lesson completion atomically issues a `course_certificates` record with unique verification slug (`ZF-CERT-YYYY-XXXXXX`) and triggers `LMS_CERTIFICATE_ISSUED` notification.

---

## 3. REST API Contract (`/api/v1/courses/*`)

| Method & Path | Auth | Idempotency | Request / Query | Response |
|---|---|---|---|---|
| `GET /api/v1/courses` | Required | No | `category?`, `level?`, `locale?`, `enrolledOnly?`, `cursor?` | `200` Paginated `CourseSummaryDto[]` |
| `GET /api/v1/courses/:courseId` | Required | No | — | `200` `CourseDetailDto` (syllabus sections, lesson titles, enrollment status) |
| `POST /api/v1/courses/:courseId/enroll` | Required | Required | — | `201` `EnrollmentDto` |
| `GET /api/v1/courses/:courseId/lessons/:lessonId` | Required (Enrolled) | No | — | `200` `LessonContentDto` (signed HLS video URL or sanitized Markdown/JSON article) |
| `POST /api/v1/courses/:courseId/lessons/:lessonId/progress` | Required (Enrolled) | No | `watchedSec?`, `completed?: boolean` | `200` `{ lessonCompleted, courseProgressPct }` |
| `GET /api/v1/courses/:courseId/quiz` | Required (Enrolled) | No | — | `200` `CourseQuizDto` (questions + options WITHOUT answer key) |
| `POST /api/v1/courses/:courseId/quiz/submit` | Required (Enrolled) | Required | `answers: [{ questionId, selectedOptionIds }]` | `200` `{ scorePct, passed, certificate? }` |
| `GET /api/v1/courses/certificates/me` | Required | No | — | `200` `CertificateDto[]` |
| `GET /api/v1/certificates/verify/:certificateCode` | Public | No | — | `200` `{ valid: true, recipientName, courseTitle, issuedAt }` |

*Admin / Course Management routes live under `/api/v1/admin/courses/*` (see Super Admin Panel).*

---

## 4. Database Schema & Constraints

```sql
CREATE TABLE courses (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id       UUID NOT NULL REFERENCES users(id),
  slug            VARCHAR(80) NOT NULL UNIQUE,
  title           VARCHAR(160) NOT NULL,
  summary         VARCHAR(1500) NOT NULL,
  category        VARCHAR(40) NOT NULL,
  level           VARCHAR(20) NOT NULL CHECK (level IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED')),
  locale          VARCHAR(5) NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'hi', 'ne')),
  thumbnail_id    UUID,
  status          VARCHAR(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  pass_score_pct  SMALLINT NOT NULL DEFAULT 70 CHECK (pass_score_pct BETWEEN 1 AND 100),
  enrolled_count  INTEGER NOT NULL DEFAULT 0 CHECK (enrolled_count >= 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE course_sections (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title       VARCHAR(140) NOT NULL,
  sort_order  INTEGER NOT NULL CHECK (sort_order >= 0),
  UNIQUE (course_id, sort_order)
);

CREATE TABLE course_lessons (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id      UUID NOT NULL REFERENCES course_sections(id) ON DELETE CASCADE,
  course_id       UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title           VARCHAR(160) NOT NULL,
  lesson_type     VARCHAR(16) NOT NULL CHECK (lesson_type IN ('VIDEO', 'ARTICLE')),
  media_id        UUID,
  article_body    TEXT,
  duration_sec    INTEGER NOT NULL DEFAULT 0 CHECK (duration_sec >= 0),
  is_preview      BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order      INTEGER NOT NULL CHECK (sort_order >= 0),
  UNIQUE (section_id, sort_order)
);

CREATE TABLE course_enrollments (
  course_id     UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  progress_pct  SMALLINT NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  enrolled_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at  TIMESTAMPTZ,
  PRIMARY KEY (course_id, user_id)
);

CREATE TABLE lesson_progress (
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lesson_id     UUID NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
  course_id     UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  watched_sec   INTEGER NOT NULL DEFAULT 0 CHECK (watched_sec >= 0),
  completed     BOOLEAN NOT NULL DEFAULT FALSE,
  completed_at  TIMESTAMPTZ,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, lesson_id)
);

CREATE TABLE course_certificates (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id         UUID NOT NULL REFERENCES courses(id) ON DELETE RESTRICT,
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  certificate_code  VARCHAR(32) NOT NULL UNIQUE,
  score_pct         SMALLINT NOT NULL,
  issued_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, user_id)
);
```

---

## 5. Security & Integrity Rules

1. **Enrollment Gate on Lessons**: `GET /api/v1/courses/:courseId/lessons/:lessonId` verifies `course_enrollments` exists (unless `lesson.is_preview = true`) before issuing private signed HLS URLs.
2. **Server-Side Answer Keys**: Correct answer indices live in `course_quiz_questions.correct_option_ids` and are never serialized in `GET /quiz` DTOs.
3. **Cooldown on Quiz Retakes**: Failed quiz attempts enforce a `5-minute` cooldown (`last_attempt_at`) to deter brute-force option guessing.

---

## 6. Dual-Theme UI Parity Notes

- **Stitch Screen Mapping**:
  - `L01 Learn & Courses Hub` (`de3f979ccb634604a68e8cbe30f29969`), `L02 Course Detail & Syllabus` (`4306116a8ccb425ab8476cdf4c17db7e`), `L04 Quiz & Certificate` (`0f387664ea654b59bd666c5d3853b887`).
- **Gap Screens**: `L03 Lesson Player (Video & Article View)` (missing from Stitch set) + Dark mode variants for `L01–L04` + Desktop Web Learn views (`W_LEARN`).
- **Parity Rules**: Course thumbnails use `0px` media radius; syllabus accordion rows maintain `48px` min height and `1px` `#E3E8EF` / `#273244` separators; Devanagari (`hi`, `ne`) course titles and lesson articles render in `Noto Sans Devanagari` fallback.
