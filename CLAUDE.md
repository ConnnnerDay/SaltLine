# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> Before making a change, read [`AGENTS.md`](AGENTS.md) and
> [`docs/CANONICAL_ROADMAP.md`](docs/CANONICAL_ROADMAP.md).

## Active architecture in one sentence

The target is a Next.js backend-for-frontend with Better Auth, a signed
internal FastAPI service, fresh PostgreSQL on Neon, Vercel web hosting, and an
always-on Render API. Do not silently substitute React/Vite direct API calls,
custom JWT authentication, SQLite, or self-hosting. (`install.sh` runs the
same two apps on a home server; it is not a different architecture.)

## Layout

| Path | Role |
|---|---|
| `apps/web` | Next.js app: pages (`app/`), Better Auth (`lib/auth.ts`), the BFF routes under `app/api/`, and the signed client for apps/api (`lib/internal-api-client.ts`, `lib/internal-signature.ts`). Read `apps/web/AGENTS.md` first: this Next.js version differs from what you may know. |
| `apps/api` | FastAPI service. `app/api/v1/` routers; `app/providers/` one module per external source (NWS, CO-OPS, NDBC, currents, iNaturalist...); `app/domain/` the forecast logic; `app/infra/` database, HTTP client, signatures, field encryption; `migrations/` Alembic. |
| `docs/` | Architecture (ADRs), threat model, roadmap, decision records. |
| `install.sh`, `scripts/run-saltline.sh` | Home-server install and the script its systemd service runs. |

## Forecast data flow

1. The browser asks apps/web; apps/web calls apps/api with a signed request
   (`INTERNAL_SIGNING_KEY_*`), passing the signed-in user's id.
2. `app/domain/assembly.py:assemble_forecast` fetches every source
   concurrently and builds `ForecastConditions`: today's score per fishing
   style (`scoring.py:score_conditions`, over the rest of today), the
   period-by-period marine forecast, near-shore waves, tides, currents,
   sun/moon, and the day cards (`outlook.py`).
3. `guidance.py` ranks the fish for the spot, season and water, and
   lifts the ones reported nearby lately (`seen_nearby.py`), with bait, rig and that state's rules (`guidance_species.json`,
   `guidance_regulations.json`).
4. Forecasts are cached in memory per spot (`forecast_cache.py`,
   `infra/snapshot_cache.py`): fresh for 4 hours, rebuilt after the spot's
   local midnight.
5. `personalize.py:personalize` fits the cached forecast to the user's
   preferences (style, methods, targets, keep/release, tackle, comfort
   limits, usual hours) on every request; nothing personal is cached.

## Commands

```bash
apps/setup.sh                 # install both apps' dependencies
apps/check.sh                 # everything CI runs, both apps

# apps/api (from apps/api, venv active)
pytest -q
ruff check . && ruff format --check . && mypy .
alembic upgrade head
python -m scripts.generate_openapi_snapshot   # after changing API models

# apps/web (from apps/web)
npm run dev
npm run lint
npm run build
npx playwright test --trace off   # needs both apps and Postgres running
```

## Rules of thumb

- Never state fishing advice or regulations as blanket facts: rules depend
  on the water, the date, residency, permits and more, so they come from
  the regulation data for that place and day, and fish behavior is
  "often", not "always".
- Treat users' data as private: dropped map pins and catch spots can show
  where someone lives. Pins (`pt_...`) are never stored client-side, and
  catch spots, notes and permit numbers are encrypted at rest.
- The score covers the rest of today; part-day weather (fog, storms,
  gusts, waves, rain) is named by the hour, never blanketed over the day.
