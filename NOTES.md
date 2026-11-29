# AI Usage Notes

Running log of where AI helped or got things wrong. Source for the README's AI Usage Log.

| Date | Task | What happened | Helped / Wrong / Overridden |
|---|---|---|---|
| 2026-11-29 | Requirements | Claude Code turned the assignment PDF into a structured requirements doc (IDs, data model, acceptance criteria) in one pass. | Helped |
| 2026-11-29 | Requirements | AI added requirements beyond the brief (`failed` status, stuck-review recovery, security NFRs). Reasonable, but needed review rather than blind acceptance. | Helped, reviewed |
| 2026-11-29 | Scope | AI moved finding discussion threads to stretch goals and ruled out auth. I overrode: added user authentication and per-finding discussion threads as core scope. | Overridden |
| 2026-11-29 | Requirements | Renumbering requirement IDs with `sed` left two `NFR-7` entries; AI caught it in its own verification output and fixed it. | Wrong, self-corrected |
| 2026-11-29 | Git | AI created branches/commits with conventional messages after I asked for git best practices; initial default branch `master` renamed to `main`. | Helped |
| 2026-11-29 | AI integration | AI checked current Claude API docs before specifying the integration and chose structured outputs for schema-valid findings instead of free-form JSON parsing. | Helped |
| 2026-11-29 | Design | After switching to auto-queued reviews, AI only relabelled steps in the sequence diagram; the queue and async worker weren't actually modelled. I flagged it; AI redrew it with an explicit DB-backed queue and parallel worker / frontend polling. | Wrong, caught by me |
| 2026-11-29 | Design | AI used `;` inside Mermaid sequence messages, which Mermaid treats as a statement separator, so the diagram failed to render. AI hadn't validated it (no Node/Mermaid CLI installed). I spotted the parse error. | Wrong, caught by me |
| 2026-11-29 | Docker | Node isn't installed on the host, so AI scaffolded and type-checked everything inside `node:24` containers, keeping `node_modules` out of OneDrive. | Helped |
| 2026-11-29 | Dependencies | npm pulled `@types/node` v26 while the runtime is Node 24; AI noticed the mismatch and pinned the types to v24. | Wrong, self-corrected |
| 2026-11-29 | Docker | A `better-sqlite3` install fell back to compiling from source and failed (no Python in the slim image). AI added a build-toolchain stage to the backend Dockerfile so the image builds reliably. | Helped |
| 2026-11-29 | Tooling | AI's first container command was run via PowerShell, which mangled nested quotes; switched to Bash. Minor time loss. | Wrong, self-corrected |
| 2026-11-29 | Docker | Switching to a dev setup, AI tested hot reload instead of assuming it worked: file events from Windows bind mounts never reached the containers. Fixed with polling (nodemon legacy watch, Vite `usePolling`). | Helped |
| 2026-11-29 | Docker | After adding nodemon, the backend crashed with `nodemon: not found` because Compose reused the stale anonymous `node_modules` volume. AI diagnosed it, used `-V`, and documented it in the README. | Wrong, self-corrected |
| 2026-11-29 | Auth | AI proposed a sound auth design up front (scrypt, hashed server-side session tokens, HttpOnly/SameSite cookies, uniform login errors, rate limiting) and covered it with 31 tests that all passed on the first run. | Helped |
| 2026-11-29 | Auth | All tests were green, but a manual smoke test against the real server revealed two issues tests missed: the first unknown-email login was measurably slower (lazy dummy hash → account-enumeration timing leak), and service logs lacked request ids. Fixed both and added a log-correlation test. Lesson: green tests ≠ done; smoke-test the real thing. | Wrong, self-corrected |
| 2026-11-29 | Tooling | A long multi-file bash heredoc failed to parse; switched to writing files with the editor tool. | Wrong, self-corrected |
| 2026-11-29 | Snippets | AI made snippet creation and review queuing a single transaction and proved it with a test that forces the second insert to fail and asserts nothing was saved. | Helped |
| 2026-11-29 | Tests | An earlier migration test hard-coded the migration count (`1`), so it broke when migration 2 was added. AI fixed it to compare against the migration list. | Wrong, self-corrected |
| 2026-11-29 | AI integration | Before writing the Claude client, AI read the current SDK docs and inspected the installed SDK's types instead of coding from memory; the request (structured outputs + refusal fallback) type-checked on the first try. | Helped |
| 2026-11-29 | Reviews | AI put Claude behind a `ReviewAnalyzer` interface, so the worker and API are tested with a fake (no network, no cost) and the SDK error mapping is tested with a stubbed client. | Helped |
| 2026-11-29 | Reviews | A smoke test showed a second re-run returning 202 instead of 409. AI checked the logs before "fixing" anything: with no API key the first re-run had already failed, so 202 was correct. | Helped (avoided a false fix) |
| 2026-11-29 | Findings | With no API key there were no real findings to smoke-test against, so AI seeded one finding directly in the dev database and exercised resolution, permissions, comments, and comment counts through the live API. | Helped |
| 2026-11-29 | Frontend | Several libraries were newer than AI's training (React Router 8, MSW 3, Vitest 5). AI inspected the installed packages before using them; it still guessed one renamed MSW option (`onUnhandledRequest` → `onUnhandledFrame`) and fixed it from the typecheck error. | Wrong, self-corrected |
| 2026-11-29 | Frontend | The logout test caught a real bug in AI's code: `queryClient.clear()` orphaned the session observer, so the UI stayed logged in after logout. Fixed by clearing the session in place. | Wrong, caught by test |
| 2026-11-29 | Security | While verifying IP forwarding, AI found that its own earlier `trust proxy: uniquelocal` setting let clients spoof `X-Forwarded-For` and bypass login rate limiting. Fixed to trust exactly one hop, with a test. Also found request logs showed the proxy IP, not the client. | Wrong, self-corrected |
| 2026-11-29 | Tooling | AI wrote a convoluted probe to inspect proxy headers that could never receive the request and hung; it stopped it and used a direct check instead. Wasted time. | Wrong, self-corrected |
| 2026-11-29 | Tests | AI noticed its own "returns to the originally requested page" test used `/`, which is also the default redirect, so it could never fail. Changed it to a deep link (`/snippets/new`). | Wrong, self-corrected |
| 2026-11-29 | Frontend | AI chose a highlighter that yields per-line tokens (so findings can anchor to lines without `dangerouslySetInnerHTML`), checked its language coverage, found 5 of 17 languages missing, and registered the extra Prism grammars, with a test asserting every backend language has a grammar. | Helped |
| 2026-11-29 | Accessibility | AI first made whole finding cards clickable (not keyboard-accessible) and then removed that in favour of real buttons. | Wrong, self-corrected |
