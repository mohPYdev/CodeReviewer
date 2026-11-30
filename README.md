# Code Snippet Reviewer

Submit code snippets, get AI-powered review findings from Claude, then accept, dismiss, or discuss each one. Requirements: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md).

## Setup

Requires Docker. Development setup with hot reload.

```sh
cp .env.example .env   # add your ANTHROPIC_API_KEY
docker compose up --build
```

Open http://localhost:5173. After changing dependencies, run `docker compose up --build -V` to refresh `node_modules` volumes.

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
- **Triage is recorded on the finding.** `resolution` (`open`/`accepted`/`dismissed`) is stored with `resolved_by` and `resolved_at`, so the UI can show who decided and when. Reopening clears both.
- **One status is copied onto the snippet, one is derived.** `snippets.review_status` mirrors the latest review so the dashboard can filter it cheaply. It's updated in the same transaction as the review, but it is a copy, and it can drift if the database is edited by hand. Open/closed depends on every finding's resolution, which changes often, so it is calculated when read and never stored.
- **Constraints live in the database too.** `CHECK` constraints cover every enum, foreign keys cascade, `email` is unique case-insensitively, and session tokens are stored only as SHA-256 hashes. Timestamps are ISO-8601 UTC text, which sorts correctly because SQLite has no date type. Migrations are append-only and each is applied in a transaction.
- **SQLite, deliberately.** It needs no setup, lives in a single file on a volume, and runs in WAL mode. That's enough for a single-instance app. Postgres becomes worth its cost once there is more than one writer.

## What I'd Do Differently

### Next steps

1. **Recognise the same finding across re-runs.** Today each review starts from scratch: re-running a snippet creates new findings, and earlier accept/dismiss decisions don't carry over. I'd give each finding a fingerprint, built from its Semgrep rule ID (or its category, for Claude findings) plus the normalised code of the lines it points at, rather than the line numbers, which shift when code changes. A new review would match its findings to the previous review's, de-duplicate them, and carry over their decisions and discussion. It would show only what's genuinely new, the way SonarQube tracks an issue across analyses. It would also make results more consistent between runs, and give a basis for measuring that consistency.
2. **Learn from triage feedback.** Accept and dismiss decisions are stored but not yet used. I'd ask for a reason when dismissing ("False positive", "Intentional", "Won't fix"), similar to Qodo. Recent dismissals, with their reasons, would go back into the prompt as guidance, so Claude stops raising issues the team has already rejected. Fingerprints would let a finding that was dismissed before be suppressed automatically. I'd also track acceptance rate by category, severity and source (Claude vs Semgrep) to see where the reviewer is noisy and to measure whether prompt changes help.

_More: TBD — with more time, or for production._

## AI Usage Log

**Tools:** Claude Code (Claude Opus 5.5) in VS Code, for requirements, design, implementation, tests, Docker, and git. Sub-agents were used to look up current Anthropic docs. The product's reviewer is Claude Opus 5.5 through the API; that is part of the app, not a development tool. Every case where AI helped, was wrong, or was overruled is logged in [NOTES.md](NOTES.md).

**Examples**

1. **Helped: integrating Claude from current docs, not memory.** Before writing the client, it read the current SDK docs and inspected the installed SDK's types. It chose structured outputs, so findings are always valid against a zod schema, and server-side refusal fallback. The request typechecked on the first try. It put Claude behind a `ReviewAnalyzer` interface, so the worker and API are tested with a fake, with no network and no cost. On the first live run, Claude caught all 4 planted bugs plus 2 I hadn't planted, with correct line numbers, in about 7 s for about $0.02.
2. **Wrong, and only caught by checking the running app.** The auth module passed 31 tests on the first try. A manual test against the real server still showed two problems. The first login with an unknown email was measurably slower, a timing leak that reveals which emails have accounts. And service log lines had no request IDs. Later, while checking IP forwarding, it found that its own `trust proxy` setting let clients forge `X-Forwarded-For` and get around the login rate limit. All three were fixed, with tests. Lesson: passing tests don't mean it's done.
3. **Overruled: the review UI.** Its first design marked lines with numbered badges, which I found ambiguous. Its GitHub-style redesign put full review threads between code lines, which made the code hard to read. I directed the final design: collapsed chips in a margin, aligned with their lines, that open into cards beside the code. The AI built each version well. The judgement about what was usable was mine.
4. **Overruled: product assumptions presented as decisions.** Its first requirements draft dropped authentication and moved discussion threads to stretch goals. I made both core. Later it made resolving findings owner-only, which I only discovered when I couldn't accept a finding. When I flagged it, it asked rather than guessing, and I chose to let any user triage.
5. **Wrong: careless with shared state.** While testing without an API key, it inserted a fake review into my dev database and left an inconsistent "Review failed" status behind without saying so clearly. In a later live test it reset findings on a shared snippet and overwrote one I had accepted. It noticed the count mismatch, found my change in the audit logs, and restored it with my name and the original timestamp. The recovery was good, but it should have saved the state before changing anything.

<!-- DRAFT: rewrite the overall impression below in your own words before submitting. -->

**Overall impression:** AI made me much faster across the breadth of the work: requirements, scaffolding, a layered backend, about 180 tests, Docker, and clear commit history. That's work I would otherwise have done more slowly and with fewer tests. Its code quality was generally high, and it was good at verifying its own work when asked to: reading docs instead of guessing, running the real app, and checking logs before "fixing" anything. Its weak spots were judgement calls presented with the same confidence as facts (scope, ownership rules, UI design), and errors that tests didn't catch until something was run for real. The environment cost time too: Windows, Docker file watching, and shell quoting. The most effective way to work with it was to set the standards up front (branches, logging, tests, keeping this log), make the product decisions myself, and treat "all tests pass" as the start of verification rather than the end.
