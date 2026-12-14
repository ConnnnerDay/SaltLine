# Agent handoff: read this first

Saltline is two apps: [`apps/web`](apps/web) (Next.js) and
[`apps/api`](apps/api) (FastAPI). The retired self-hosted Flask app and the
`/v2` prototype have been removed; their history is in git if it's ever
needed.

Before changing code, every agent (Codex, Claude, or otherwise) must:

1. Read [`docs/CANONICAL_ROADMAP.md`](docs/CANONICAL_ROADMAP.md) for the
   technical contract and the live checkpoint.
2. Start from the latest `main`; an unmerged branch or PR is not completed
   work.
3. Keep a PR to one piece of work, and merge it before starting work that
   depends on it.
4. Before handing off, update the roadmap checkpoint with the last merged
   PR, checks, blockers, decisions and the next action.

Old chat history and closed PRs are evidence, not authority over the
roadmap.

See [`CLAUDE.md`](CLAUDE.md) for the layout, the forecast data flow and the
commands, and [`README.md`](README.md) for what the app does and how to run
it.
