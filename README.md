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

## Architecture

| Layer | Choice |
|---|---|
| Frontend | React + Vite dev server (proxies `/api` to the backend) |
| Backend | Node.js 24 + Express (TypeScript run directly, nodemon) |
| Database | SQLite (`better-sqlite3`) on a Docker volume |
| AI | Claude (`@anthropic-ai/sdk`, structured outputs) |

Data model and main flow: [docs/DESIGN.md](docs/DESIGN.md). _TBD — rationale._

## What I'd Do Differently

_TBD — with more time, or for production._

## AI Usage Log

**Tools:** Claude Code (Claude Opus 5.5).

**Examples:** _TBD — 3–5 cases where AI helped or was overridden, and why. Source: [NOTES.md](NOTES.md)._

**Overall impression:** _TBD._
