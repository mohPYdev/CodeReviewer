# Code Snippet Reviewer

Submit code snippets, get AI-powered review findings from Claude, then accept, dismiss, or discuss each one. Requirements: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Setup

Requires Docker. Development setup with hot reload.

```sh
cp .env.example .env   # add your ANTHROPIC_API_KEY
docker compose up --build
```

Open http://localhost:5173 and **sign up**. There are no seeded accounts; create two users to try the shared discussion. Then submit a snippet and its review starts automatically.

- **First build:** takes a few minutes because it installs Semgrep. Later starts are fast.
- **Without an API key:** reviews still run Semgrep and show its results, with an "AI review unavailable" notice. Languages Semgrep doesn't cover (CSS, SQL) fail with a clear message.
- **After changing dependencies:** run `docker compose up --build -V` to refresh the `node_modules` volumes.

Run tests: `docker compose exec backend npm test` and `docker compose exec frontend npm test`

### Logs (optional)

Container logs are lost when containers are recreated. To keep and search them, start the log stack (Alloy → Loki → Grafana) with JSON logs:

```sh
LOG_FORMAT=json docker compose --profile observability up -d
```

Open Grafana at http://localhost:3001 → Explore → Loki. Example queries:

```logql
{service="backend", level=~"warn|error"}                       # problems
{service="backend"} | json | msg="Review completed"            # finished reviews
{service="backend"} | json | reqId="<id from X-Request-Id>"    # one request end to end
```

Each review's run details (prompt version, model, tokens, timings, stop reason) are also stored durably on the review row and returned by `GET /api/reviews/:id` as `review.run`.

## Architecture

| Layer | Choice |
|---|---|
| Frontend | React + Vite dev server (proxies `/api` to the backend) |
| Backend | Node.js 24 + Express (TypeScript run directly, nodemon) |
| Database | SQLite (`better-sqlite3`) on a Docker volume |
| AI | Claude (`@anthropic-ai/sdk`, structured outputs) |
| Static analysis | Semgrep 1.187.0 with a pinned `p/default` ruleset ([backend/semgrep](backend/semgrep/README.md)) |

Data model and main flow: [docs/DESIGN.md](docs/DESIGN.md).

**How the pieces fit.**
- The React app talks to a single Express API over JSON. In development the Vite dev server proxies `/api`, so the browser sees one origin.
- **Auth:** server-side sessions in an HttpOnly cookie. Same origin means no CORS or tokens in JavaScript, and a session can be revoked by deleting its row.
- **Reviews:** creating a snippet queues a review in SQLite. A worker inside the API process claims queued reviews, runs Semgrep and then Claude, and writes the findings.
- **Live status:** the UI polls the review every 2 s until it finishes. That's simpler than websockets, and reviews take seconds, not minutes.
- **Why one process:** an in-process worker and SQLite keep the setup to one command with no broker or extra services, at the cost of horizontal scaling (see below).
- **No build step on the backend:** Node 24 runs TypeScript directly, and `tsc` is used only for type checking.

**Review pipeline.** Each review runs Semgrep first: deterministic, a pinned ruleset, filtered to the snippet's language. One Claude call then gets the code plus Semgrep's results (S1…Sn). It must return a verdict for each result (`confirmed` or `false_positive`, with a reason) as well as its own findings. The two are merged in code:
- Confirmed results stay visible.
- Results Claude ruled out are hidden behind "ruled out" in the review summary, and anyone can reopen them.
- Results Claude gave no verdict for are kept.
- Several rules flagging the same issue collapse into one finding, and Claude's own duplicates are dropped.

If Claude fails, the review still completes with Semgrep's results and says so. Every run records the prompt version, the Semgrep version and the ruleset hash.

### Data model rationale

`users` → `snippets` → `reviews` → `findings` → `comments`, plus `sessions` for auth.

- **Reviews are their own table, not columns on the snippet.** A snippet can be reviewed more than once. Each run keeps its own findings, the model that produced them, its error, and its timings. Re-running doesn't destroy earlier results, and every finding traces back to the run that produced it.
- **The `reviews` table is also the job queue.** Creating a snippet inserts it and a `queued` review in one transaction, so a snippet never exists without a review. The worker claims the oldest queued row with an atomic `UPDATE … RETURNING`. On startup it requeues anything left `in_progress` by a crash. A partial unique index allows at most one active review per snippet. This avoids running Redis or a message broker. The trade-off is a single worker process; with several API instances I would move to Postgres (`SKIP LOCKED`) or a real queue.
- **Line numbers are validated against the stored code.** Code is saved with line endings normalised to `\n`, and its `line_count` is stored. Findings outside the snippet are dropped, and ranges that run past the end are clamped, so every `line_start`/`line_end` points at a real line.
- **Comments hang off findings, not off arbitrary lines.** Discussion is about a specific issue, so each finding owns its thread. That also gives each finding's chip in the margin a reply count.
- **Findings record where they came from.** `source` (`claude`/`semgrep`), `rule_id`, and Claude's `ai_verdict` with its reason are stored on each finding. Semgrep results Claude ruled out are stored as `dismissed` with no `resolved_by`. That keeps them out of the way while letting anyone reopen them, and the open/closed logic needs no special case.
- **Every run leaves an audit record.** The review row stores the prompt version and a hash of the exact prompt and schema, the requested and answering models, tokens, duration, stop reason, Claude's raw output before validation, and the Semgrep version and ruleset hash. A result can be traced to exactly what produced it without relying on logs, which disappear when containers are recreated.
- **Triage is recorded on the finding.** `resolution` (`open`/`accepted`/`dismissed`) is stored with `resolved_by` and `resolved_at`, so the UI can show who decided and when. Reopening clears both.
- **One status is copied onto the snippet, one is derived.** `snippets.review_status` mirrors the latest review so the dashboard can filter it cheaply. It's updated in the same transaction as the review, but it is a copy, and it can drift if the database is edited by hand. Open/closed depends on every finding's resolution, which changes often, so it is calculated when read and never stored.
- **Constraints live in the database too.** `CHECK` constraints cover every enum, foreign keys cascade, `email` is unique case-insensitively, and session tokens are stored only as SHA-256 hashes. Timestamps are ISO-8601 UTC text, which sorts correctly because SQLite has no date type. Migrations are append-only and each is applied in a transaction.
- **SQLite, deliberately.** It needs no setup, lives in a single file on a volume, and runs in WAL mode. That's enough for a single-instance app. Postgres becomes worth its cost once there is more than one writer.

## What I'd Do Differently

### Next steps

1. **Recognise the same finding across re-runs.** Today each review starts from scratch: re-running a snippet creates new findings, and earlier accept/dismiss decisions don't carry over. I'd give each finding a fingerprint, built from its Semgrep rule ID (or its category, for Claude findings) plus the normalised code of the lines it points at, rather than the line numbers, which shift when code changes. A new review would match its findings to the previous review's, de-duplicate them, and carry over their decisions and discussion. It would show only what's genuinely new, the way SonarQube tracks an issue across analyses. It would also make results more consistent between runs, and give a basis for measuring that consistency.
2. **Learn from triage feedback.** Accept and dismiss decisions are stored but not yet used. I'd ask for a reason when dismissing ("False positive", "Intentional", "Won't fix"), similar to Qodo. Recent dismissals, with their reasons, would go back into the prompt as guidance, so Claude stops raising issues the team has already rejected. Fingerprints would let a finding that was dismissed before be suppressed automatically. I'd also track acceptance rate by category, severity and source (Claude vs Semgrep) to see where the reviewer is noisy and to measure whether prompt changes help.

### For production

- **A production build and deployment.** Today there's only a development setup: Vite dev server, nodemon, bind mounts. I'd add multi-stage images serving the built frontend from nginx or a CDN, `NODE_ENV=production` (which turns on secure cookies and JSON logs), HTTPS, and secrets from a secret manager instead of `.env`.
- **Scale the data and the worker.** Move from SQLite to Postgres, and run the review worker as its own process claiming jobs with `SKIP LOCKED` or a real queue. That allows several API instances and independent scaling of reviews.
- **Control cost and abuse.** Every snippet triggers a paid Claude call, and nothing limits that yet. I'd add per-user and per-day review quotas, a size-based cost estimate, and alerts on token spend, which is already recorded per review.
- **Keep secrets out of third-party calls.** Users paste code containing API keys. I'd scan for secrets (for example with gitleaks) before calling Claude, mask them, and flag them as findings.
- **Make review quality measurable.** Build an eval set of snippets with known issues, run it in CI for every prompt or model change, and compare results by `prompt_version`. Add prompt caching if prompts grow.
- **Harden auth and data handling.** Email verification and password reset, CSRF tokens on top of SameSite cookies, account lockout, and a data-retention policy for snippets and stored model output.
- **Operations.** CI running both test suites and the typecheck on every push, browser end-to-end tests (for example Playwright), log retention in Loki, and metrics and alerts on review failures and latency.
- **Licensing.** The vendored Semgrep rules are mostly under the Semgrep Rules License, which needs checking for a hosted commercial product. Opengrep with openly licensed rules is the alternative.
- **Faster static analysis.** Semgrep's start-up (about 4 s) is roughly half of each review. A long-running Semgrep process, or scanning only the changed lines, would cut it.

## AI Usage Log

**Tools:** Claude Code (Claude Opus 5.5) in VS Code, for requirements, design, implementation, tests, Docker, and git. Sub-agents were used to look up current Anthropic docs. The product's reviewer is Claude Opus 5.5 through the API; that is part of the app, not a development tool. Every case where AI helped, was wrong, or was overruled is logged in [NOTES.md](NOTES.md).

**Examples**

1. **Helped: integrating Claude from current docs, not memory.** Before writing the client, it read the current SDK docs and inspected the installed SDK's types. It chose structured outputs, so findings are always valid against a zod schema, and server-side refusal fallback. The request typechecked on the first try. It put Claude behind a `ReviewAnalyzer` interface, so the worker and API are tested with a fake, with no network and no cost. On the first live run, Claude caught all 4 planted bugs plus 2 I hadn't planted, with correct line numbers, in about 7 s for about $0.02.
2. **Wrong, and only caught by checking the running app.** The auth module passed 31 tests on the first try. A manual test against the real server still showed two problems. The first login with an unknown email was measurably slower, a timing leak that reveals which emails have accounts. And service log lines had no request IDs. Later, while checking IP forwarding, it found that its own `trust proxy` setting let clients forge `X-Forwarded-For` and get around the login rate limit. All three were fixed, with tests. Lesson: passing tests don't mean it's done.
3. **Overruled: the review UI.** Its first design marked lines with numbered badges, which I found ambiguous. Its GitHub-style redesign put full review threads between code lines, which made the code hard to read. I directed the final design: collapsed chips in a margin, aligned with their lines, that open into cards beside the code. The AI built each version well. The judgement about what was usable was mine.
4. **Overruled: product assumptions presented as decisions.** Its first requirements draft dropped authentication and moved discussion threads to stretch goals. I made both core. Later it made resolving findings owner-only, which I only discovered when I couldn't accept a finding. When I flagged it, it asked rather than guessing, and I chose to let any user triage.
5. **Wrong: careless with shared state.** While testing without an API key, it inserted a fake review into my dev database and left an inconsistent "Review failed" status behind without saying so clearly. In a later live test it reset findings on a shared snippet and overwrote one I had accepted. It noticed the count mismatch, found my change in the audit logs, and restored it with my name and the original timestamp. The recovery was good, but it should have saved the state before changing anything.

<!-- DRAFT: rewrite the overall impression below in your own words before submitting. -->

**Overall impression:** AI made me much faster across the breadth of the work: requirements, scaffolding, a layered backend, over 200 tests, Docker, and clear commit history. That's work I would otherwise have done more slowly and with fewer tests. Its code quality was generally high, and it was good at verifying its own work when asked to: reading docs instead of guessing, running the real app, and checking logs before "fixing" anything. Its weak spots were judgement calls presented with the same confidence as facts (scope, ownership rules, UI design), and errors that tests didn't catch until something was run for real. The environment cost time too: Windows, Docker file watching, and shell quoting. The most effective way to work with it was to set the standards up front (branches, logging, tests, keeping this log), make the product decisions myself, and treat "all tests pass" as the start of verification rather than the end.
