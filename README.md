# Saltline

A saltwater fishing forecast for the US coast. Pick a spot (one of the
curated beaches, piers and inlets, or any point you drop on the map) and
Saltline turns live NOAA and National Weather Service data into a plain
answer: how good the fishing is for the rest of today, the best hours to
go, what's biting, and how to rig for it, all fitted to how you fish.

## What it does

- **Today's forecast.** A 0–100 score with every reason behind it ("Why
  this score"), the best window to go, and an hour-by-hour chart of fishing
  activity, wind, gusts, near-shore waves, rain, thunder and fog. Today's
  score covers the rest of today, not tomorrow.
- **The next few days.** A card per day with its rating, best window, tide
  curve, wind and waves, plus the part-day stretches that matter (storms,
  fog, gusts or rain over your limits, wind against the tide in inlets).
- **Fitted to you.** Your profile (where and how you fish, what you fish
  for, keep or release, tackle, wind, surf, rain, cold and fog limits,
  usual times and tide) changes the score, the best window, the fish list,
  the rigs and the sinker sizes.
- **What's biting.** Fish ranked for the spot, season and water
  temperature, and lifted when people have reported them nearby lately, with bait, rig, hook and sinker for each, and recent nearby
  sightings.
- **Rules.** State size, bag and season rules per fish (resident or not,
  shore or boat, with your permits), "Can I keep it?" with a measuring
  board, and federal notices.
- **Guides.** A fish guide (575 fish), rigs and knots with drawings you can
  tap, and catching your own bait.
- **Your stuff.** Saved spots, a catch log that records the conditions and
  shows your patterns, alerts by email when a saved spot looks good, spot
  reports, and a data export.
- **Accounts.** Email and password, Google or Apple, two-step sign-in and
  passkeys. Catch spots, catch notes and permit numbers are encrypted at
  rest.

## How it's built

Two apps in [`apps/`](apps):

| App | What it is |
|---|---|
| [`apps/web`](apps/web) | Next.js (React, Tailwind). Every page, sign-in (Better Auth), and a backend-for-frontend: the browser only ever talks to it. |
| [`apps/api`](apps/api) | FastAPI. Fetches and combines the public data, scores it, and stores forecasts, preferences, saved spots, catches, alerts and permits. Only accepts requests signed by `apps/web`. |

Both use one PostgreSQL database with separate least-privilege roles and
schemas: `auth` for the website, `forecast` for the API. Architecture
decisions are in [`docs/architecture.md`](docs/architecture.md) and the
threat model in [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md).

### Data sources

All free and public, no API keys:

- **National Weather Service:** marine zone forecasts, hourly grid
  forecasts (wind, gusts, waves, rain, thunder, sky, visibility,
  temperature), surf zone forecasts and alerts
- **NOAA CO-OPS:** tide predictions, tidal currents, water temperature
- **NDBC buoys:** waves, wind and water temperature
- **iNaturalist:** recent fish sightings near a spot, which also lift those
  fish in "What's biting"
- Sun, moon and solunar times are calculated in the app.

## Run it

### On a home server (Debian or Ubuntu)

```bash
git clone https://github.com/ConnnnerDay/SaltLine.git
cd SaltLine
./install.sh
```

This sets up PostgreSQL, both apps, a private `saltline.env` with random
secrets, and a `saltline` systemd service that starts on boot. Run it
again after `git pull` to update. Details, and what to put in front of it
before exposing it to the internet, are in
[`apps/web/README.md`](apps/web/README.md) ("Running both apps on one
machine" and "Abuse protection").

### For development

Needs Python 3.11+, Node 22+ and PostgreSQL 16.

```bash
apps/setup.sh     # creates apps/api/.venv and runs npm install in apps/web
```

Then follow the database setup in [`apps/web/README.md`](apps/web/README.md)
("Authentication locally") and [`apps/api/README.md`](apps/api/README.md),
and run both apps with the same signing key:

```bash
# terminal 1
cd apps/api && source .venv/bin/activate
INTERNAL_SIGNING_KEY_ID=dev-key INTERNAL_SIGNING_KEY_SECRET=dev-secret-please-change \
  uvicorn app.main:app --reload --port 8000

# terminal 2
cd apps/web
INTERNAL_API_BASE_URL=http://localhost:8000 \
INTERNAL_SIGNING_KEY_ID=dev-key INTERNAL_SIGNING_KEY_SECRET=dev-secret-please-change \
  npm run dev
```

Open http://localhost:3000.

## Settings

The ones you're most likely to need. `install.sh` writes all of these into
`saltline.env`; each app's README has the full list.

| Variable | Used by | What it's for |
|---|---|---|
| `INTERNAL_SIGNING_KEY_ID`, `INTERNAL_SIGNING_KEY_SECRET` | both | Signs every request from the website to the API. Must match on both. |
| `INTERNAL_API_BASE_URL` | web | Where the API is (e.g. `http://127.0.0.1:8000`). |
| `DATABASE_URL` | both | Each app's own Postgres connection (different roles). |
| `BETTER_AUTH_SECRET` | web | Signs sessions and encrypts two-step secrets. |
| `NEXT_PUBLIC_SITE_URL` | both | The address people open; links, cookies and passkeys use it. |
| `SALTLINE_TRUSTED_ORIGINS` | web | Other addresses sign-in is allowed from. |
| `FIELD_ENCRYPTION_KEY_ID`, `FIELD_ENCRYPTION_KEY` | api | Encrypts catch spots, notes and permit numbers. Back it up. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_USE_TLS` | both | Email for alerts, confirmations and password resets. Unset: no email is sent and new accounts skip email confirmation. |
| `GOOGLE_CLIENT_ID`/`_SECRET`, `APPLE_*` | web | Optional Google and Apple sign-in. |
| `ALERTS_ENABLED`, `ALERT_POLL_SECONDS` | api | The background alert checker. |
| `SALTLINE_CLIENT_IP_HEADER` | web | Which header holds the real client IP behind a proxy (e.g. `cf-connecting-ip`). |

## Checks

```bash
apps/check.sh
```

Runs what CI runs (`.github/workflows/apps-ci.yml`): `ruff`, `mypy` and
`pytest` for the API, and lint and a production build for the website.
The browser tests (Playwright) are in `apps/web/e2e` and run in CI against
both apps and a real Postgres. `.github/workflows/security.yml` scans for
secrets and audits both apps' dependencies.

## Repository layout

```text
apps/
  api/          FastAPI service (app/, migrations/, tests/)
  web/          Next.js website (app/, lib/, e2e/)
  setup.sh      install both apps' dependencies
  check.sh      run CI's checks locally
docs/           architecture, threat model, roadmap and decision records
scripts/
  run-saltline.sh   starts both apps (what the systemd service runs)
install.sh      one-command home-server install and update
```

The `.project/` folder and `apt.txt`, `variables.env` and the
`*Build.bash`/`onStart.bash` files are NVIDIA AI Workbench project files.
