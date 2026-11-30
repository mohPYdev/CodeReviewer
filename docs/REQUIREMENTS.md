# Code Snippet Reviewer — Requirements

| | |
|---|---|
| **Source** | Gitar Take-Home Eng Interview Assignment (`docs/`) |
| **Status** | v1.6 — matches the implementation (static analysis, triage by any user, no demo user) |
| **Effort budget** | 6–8 hours |

## 1. Purpose

A multi-user web application where authenticated users submit ad-hoc code snippets that are automatically queued for review. Each review combines rule-based static analysis (Semgrep) with an LLM (Claude). Users act on the structured findings (accept / dismiss) and discuss each finding in a comment thread anchored to its code lines. Scope is single snippets only — not PRs or repositories.

## 2. Scope

**In scope:** user accounts and authentication, snippet create/view/list, asynchronous review (static analysis + AI), finding triage, per-finding discussion threads, dashboard with filtering, local one-command setup.

**Out of scope:** SSO/OAuth, roles beyond owner/member, teams or organizations, repository or PR integration, snippet editing/versioning, real-time notifications, seeded demo accounts (evaluators sign up).

**Assumptions**
- All authenticated users can view all snippets, reviews, and threads (shared workspace).
- Only a snippet's owner can re-run its reviews. Any authenticated user can accept/dismiss findings (recorded and shown) and comment.

## 3. Domain Model

| Entity | Fields |
|---|---|
| **User** | `id`, `email` (unique), `display_name`, `password_hash`, `created_at` |
| **Session** | `token_hash`, `user_id`, `created_at`, `expires_at` |
| **Snippet** | `id`, `owner_id`, `title`, `language`, `code`, `line_count`, `created_at`, `review_status` |
| **Review** | `id`, `snippet_id`, `requested_by`, `status`, `error`, `model`, `created_at`, `started_at`, `completed_at`, plus run details: prompt version/hash, requested model, effort, stop reason, fallback used, message/request id, tokens, duration, dropped findings, error kind, AI error, raw output, and static-analysis tool/version/ruleset hash/duration/result count/raw output |
| **Finding** | `id`, `review_id`, `line_start`, `line_end`, `severity`, `category`, `description`, `suggested_fix?`, `resolution`, `resolved_by?`, `resolved_at?`, `source`, `rule_id?`, `ai_verdict?`, `ai_verdict_reason?` |
| **Comment** | `id`, `finding_id`, `author_id`, `body`, `created_at`, `edited_at?` |

Each finding owns one thread (its ordered comments); the thread inherits the finding's line range. A snippet's open/closed state is derived, not stored (FR-S1).

**Enumerations**

- `review_status` (snippet): `queued` → `in_progress` → `reviewed` \| `failed` (`queued` is shown as "not yet reviewed")
- `status` (review): `queued` → `in_progress` → `completed` \| `failed`
- `severity`: `critical`, `warning`, `info`
- `category`: `bug`, `style`, `performance`, `security`
- `resolution`: `open`, `accepted`, `dismissed`
- `source`: `claude`, `semgrep`; `ai_verdict` (Semgrep findings): `confirmed`, `false_positive`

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

### 4.2 Review
| ID | Requirement |
|---|---|
| FR-4 | A review is queued automatically when a snippet is created; a worker processes queued reviews. The owner can also re-run a review manually. |
| FR-5 | The LLM's output is constrained to a JSON schema and validated into structured findings conforming to §3. Malformed output is rejected, not persisted. |
| FR-6 | Review runs asynchronously; the request returns immediately and the UI shows in-progress state until completion. |
| FR-7 | If the review cannot produce results (LLM error, timeout, refusal, invalid output, and no static results to fall back on), its status is `failed` with a clear, user-safe error and a retry option. |
| FR-8 | Line references must fall within the snippet's line range. |
| FR-R1 | Before the LLM, the snippet is scanned by Semgrep with a pinned ruleset filtered to its language; the Semgrep version and ruleset hash are recorded. |
| FR-R2 | The LLM returns a verdict (`confirmed` / `false_positive`, with a reason) for every static result, plus its own findings. |
| FR-R3 | Confirmed static results are shown; ruled-out results are hidden but listed in the review summary with the reason and can be reopened; results without a verdict are kept; duplicates (several rules on one issue, or the LLM repeating a static result) are collapsed. |
| FR-R4 | If the LLM fails but static analysis ran, the review completes with static results only and says so; if static analysis fails, the LLM review runs alone. |
| FR-R5 | Each run's details (prompt version, models, tokens, timings, stop reason, raw output) are stored on the review for audit. |

### 4.3 Finding Interaction
| ID | Requirement |
|---|---|
| FR-9 | Findings are displayed alongside the code (collapsible margin entries aligned with their lines), visually linked to the referenced lines. |
| FR-10 | User can accept or dismiss each finding individually, and reopen it. |
| FR-11 | Resolution state is persisted and survives page reloads, recording who resolved it and when. |

### 4.4 Discussion Threads
| ID | Requirement |
|---|---|
| FR-T1 | Each finding has a discussion thread, shown in the finding's card next to the code lines it references. |
| FR-T2 | Any authenticated user can post a comment to a finding's thread. |
| FR-T3 | Comments display author name and timestamp, in chronological order. |
| FR-T4 | Authors can edit or delete their own comments only. |
| FR-T5 | Each finding's margin entry shows its reply count; opening it shows the thread. |
| FR-T6 | Comment bodies are plain text, rendered as text (never as HTML). |

### 4.5 Dashboard
| ID | Requirement |
|---|---|
| FR-12 | Dashboard lists all snippets with owner, current review status, and open/closed state. |
| FR-13 | Dashboard supports filtering by language, review status, open/closed state, and "my snippets" (combinable). |
| FR-S1 | Each snippet is **closed** once its latest review has completed and every finding is accepted or dismissed (a review with no findings counts); otherwise it is **open**. Derived on read, never stored. Re-running a review reopens it. Shown as a tag on the dashboard and snippet page. |

## 5. Non-Functional Requirements

| ID | Requirement |
|---|---|
| NFR-1 | **Persistence:** durable store (SQLite acceptable); no in-memory storage. |
| NFR-2 | **Setup:** app runs locally via a single command (`docker compose up --build`). |
| NFR-3 | **Configuration:** LLM API key supplied via environment variable; never committed. |
| NFR-4 | **Resilience:** in-progress reviews interrupted by a restart must not remain stuck indefinitely. |
| NFR-5 | **Security:** snippet code is rendered as text only, never executed or injected as HTML; static analysis reads code but never runs it. |
| NFR-6 | **Auth security:** passwords hashed with a slow algorithm (scrypt); server-side sessions via HttpOnly, SameSite cookies; login rate-limited. |
| NFR-7 | **Observability:** structured logs with request ids; optional log shipping (Alloy → Loki → Grafana). |
| NFR-8 | **Quality:** core logic (LLM output parsing, static analysis parsing and merging, status transitions) covered by automated tests. |

## 6. Technology Stack

| Layer | Choice | Notes |
|---|---|---|
| Frontend | React + Vite | TanStack Query, React Router; dev server proxies `/api`. |
| Backend | Node.js 24 + Express | TypeScript run directly; REST API and in-process review worker. |
| Database | SQLite | `better-sqlite3`, persisted on a Docker volume; append-only migrations. |
| AI provider | Claude (Anthropic API) | Official `@anthropic-ai/sdk`; model `claude-opus-5-5` (configurable via env). |
| Static analysis | Semgrep 1.187.0 | Pinned `p/default` ruleset vendored in the repo, split per language at build. |

**AI integration requirements**
- Findings and static-result verdicts are obtained via **structured outputs** (`output_config.format` with a JSON schema), so responses are schema-valid by construction; the backend still validates line ranges (FR-8).
- Snippet code and static analysis messages are passed as clearly delimited data, never as instructions.
- Handle non-success outcomes explicitly: `stop_reason` of `refusal` or `max_tokens`, rate limits (429), and server errors map to a readable error (FR-7) or a static-only result (FR-R4). A server-side refusal fallback model is enabled.
- API key read from `ANTHROPIC_API_KEY`; model ID, effort, and request timeout configurable via environment.

## 7. Deliverables

1. **Git repository** with incremental commit history (commit as work progresses).
2. **README** containing:
   - Setup instructions (single command)
   - Architecture overview and rationale
   - What would change with more time / for production
   - AI usage log: tools used, 3–5 concrete examples of help or override, overall impression
3. **Working application** — evaluators will start it, sign up, create a snippet (which triggers a review), and triage findings.

## 8. Stretch Goals (if time permits; otherwise document in README)

- LLM participant in finding threads (ask the reviewer follow-up questions).
- Real-time thread updates and notifications.
- Streaming review progress (SSE/WebSocket) instead of polling.
- Browsing the history of prior reviews (stored, but the UI shows the latest).
- Filter/sort findings by severity and category.
- Recognising the same finding across re-runs, and learning from triage feedback (see README, Next steps).

## 9. Acceptance Criteria

Verified 2026-11-29 by the automated suites (128 backend, 89 frontend) and a fresh clone from GitHub built without cache and exercised end to end against the live Claude API.

- [x] Unauthenticated access redirects to login; register, login, and logout work.
- [x] A non-owner cannot re-run a review (UI hidden, API returns 403); any user can resolve findings, and the resolver is shown.
- [x] Two users can comment on the same finding's thread; comments persist and show author and time, anchored to the finding's lines.
- [x] A user cannot edit or delete another user's comment.
- [x] Creating a snippet queues a review with no extra action; the dashboard shows it as not yet reviewed / in progress.
- [x] The snippet moves to `reviewed` with findings, without a manual refresh.
- [x] The owner can re-run a review; a new review replaces the displayed findings.
- [x] Each finding shows line reference, severity, category, description, and optional fix, tied to its code lines.
- [x] Semgrep results are judged by Claude: confirmed ones are shown, ruled-out ones are listed with a reason and can be reopened.
- [x] Accepting/dismissing a finding persists across reload.
- [x] A failed LLM call surfaces a readable error and can be retried; with static results available, the review still completes and says the AI review was unavailable.
- [x] Dashboard filters by language, status, and open/closed work independently and together.
- [x] Accepting/dismissing the last open finding marks the snippet closed; reopening a finding or re-running the review marks it open.
- [x] Fresh clone + README command yields a running app.

## 10. Evaluation Priorities

Decision quality over feature count; clear trade-offs documented; thoughtful, critical use of AI tooling. Be prepared to walk through design choices in a follow-up discussion.
