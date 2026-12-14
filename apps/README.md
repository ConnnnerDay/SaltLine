# apps

Saltline's two apps. See the [root README](../README.md) for what the app
does, and each app's own README for the details.

- [`web/`](web/) — Next.js backend-for-frontend
- [`api/`](api/) — FastAPI service

## Fresh-machine setup

Requirements: Python 3.11+, Node 22+.

```bash
apps/setup.sh
```

Creates `apps/api/.venv` and installs its dependencies (including
ruff/mypy/pytest/httpx), then runs `npm install` in `apps/web`.

## Run

Both apps, with the same signing key (any value works locally as long as
both sides agree). The website also needs Postgres for sign-in: see
`web/README.md` ("Authentication locally").

```bash
# terminal 1
cd apps/api
source .venv/bin/activate
INTERNAL_SIGNING_KEY_ID=dev-key INTERNAL_SIGNING_KEY_SECRET=dev-secret-please-change \
  uvicorn app.main:app --reload --port 8000

# terminal 2
cd apps/web
INTERNAL_API_BASE_URL=http://localhost:8000 \
INTERNAL_SIGNING_KEY_ID=dev-key INTERNAL_SIGNING_KEY_SECRET=dev-secret-please-change \
  npm run dev
```

`apps/web`: http://localhost:3000 · `apps/api` docs: http://localhost:8000/docs (start it with `API_DOCS=1`)

On a home server, `../install.sh` sets up and runs both as one service.

## Check

```bash
apps/check.sh
```

Runs the same checks as `.github/workflows/apps-ci.yml` for both apps —
`ruff check`, `ruff format --check`, `mypy`, and `pytest` for `apps/api`;
`lint` and `build` for `apps/web` — and reports every failure rather than
stopping at the first one. Exits non-zero if anything failed.
