# Code Snippet Reviewer — Requirements

| | |
|---|---|
| **Source** | Gitar Take-Home Eng Interview Assignment (`docs/`) |
| **Status** | Draft v1.5 — snippet open/closed state |
| **Effort budget** | 6–8 hours |

## 1. Purpose

A multi-user web application where authenticated users submit ad-hoc code snippets that are automatically queued for LLM-powered review, act on the structured findings (accept / dismiss), and discuss each finding in a comment thread anchored to its code lines. Scope is single snippets only — not PRs or repositories.

## 2. Scope

**In scope:** user accounts and authentication, snippet create/view/list, asynchronous AI review, finding triage, per-finding discussion threads, dashboard with filtering, local one-command setup.

**Out of scope:** SSO/OAuth, roles beyond owner/member, teams or organizations, repository or PR integration, snippet editing/versioning, real-time notifications.

**Assumptions**
- All authenticated users can view all snippets, reviews, and threads (shared workspace).
- Only a snippet's owner can re-run its reviews. Any authenticated user can accept/dismiss findings (recorded and shown) and comment.

## 3. Domain Model

| Entity | Fields |
|---|---|
| **User** | `id`, `email` (unique), `display_name`, `password_hash`, `created_at` |
| **Snippet** | `id`, `owner_id`, `title`, `language`, `code`, `created_at`, `review_status` |
| **Review** | `id`, `snippet_id`, `requested_by`, `status`, `error`, `model`, `started_at`, `completed_at` |
| **Finding** | `id`, `review_id`, `line_start`, `line_end`, `severity`, `category`, `description`, `suggested_fix?`, `resolution`, `resolved_by?`, `resolved_at?` |
| **Comment** | `id`, `finding_id`, `author_id`, `body`, `created_at`, `edited_at?` |

Each finding owns one thread (its ordered comments); the thread inherits the finding's line range.

**Enumerations**

- `review_status` (snippet): `queued` → `in_progress` → `reviewed` \| `failed` (`queued` is shown as "not yet reviewed")
- `status` (review): `queued` → `in_progress` → `completed` \| `failed`
- `severity`: `critical`, `warning`, `info`
- `category`: `bug`, `style`, `performance`, `security`
- `resolution`: `open`, `accepted`, `dismissed`

## 4. Functional Requirements

### 4.0 Users & Authentication
| ID | Requirement |
|---|---|
| FR-A1 | User can register with email, display name, and password. |
| FR-A2 | User can log in and log out; sessions persist across page reloads until logout or expiry. |
| FR-A3 | All pages and API endpoints except register/login require authentication (HTTP 401 otherwise). |
| FR-A4 | Ownership rules (§2 Assumptions) are enforced server-side (HTTP 403 on violation). |

### 4.1 Snippet Management
| ID | Requirement |
|---|---|
| FR-1 | User can create a snippet with title, language, and code body (all required); the creator becomes its owner. A review is queued in the same transaction. |
| FR-2 | User can view a snippet with syntax highlighting and line numbers. |
| FR-3 | User can list all snippets showing title, language, creation date, and review status. |

### 4.2 AI Review
| ID | Requirement |
|---|---|
| FR-4 | A review is queued automatically when a snippet is created; a worker processes queued reviews by calling the LLM. The owner can also re-run a review manually. |
| FR-5 | LLM output is parsed and validated into structured findings conforming to §3. Malformed output is rejected, not persisted. |
| FR-6 | Review runs asynchronously; the request returns immediately and the UI shows in-progress state until completion. |
| FR-7 | Failures (LLM error, timeout, invalid output) set status to `failed` and display a clear error with a retry option. |
| FR-8 | Line references must fall within the snippet's line range. |

### 4.3 Finding Interaction
| ID | Requirement |
|---|---|
| FR-9 | Findings are displayed alongside or inline with the code, visually linked to the referenced lines. |
| FR-10 | User can accept or dismiss each finding individually. |
| FR-11 | Resolution state is persisted and survives page reloads, recording who resolved it and when. |

### 4.4 Discussion Threads
| ID | Requirement |
|---|---|
| FR-T1 | Each finding has a discussion thread shown next to the code lines it references. |
| FR-T2 | Any authenticated user can post a comment to a finding's thread. |
| FR-T3 | Comments display author name and timestamp, in chronological order. |
| FR-T4 | Authors can edit or delete their own comments only. |
| FR-T5 | Lines with findings show a comment-count indicator; selecting it opens the thread. |
| FR-T6 | Comment bodies are plain text/Markdown, sanitized before rendering. |

### 4.5 Dashboard
| ID | Requirement |
|---|---|
| FR-12 | Dashboard lists all snippets with owner and current review status. |
| FR-13 | Dashboard supports filtering by language, review status, open/closed state, and "my snippets" (combinable). |
| FR-S1 | Each snippet is **closed** once its latest review has completed and every finding is accepted or dismissed (a review with no findings counts); otherwise it is **open**. Derived on read, never stored. Re-running a review reopens it. Shown as a tag on the dashboard and snippet page. |

## 5. Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-1 | **Persistence:** durable store (SQLite acceptable); no in-memory storage. |
| NFR-2 | **Setup:** app runs locally via a single command (e.g. `docker compose up` or `make`). |
| NFR-3 | **Configuration:** LLM API key supplied via environment variable; never committed. |
| NFR-4 | **Resilience:** in-progress reviews interrupted by a restart must not remain stuck indefinitely. |
| NFR-5 | **Security:** snippet code is rendered as text only, never executed or injected as HTML. |
| NFR-6 | **Auth security:** passwords hashed with a slow algorithm (bcrypt/argon2); sessions via HttpOnly, SameSite cookies or signed short-lived tokens; login rate-limited. |
| NFR-7 | **Seed data:** a demo user is seeded so evaluators can log in immediately. |
| NFR-8 | **Quality:** core logic (LLM output parsing, status transitions) covered by automated tests. |

## 6. Technology Stack

| Layer | Choice | Notes |
|---|---|---|
| Frontend | React | Framework (e.g. Vite) left to implementation. |
| Backend | Node.js | REST API; also runs review jobs asynchronously. |
| Database | SQLite | File-based, persisted on a mounted volume; schema managed via migrations. |
| AI provider | Claude (Anthropic API) | Official `@anthropic-ai/sdk`; model `claude-opus-5-5` (configurable via env). |

**AI integration requirements**
- Findings are obtained via **structured outputs** (`output_config.format` with a JSON schema mirroring §3 Finding), so responses are schema-valid by construction; the backend still validates line ranges (FR-8).
- Snippet code is passed as clearly delimited data in the user message, never as instructions.
- Handle non-success outcomes explicitly: `stop_reason` of `refusal` or `max_tokens`, rate limits (429), and server errors map to a `failed` review with a readable message (FR-7).
- API key read from `ANTHROPIC_API_KEY`; model ID and request timeout configurable via environment.

## 7. Deliverables

1. **Git repository** with incremental commit history (commit as work progresses).
2. **README** containing:
   - Setup instructions (single command)
   - Architecture overview and rationale
   - What would change with more time / for production
   - AI usage log: tools used, 3–5 concrete examples of help or override, overall impression
3. **Working application** — evaluators will start it, create a snippet (which triggers a review), and triage findings.

## 8. Stretch Goals (if time permits; otherwise document in README)

- LLM participant in finding threads (ask the reviewer follow-up questions).
- Real-time thread updates and notifications.
- Streaming review progress (SSE/WebSocket) instead of polling.
- Re-review with history of prior reviews.
- Filter/sort findings by severity and category.

## 9. Acceptance Criteria

- [ ] Unauthenticated access redirects to login; register, login, and logout work.
- [ ] A non-owner cannot re-run a review (UI hidden, API returns 403); any user can resolve findings, and the resolver is shown.
- [ ] Two users can comment on the same finding's thread; comments persist and show author and time, anchored to the finding's lines.
- [ ] A user cannot edit or delete another user's comment.
- [ ] Creating a snippet queues a review with no extra action; the dashboard shows it as not yet reviewed / in progress.
- [ ] The snippet moves to `reviewed` with findings, without a manual refresh.
- [ ] The owner can re-run a review; a new review replaces the displayed findings.
- [ ] Each finding shows line reference, severity, category, description, and optional fix, tied to its code lines.
- [ ] Accepting/dismissing a finding persists across reload.
- [ ] A failed LLM call surfaces a readable error and can be retried.
- [ ] Dashboard filters by language, status, and open/closed work independently and together.
- [ ] Accepting/dismissing the last open finding marks the snippet closed; reopening a finding or re-running the review marks it open.
- [ ] Fresh clone + README command yields a running app.

## 10. Evaluation Priorities

Decision quality over feature count; clear trade-offs documented; thoughtful, critical use of AI tooling. Be prepared to walk through design choices in a follow-up discussion.
