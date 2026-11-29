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
