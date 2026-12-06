# apps/api

The canonical FastAPI service named by
[`docs/CANONICAL_ROADMAP.md`](../../docs/CANONICAL_ROADMAP.md)'s technical
contract: versioned `/v1` endpoints, deployed on an always-on Render
service, signed and called only from `apps/web`'s backend-for-frontend —
never directly from a browser.

## How the fishing score works

Every forecast gets a **day score** out of 100 and a verdict, and each fish
in "What's biting" gets its own **fish score** and tier. The forecast page's
"Why this score" fold lists every factor behind a day's score, with its
points.

The day is scored separately for each way of fishing (see
[By fishing style](#by-fishing-style)). Signed-in anglers see it for their
main style, the first of their fishing types ("Mainly fish from" in
Preferences), everywhere a rating appears: the forecast, the 5-day
outlook, Saved spots, nearby spots, "Best of your spots", the catch log
and email alerts. Anyone else sees the surf score.

### Day score (`app/domain/scoring.py`, `score_conditions`)

Every day starts at **50**; each factor below adds or takes away points,
and the total is clamped to 0–100. The points shown are for surf fishing;
the styles that differ are in the next table.

| Factor | Source | Points |
|---|---|---|
| **Wind speed** (high end of the forecast range) | NWS marine zone, buoy | light ≤8 kt **+14** · ≤12 kt +8 · ≤16 kt +2 · ≤20 kt −8 · ≤25 kt −16 · stronger −26 |
| **Surf height** (high end of the range) | NWS marine zone, buoy | flat ≤1.5 ft **+10** · ≤3 ft +6 · ≤5 ft −4 · ≤7 ft −12 · bigger −22 |
| Wind direction | the way the spot's shore faces (else its coast) | offshore +4 (only up to 16 kt) · onshore −4; the factor names the shore ("on this south-facing shore") |
| **Season**: today's fish picks in their best water | fish guidance | 3+ fish **+6** · 1–2 fish +2 · some in season, none in their best water −2 · nothing in season −6 |
| Live water reading (not a monthly estimate) | NOAA CO-OPS | +1 |
| Water vs this month's normal | normals table | 5°F+ colder −5 ("cold snap") |
| Water over the last 24 hours | CO-OPS hourly | dropped 3°F+ −5 · cool water (<70°F) warmed 2°F+ +3 |
| Dawn / dusk bite window | sun times | +4 each, within 2 hours of sunrise or sunset |
| Solunar period | moon phase | excellent +8 · good +4 · fair 0 · poor −6 |
| Moon brightness | moon phase | +1 to +2 |
| Barometer, 3-hour trend | NWS station | falling +4 (not once the wind is strong or storms arrive) · rising −2 · rising rapidly −6 |
| Sky (daytime) | NWS forecast | overcast +3 · snow or ice −6 |
| Rain likely (60%+) | NWS forecast | −3 |
| Thunderstorms | NWS forecast | likely (60%+, or no "chance" in the wording) −15 · "chance of" −6 · "slight chance" −2 |
| Tide turning within 45 min of sunrise or sunset | CO-OPS predictions | +3 ("moving water in low light") |
| Tide size: the day's range vs the station's two-week average | CO-OPS predictions | big (1.2x+) +2 · small (0.7x and under) −1 |
| Strong tidal current (2 kt+) at the nearest current station within 5 mi | CO-OPS current predictions | surf 0 (by style: bridge +3, jetty +2, pier +1, kayak −5) |
| Freezing air (≤32°F) | NWS forecast | −3 |
| Gusts 25 kt+, at least 5 kt over the forecast wind | NDBC buoy | −4 |
| Groundswell, 12 s+ and 3 ft+ | NWS marine zone | −4 ("heavy shorebreak") |
| Rip current risk | NWS surf zone forecast | high −4 · moderate −1 |
| High surf warning / advisory | NWS alerts | −14 / −7 |
| Coastal flood warning · wind advisory · small craft advisory | NWS alerts | −6 · −5 · −4 |
| Freeze · excessive heat · dense fog · heat advisory · rip current · beach hazards | NWS alerts | −4 · −4 · −3 · −2 · −2 · −2 |

**Safety caps**, applied after the points:
- A gale, storm, hurricane, tropical storm, special marine, storm surge or
  tsunami **warning** makes the day **Poor**.
- **Thunderstorms likely** keep the day below Fair (a chance of them only
  costs points).

**Verdicts:** 80+ Excellent · 64–79 Good · 48–63 Fair · 32–47
Challenging · under 32 Poor.

The season factor is relative on purpose: a January day with winter fish
in their best water scores the same as a July day with summer fish, so
cold months aren't marked down just for being cold. Wind and surf carry the
most weight because they decide whether a spot can be fished at all.

**Your comfort limits** (signed in): a day over your max wind or surf drops
one verdict level and says so; the number is unchanged.

The 5-day outlook scores each day the same way from that day's marine
forecast, weather (storms, rain, sky), tides (turns near that day's sunrise
and sunset, and its tide size) and the season count.

### By fishing style

What matters depends on where you stand. Each style (`STYLE_PROFILES`)
changes only the rows below; everything else is as in the table above.

| | Wind | Surf / seas | Wind direction | Rip currents, beach hazards | Groundswell | Big / small tide | Small craft advisory · fog |
|---|---|---|---|---|---|---|---|
| **Surf, wade** | as above | as above | offshore +4 · onshore −4 | count | −4 | +2 / −1 | −4 · −3 |
| **Pier** | as above | barely counts until big: +8 · +6 · 0 · −4 · −12; high surf warning −6, advisory −2 | offshore +2 · onshore −2 | don't count | −1 | +4 / −2 | −1 · −3 |
| **Bridge** | as above | +8 · +6 · +1 · −2 · −6; high surf warning −2, advisory 0 | offshore +2 · onshore −2 | don't count | 0 | +5 / −3 | −1 · −3 |
| **Jetty** | as above | harder: +8 · +5 · −6 · −16 · −30; high surf warning −24, advisory −12 | offshore +4 · onshore −2 | don't count | −8 | +4 / −3 | −1 · −3 |
| **Kayak** | stricter: ≤6 kt +14 · ≤10 +8 · ≤12 −2 · ≤15 −12 · ≤20 −22 · more −32 | +10 · +2 · −8 · −18 · −30 (launching through it) | offshore **−2 to −10**, growing with the wind ("it blows you away from shore") · onshore −2 | don't count | −4 | −3 / +1 | **−16** · −8 |
| **Inshore boat** | ≤8 +14 · ≤12 +8 · ≤15 0 · ≤20 −10 · ≤25 −18 · more −28 | seas: +10 · +6 · −6 · −14 · −24 | doesn't apply | don't count | −2 | +2 / −1 | −12 · −8 |
| **Offshore boat** | ≤10 +12 · ≤14 +8 · ≤18 +2 · ≤22 −8 · ≤27 −18 · more −28 | seas: +10 · +8 · 0 · −10 · −22 | doesn't apply | don't count | −4 | 0 / 0 | −14 · −8 |

Surf and seas bands are ≤1.5 · ≤3 · ≤5 · ≤7 · over 7 ft. Wind is named by
its speed whatever the style ("very strong" to 33 kt, a gale from 34). A
wind advisory costs afloat styles −8 (shore −5).

When another style you fish has a better day, at least Fair after your
comfort limits, the forecast says so ("Good for pier fishing today").

### Fish score (`app/domain/guidance.py`)

Each fish that lives in the region is scored; those scoring 30 or more are
picks, and the best become "What's biting":

| Factor | Points |
|---|---|
| Water temperature | up to **50** in its ideal range, less toward the edges of its range; out of range, not a pick |
| Season | peak month **30** · good month 15 · off season 0 |
| Spawning, when spawning brings it within reach (inlets, the surf, a run past the piers) and the water is in its spawning range | +4 (fish that spawn offshore: 0) |
| A seasonal run on now in the region (`app/data/runs.json`) | +3 |
| Today's conditions for that fish (wind direction, wind, surf, time of day, by its preferences) | about −5 to +15 |

**Tiers:** 88+ Prime · 70+ Good · otherwise Fair. **The tier follows the
day:** on a Poor day every fish is held to Fair, and on a Challenging day
each drops one step, with a note above the picks.

## Status

**Feature bug hunt, round 2.** (1) Catch log: a catch dated in the future
or before 2000, or with a blank species, was accepted; and every catch got
*today's* water temperature, wind, waves and rating attached, so a
back-logged catch skewed "your patterns". Now rejected (422), species is
trimmed, and conditions are only snapshotted for catches within 12 hours
of now. (2) Regulation rows can carry `closed_periods` (exact "MM-DD" closure
dates), which override the month-level `season_status` reading on the
spot's local date (favourite picks
used the server's UTC date). Florida and Texas flounder rows corrected
(14"/5 and 15"/5, closed Oct 15-Nov 30), plus the Hawaii moi/ama'ama
closures. (3) Spot search tolerates a typo ("Galvston", "Wrightsvile")
when nothing matches outright.

**Fish data checked against real fishing (bug hunt).** Legacy fish that
weren't hand-picked had their regions guessed from water temperature and
were all tagged `shore`. `scripts/guidance_corrections.py` (applied by the
generator, so regenerating keeps it) fixes what a pass over real seasons,
ranges and rules found: deep-water groupers out of New England/Maryland;
white marlin at Ocean City, bluefin/mako/thresher in New England, ahi/
mahi/ono/marlin in Hawaii, albacore on the West Coast; black marlin moved
to Hawaii; billfish, deep reef fish and deep rockfish tagged `boat`;
aquarium reef fish, lampreys and trap-caught shellfish `incidental`; a new
`protected` access for possession-prohibited fish (sandbar, dusky, sand
tiger, Caribbean reef and Atlantic angel sharks, Nassau grouper, wolffish,
ocean pout, green sturgeon, cowcod, yelloweye) -- never picked. Gulf and
Florida inshore staples (red drum, trout, sheepshead, flounder...) no
longer drop out in normal 85-88F summer water, nor striped bass in
New England summer. Hawaii moi (Jun-Aug) and ama'ama (Dec-Mar) closed
seasons are honored via a new `closed_months` field, with corrected HI
regulation rows. Also fixed: the generator's spawn matcher gave Whiting the
king mackerel note (and King mackerel none). New tests in
`tests/test_guidance.py`.

**Fishing profile + personalized forecasts (original setup restored).**
`UserPreferences` adds `fishing_types`, `uses_lures`/`uses_live_bait`/
`uses_cut_bait` (yes/sometimes/no), `experience` and `profile_completed`
(migration `b5e2c8d4f106`). This supersedes the narrower v1 field list at
the product owner's request.

`app/domain/personalize.py` overlays the signed-in user's profile on a
copy of the shared, cached envelope; `GET /v1/forecasts/{id}` applies it
when the signed request carries a user id:
- A day over the user's wind/surf limit (high end of the range) gets an
  `over_comfort_limit` warning, `conditions.comfort`, and its verdict drops
  one level, with `score.personalized_from` and the reason added to the
  summary. The score number is unchanged.
- "Pack for today" drops lure rows for "no lures", and bait rows when both
  live and cut bait are "no".
- Anonymous requests, users without a profile, and any failure loading it
  all get the shared envelope unchanged.

Suite 508 passed.

**Live data sources repaired.** A live scan of all 101 curated spots found
only 47 with every source working. The legacy station ids had drifted:
- 32 tide stations had no water-temperature sensor
- 22 NWS marine-zone ids now 404 (NWS renumbered zones)
- 14 first buoys were gone
- 1 tide station was invalid

Fixes:
- `scripts/repair_location_sources.py` verifies every spot's sources
  against live data and swaps in only replacements that work: nearest
  water-temp station (30 mi), nearest tide station (25 mi, only after two
  failures), reporting buoys from NDBC's catalog (75 mi), and the marine
  zone NWS places a few miles offshore. Applied to
  `app/data/coastal_locations.json`: 22 zones, 15 buoy lists, 14
  water-temp stations, 1 tide station.
- New optional `CuratedLocation.water_temp_station` (water temperature
  used to always come from the tide station).
- `assemble_forecast` now tries a spot's buoys in order (up to 3), not
  just the first.
- Bug: CO-OPS' tide catalog (2.04 MB) exceeded `BoundedHTTPClient`'s 2 MB
  cap, so dynamic points never got their own tide station. Catalogs now
  use a per-request `max_bytes` (10 MB).

Re-scan: 80 of 101 spots fully working (was 47). The remaining gaps are
genuine: 18 spots with no working water-temp sensor within 30 mi keep the
labeled monthly average. Suite 496 passed.

**Species photo fetcher.** `scripts/fetch_species_photos.py` maps each
catalogue species to a hand-picked Wikipedia article and takes its lead
image. It keeps only free licenses (CC or public domain) per Commons
metadata, downloads Wikimedia's standard-size thumbnail (1280 or 330, as
Wikimedia asks bulk fetchers; never originals), resizes locally to 480px
JPEG with Pillow, and writes apps/web's `public/species/` and
`lib/species-photos.json`. It's incremental (`--force` refetches) and
paced with backoff on 429.

**Pack for today and live cams (original features restored).**
`FishingGuidance.pack` ports the legacy `build_trip_setup` (without the
per-user gear profile): lures, a color/action tip (murky, cold or
low-light warm water), bait, rig, hook and weight for up to three working
species, with "go heavier in rough surf". `GET /v1/locations/{id}/cams`
returns the legacy curated public cam links within 15 miles (default),
closest first, from `app/data/live_cams.json` (generated). Links only,
nothing embedded. 11 new tests; suite 492.

**Email alerts (original feature restored).** `app/domain/alerts.py` +
`/v1/me/alerts` (list with `email_configured`, `PUT` upsert one rule per
spot, `DELETE`), `alert_rule` table (migration `9a4d6e1f2c73`). A
background task started in `lifespan` (only when a database is
configured, and `ALERTS_ENABLED` isn't `0`) runs `run_alert_check` every
`ALERT_POLL_SECONDS` (default 1800) while `SMTP_HOST` is set. It emails
each rule at most once per local day, only 5 AM-8 PM at the spot, and only
when the verdict meets the rule (`should_alert`, pure). Failed sends are
retried on the next check, and one bad location or send never stops the
others. Mail reuses apps/web's `SMTP_*` settings. Rules are included in
account export and removed by account deletion. 23 new tests; suite 481.

**Limits, conditions-aware ranking, catch log (original features restored).**

- *Size/bag limits*: each `SpeciesPick` carries a `Regulation` for the
  location's state (min size, bag, season, notes, the state agency's
  official URL, snapshot month). It comes from
  `app/data/guidance_regulations.json`, which the generator cuts from the
  legacy snapshot down to catalogue species. It's flagged
  `possibly_outdated` past 6 months (legacy's `_STALE_MONTHS`), and no
  limit is ever borrowed from another state. The disclaimer now uses the
  roadmap's required wording, "Informational only — verify with official
  sources".
- *Season status*: `season_status(season, month)` reads the snapshot's
  season text for this month into `season_status` / `season_note`:
  `prohibited` ("No harvest: release it"), `release_only`, `closed` (by its
  dates, with the month it opens), `open`, or `check` when the text says
  it varies. Dates after "closed" are the closure; descriptive dates
  ("peak Apr–Sep", "rare stray Jun–Sep") are never read as a season, and a
  season that "varies" never gets a firm "closed". The web shows a badge
  on picks and limits, "Can I keep it?" says release when the season is
  shut, and a banner appears wherever limits show once the snapshot is
  past 6 months.
- *Link check*: `python -m scripts.check_regulation_links` (needs the
  network) requests every official-rules URL and exits 1 on any dead one.
- *Conditions-aware ranking*: legacy `_conditions_modifier` (-5..+15 for
  onshore/offshore wind, wind speed, surf height and time of day), driven
  by condition tags the generator copies from legacy's species sets with
  `ast`. Every adjustment adds its own reason to the pick.
- *Catch log*: `/v1/me/catches` (list newest first, log, delete, species
  suggestions), `catch_entry` table (migration `7c1e5d2a9b40`). Each entry
  stores a best-effort conditions snapshot from the forecast at log time;
  it's never refused when upstream data is down. Catches are included in
  account export and removed by account deletion.

Suite 458 passed; OpenAPI snapshot regenerated (new catch paths only).

**Species calendar.** `FishingGuidance.calendar` (`app/domain/guidance.py`,
`build_species_calendar`) ports the legacy `build_species_calendar` over
the sprint-35 catalogue. Each region species gets 12 months of
peak/good/off from its catalogue months, blanked where the region's
monthly average water temperature is more than 5°F outside its
survivable range (legacy's same slack). `assemble_forecast` passes the
location's monthly climatology. 4 new tests; suite 432 passed.

**Sprint 35 ("Fishing guidance")**: "Limited supported suggestions;
every recommendation explains why." Product-owner scope check done
(2026-11-16): a limited, region-gated catalogue, not the deferred
851-species experience. `app/domain/guidance.py` designs
`ForecastEnvelope.recommendations` (the last of sprint 11's four opaque
payloads) as `FishingGuidance`: up to 6 ranked `SpeciesPick`s with
bait, rig, hook, sinker, lures, a cold/warm explanation and plain-
language `reasons`, plus the `basis` (water temperature, whether it's
the monthly fallback, local month, region), a rough-surf `tackle_note`
and a regulations disclaimer.

- Catalogue: `app/data/guidance_species.json`, 26 common surf/pier
  targets copied field-for-field from the legacy
  `storage/species_data.json` by `scripts/generate_guidance_catalogue.py`,
  each offered only in the `conditions_region`s it lives in (4-13 per
  region). apps/api does not ship the full provisional dataset.
- Scoring ports legacy `_score_species`'s condition-independent parts
  unchanged (temperature fit 0-50 with survivable-range exclusion,
  season 0-30, threshold 30) and legacy's 65°F cold/warm explanation
  split. Not ported: the wind/wave/time-of-day modifier tables (product
  judgment not yet characterized) and seasonal explanation overrides.
- `tests/test_guidance.py` (28 tests) characterizes the ported scoring
  against legacy values, region gating, fallback labeling, the tackle
  note and timezone-correct month. Full suite 422 passed (was 393);
  `ruff`/`ruff format`/`mypy` clean; OpenAPI snapshot unchanged
  (`recommendations` stays an opaque object in the envelope schema,
  like `conditions`/`tides`/`hourly_outlook`).

Boots, has real CI, and now has:

- The canonical typed domain models (`app/domain/models.py` —
  `Location`, `Observation`, `SourceStatus`, `Confidence`, `Warning`,
  `ForecastEnvelope`; see the module docstring and `docs/architecture.md`'s
  ADR-003).
- A shared HTTP client policy for external providers
  (`app/infra/http_client.py` — `BoundedHTTPClient`): explicit
  connect/read timeouts, bounded exponential-backoff retries limited to
  transient failures (connection errors, timeouts, 429/502/503/504 — never
  4xx), a streamed response-size limit, a fixed identifying User-Agent,
  and structured `ProviderError` subclasses instead of leaking raw
  `httpx` exceptions, plus `get_json`/`get_text` for JSON and plain-text
  providers alike (`get_text` added in sprint 15 for NDBC). Every future
  provider adapter (NWS, NOAA CO-OPS, NDBC — sprints 13-15) is built on
  this, per ADR-003.
- The first provider adapter, NWS (`app/providers/nws.py`): typed
  marine-zone wind/wave/direction parsing and fetch
  (`parse_marine_zone_conditions`/`fetch_marine_zone_conditions`), and
  active-alerts parsing and fetch for a point or a state
  (`fetch_point_alerts`/`fetch_state_alerts`), ported from the legacy
  `services/nws.py` behind characterization tests, not a verbatim
  carry-over — see the module docstring for what's deliberately deferred
  (gridpoint wind fallback, current-weather observations).
- The second provider adapter, NOAA CO-OPS
  (`app/providers/noaa_coops.py`): water temperature
  (`fetch_water_temperature`) and tide predictions
  (`fetch_tide_predictions`), ported from the legacy `services/noaa.py`
  behind characterization tests, including DST-transition timestamp
  parsing via `zoneinfo`. See the module docstring for what's
  deliberately deferred (wind/currents/environmental-metrics fetches,
  the tide-chart SVG rendering helper) and why fallback-to-monthly-average
  policy isn't ported here.
- The third provider adapter, NDBC (`app/providers/ndbc.py`): buoy
  wind/wave/pressure parsing (`parse_realtime_text`) and fetch
  (`fetch_buoy_observation`) from the fixed-width `realtime2` text feed,
  ported from the legacy `services/ndbc.py` behind characterization
  tests covering missing columns (a buoy that doesn't report a field at
  all) and missing-value markers (`MM`, `99.0`, ...) distinctly. See the
  module docstring for what's deliberately deferred (pressure trend and
  fishing-impact narrative — scoring concerns, not a provider adapter's).
- The fourth provider adapter, astronomy (`app/providers/astronomy.py`):
  sunrise/sunset, civil/nautical/astronomical twilight, lunar details,
  and solunar major/minor fishing periods — pure math (NOAA's
  simplified solar-position algorithm, a synodic-month lunar-phase
  approximation), no network calls, unlike the other three adapters.
  Ported from the legacy `services/astro.py` behind characterization
  tests spanning coasts (Atlantic/Pacific), seasons, and timezones
  (including a non-DST-observing zone and a polar-latitude clamping
  case), with typed timezone-aware `datetime`s instead of pre-formatted
  12-hour strings. See the module docstring for the other adaptations
  (removed duplicate formula, removed a lat/lng-== 0 "unset" sentinel
  that was a latent bug, and the day-boundary approximation carried
  over unchanged from the legacy math). `app/infra/timezones.py` (new)
  holds the `ZoneInfo`-with-fallback helper this adapter shares with
  sprint 14's NOAA CO-OPS adapter, which was refactored to use it too.
- Station catalog resolution (`app/providers/stations.py`): fetches the
  public NOAA CO-OPS (tide-prediction and water-temperature) and NDBC
  station catalogs, and pure `nearest_coops_station`/
  `nearest_ndbc_stations` distance-ranking functions over an
  already-fetched catalog — the metadata that lets the other three
  network adapters be pointed at *any* US coastal coordinate, not just
  curated locations. Catalog fetches degrade to `[]` on failure rather
  than raising (metadata-for-routing, not a decision-relevant reading —
  see the module docstring for the contrast with sprint 14). Adds
  `StationCatalogCache`, an explicit, injectable-clock, idempotent TTL
  cache (a positive TTL for a successful fetch, a short negative TTL
  for a degraded one) replacing the legacy module's implicit
  module-level `dict` + lock, characterized in
  `apps/api/tests/test_stations_provider.py` without sleeping in tests.
- Coastal coordinate validation (`app/providers/coastal_bounds.py`):
  `is_valid_coordinate` (lat/lng range check) and
  `classify_coast_region` (a coarse bounding box per supported coast —
  Atlantic, Gulf, Pacific, Alaska, Hawaii — both pure, offline, no
  station lookup needed), plus `gate_coastal_point`, the actual
  inland-rejection mechanism ported from `locations.py`'s
  `_DYN_GATE_MILES` gate: a point counts as coastal only if it's
  within `max_miles` (default 60) of a real station in sprint 17's
  catalogs. See the module docstring for what's deliberately deferred
  (the legacy gate's additional curated-location fallback, which
  needs the curated-locations dataset — sprint 19's job).
- Location resolution (`app/providers/locations.py`): the curated
  101-spot location dataset and dynamic (any-coordinate) location
  resolution, ported from `locations.py`. `app/data/coastal_locations.json`
  and `app/data/water_temps.json` are a **documented mechanical move**,
  not hand-transcribed — generated by `ast.literal_eval`-parsing the
  legacy module's `COASTAL_LOCATIONS`/`_WATER_TEMPS` literals directly,
  guaranteeing byte-for-byte fidelity. `find_nearest_locations`,
  `timezone_for_point`, `monthly_water_temps_for_region`,
  `format_dynamic_id`/`parse_dynamic_id`, and `resolve_dynamic_location`
  are pure functions over already-loaded data, golden-tested in
  `apps/api/tests/test_locations_provider.py` against known curated
  spots (Montauk NY, Wrightsville Beach NC — the same fixture
  coordinates used throughout sprints 13-18's tests — and Poipu HI).
  `resolve_dynamic_location` composes sprint 17's station catalogs with
  the curated dataset the same way the legacy
  `_resolve_dynamic_location` did, just decoupled from fetching them.
- Observation normalization (`app/domain/normalize.py`): wraps sprints
  13-15's provider-specific typed outputs (NWS, NOAA CO-OPS, NDBC) into
  `app.domain.models.Observation`, the canonical provenance-carrying
  vocabulary from sprint 11's ADR-003 domain models. A domain-layer
  concern, not a provider one — see the module docstring for what's
  deliberately out of scope (astronomy isn't measured so isn't
  wrapped; categorical fields like wind direction have no unit;
  NWS's forecast ranges become an `ObservationRange` of paired
  low/high `Observation`s rather than one lossily-collapsed value;
  fallback-value substitution stays forecast-assembly's job, sprint
  21, as repeatedly deferred since sprint 14).
- Forecast assembly (`app/domain/assembly.py`, `assemble_forecast`):
  concurrently fans out to NWS, NOAA CO-OPS, and NDBC (sprints 13-15)
  plus astronomy (sprint 16), and assembles a typed `ForecastEnvelope`
  — the "one upstream failure doesn't blank the forecast" mechanism.
  Designs `ForecastEnvelope.conditions` (sprint 11 left it opaque for
  this sprint to own): each provider's normalized output as its own
  field, not merged into one reconciled value — that's forecast
  *scoring*'s job (sprint 22). Water temperature finally gets the
  fallback-to-monthly-average substitution repeatedly deferred here
  since sprint 14, labeled via `Observation.is_fallback`/
  `fallback_reason`, never presented as a live reading. `ForecastState`/
  `Confidence` are intentionally basic — full distance/age/fallback
  degradation policy is sprint 23's job. `apps/api/tests/
  test_assembly.py` exercises the full 2**3 = 8 present/absent matrix
  across the three fallible sources.

- Forecast scoring (`app/domain/scoring.py`, `score_conditions`): the
  0-100 go/no-go index and plain-language explanation, ported from the
  legacy `domain/forecast.py:score_conditions` plus the wind-orientation/
  onshore-offshore-direction mapping from `domain/species.py` (carried
  over verbatim per that module's own "single authoritative function"
  warning). Deliberately decoupled from sprint 21's `ForecastConditions`:
  it scores an already-reconciled `wind_range`/`wave_range` pair (plus
  optional wind direction, water temperature, sun times, and solunar
  data), not the assembly envelope directly — picking a source when both
  NWS and NDBC report is a future wiring step, not this sprint's job.
  Scores wind speed, wave height, wind direction (onshore/offshore by
  coastline orientation), water-temperature comfort band (with a small
  bonus for a live, non-fallback reading), dawn/dusk light window, and
  solunar rating/illumination — all thresholds and verdict tiers
  unchanged from the legacy function. See the module docstring for what's
  deliberately deferred and why: tide-based bonuses (sprint 34, no tide
  data fetched yet), fishing-type personalization and angler comfort
  thresholds (sprint 36, no user preferences yet), and water-quality/HAB
  signals (still-open product question from
  `docs/R1_RECONCILIATION_AUDIT.md`, re-flagged rather than silently
  ported or dropped). `apps/api/tests/test_scoring.py` characterizes
  every threshold band, the four coastline orientations, the verdict
  tiers, and the `None`-input → `Unknown`-verdict path. (Since extended:
  see [How the fishing score works](#how-the-fishing-score-works) for the
  current factors.)

- Confidence model (`app/domain/confidence.py`, `assess_confidence`): a
  four-factor evidence-quality score with **no legacy precedent** —
  `docs/product-definition.md`'s Confidence section ("derived from
  source coverage, observation age, station distance, and fallback
  use") was never implemented in the legacy Flask app at all, so this
  is this recovery's own design against the product contract, replacing
  sprint 21's interim HIGH/MEDIUM/LOW-from-liveness stub. Starts at 100
  points and applies an independent, documented penalty per degrading
  factor found — an unavailable/degraded `SourceStatus` per source, an
  aging/stale observation per two age thresholds, a fallback-flagged
  observation, and a far/very-far station distance (the "far" bound
  deliberately sits inside sprint 18's 60-mile coastal-gate cutoff) —
  reporting each as a reason code in `Confidence.reasons` so the
  product contract's "always show the reasons for reduced confidence"
  requirement has something to render. Deliberately decoupled from
  `app.domain.assembly`, matching sprint 22's scoring module: takes
  already-computed source statuses, observations, and station distances
  as explicit parameters rather than reaching into `ForecastEnvelope`
  itself — wiring this into `assemble_forecast` in place of its interim
  stub is a follow-up, not this sprint's job. `apps/api/tests/
  test_confidence.py` covers every factor independently, boundary ages
  and distances, mutual exclusivity within each two-tier band, multiple
  factors combining, and score clamping at zero.

- Snapshot caching (`app/infra/snapshot_cache.py`, `SnapshotCache[T]`):
  an injectable-clock, per-key, single-flight in-memory cache
  generalizing sprint 17's `StationCatalogCache[T]` (single global
  value, one TTL) to multiple keys and a two-tier freshness policy.
  `fresh_ttl_seconds` defaults to 4 hours, matching the legacy
  `forecast_cache` cadence named in the sprint ledger; `stale_ttl_seconds`
  and everything below it have no legacy precedent — legacy's cache
  only ever had "hit" or "miss," never a policy for what to serve when
  a refresh itself fails. Built from `docs/product-definition.md`'s
  Stale-state definition and the product contract's Reliability bullet,
  extended from "one upstream source failing" (sprints 21-23) to "the
  whole refresh failing": a cache entry younger than `fresh_ttl_seconds`
  is a fresh hit (no fetch called); between the two TTLs it's a stale
  hit that attempts a refresh; at or past `stale_ttl_seconds` it's
  evicted and treated as a miss; and if a refresh fetch raises while a
  still-eligible entry exists, that entry is returned labeled
  `is_fallback=True` instead of propagating the error (a true miss, or
  an entry already evicted for being past `stale_ttl_seconds`, has
  nothing to fall back to and still propagates). `get_or_refresh` is
  single-flight per key via a per-key `asyncio.Lock`. This sprint does
  not replicate legacy's SQLite storage layer (no Postgres connection
  yet) or its background-daemon refresh — see the module docstring —
  and wiring this cache around `assemble_forecast`, keyed by location
  id and producing `ForecastState.STALE` on a fallback hit, remains a
  follow-up alongside sprints 22/23's scoring/confidence wiring.
  `apps/api/tests/test_snapshot_cache.py` covers fresh hit, stale hit,
  miss, expiry, fallback-on-fetch-failure, and single-flight
  concurrency (both same-key serialization and different-key
  non-blocking) independently.

- The `/v1` HTTP surface (`app/api/v1/locations.py`,
  `app/api/v1/forecasts.py`): `GET /v1/locations/search`,
  `POST /v1/locations/resolve`, `GET /v1/forecasts/{location_id}`, and
  `POST /v1/forecasts/{location_id}/refresh` — four of the six routes
  the canonical roadmap's "Required API surface" names. `GET`/
  `PATCH /v1/me/preferences` are deliberately not attempted: they need
  Better Auth (sprint 28) and a Postgres-backed preferences store,
  neither of which exists yet. No new domain logic — `search`/`resolve`
  are thin wrappers over sprint 19's location functions (plus a new
  `search_curated_locations`/`find_curated_location` pair), and
  `GET /v1/forecasts/{id}` returns exactly the `ForecastEnvelope`
  sprint 21's `assemble_forecast` already builds. `refresh` is
  deliberately identical to `GET` today — `assemble_forecast` doesn't
  cache anything yet (sprint 24's `SnapshotCache` isn't wired into it,
  a named follow-up), so there's nothing yet for `refresh` to force
  bypassing. `app/api/deps.py` holds the app-lifetime `AppState`
  (pooled `BoundedHTTPClient` + the three station-catalog caches,
  created in `app/main.py`'s FastAPI `lifespan` and injected via
  `Depends`) and the shared `resolve_location_id` helper both routers
  use, so a location resolved explicitly and one resolved implicitly by
  a forecast lookup give the same answer for the same id.
- An OpenAPI breaking-change guard (`tests/openapi_snapshot.json`,
  `scripts/generate_openapi_snapshot.py`): mirrors sprint 11's
  domain-model schema-snapshot pattern — any route or schema change
  that isn't a deliberate, reviewed regeneration fails
  `test_openapi_snapshot.py`. Verified against a real running server
  (`uvicorn app.main:app`), not just `TestClient`: `/health/live`,
  `/v1/locations/search`, and `/openapi.json` all responded correctly
  and the live OpenAPI schema matched the committed snapshot exactly.
- Sprint 22's scoring wired into `app/domain/assembly.py`:
  `ForecastConditions.score` is a real `ForecastScore` on every
  forecast, computed by a source-reconciliation policy assembly now
  owns — the NWS marine-zone range is preferred over the NDBC buoy's
  single live reading when both are present (the buoy's value becomes
  a degenerate zero-width range only as a fallback), and wind direction
  prefers NWS's parsed value over the buoy's. `GET /v1/forecasts/{id}`
  therefore returns a populated go/no-go score, not just raw
  per-source readings. Discovered via this wiring's manual real-server
  smoke test (a live network call this sandbox's proxy rejects with
  `httpx.ProxyError`, not `httpx.ConnectError`): `app/infra/
  http_client.py`'s `BoundedHTTPClient` only caught `ConnectError`, not
  the broader `httpx.TransportError` family, so a proxy/read/write/
  pool-timeout failure would have escaped as an unhandled exception
  instead of degrading one source gracefully — fixed and characterized
  in `test_http_client.py`.
- Sprint 23's confidence model wired in too: `ForecastEnvelope.confidence`
  now comes from a real `assess_confidence` call instead of assembly's
  old liveness-only stub, given per-source status, one `AgedObservation`
  for water temperature (age + fallback status), and — for dynamic
  points — a `StationDistance` built from `location.anchor_miles`.
  That required a small plumbing addition: `ResolvedLocation` (`app/
  providers/locations.py`) gained an `anchor_miles: float | None` field,
  populated by `resolve_dynamic_location` (previously computed and
  discarded) and left `None` for curated locations (they *are* the
  named station, so no distance factor applies) and for points where no
  anchor was found at all. This is a deliberate simplification, not a
  full per-source distance breakdown: `resolve_dynamic_location` only
  ever returns the single *nearest* anchor's distance, not one per
  fallible source — documented in `assembly.py`'s module docstring.
  `POST /v1/locations/resolve`'s response schema picked up the new
  field, regenerating `tests/openapi_snapshot.json` — reviewed as a
  one-field, additive diff, exactly the deliberate-regeneration flow
  the breaking-change guard exists for.
- Sprint 24's `SnapshotCache` wired in too, closing the last of the
  three unassigned wiring pieces: `app/domain/forecast_cache.py` wraps
  sprint 21's `assemble_forecast` in the cache, keyed by location id,
  not inside `assemble_forecast` itself — assembly stays a pure
  "assemble one envelope right now" function. `GET /v1/forecasts/{id}`
  (`get_or_assemble_forecast`) serves a fresh cached envelope when one
  exists; `POST /v1/forecasts/{id}/refresh`
  (`refresh_and_assemble_forecast`) bypasses the freshness check
  entirely and forces a live assemble, repopulating the cache — the
  distinguishing behavior sprint 25's router docstring promised it once
  this landed. `SnapshotCache` gained a `force_refresh` method for
  exactly that ("bypass the TTL, still fall back to the last known-good
  value on failure"), sharing `get_or_refresh`'s fallback/single-flight
  logic via a new private `_fetch_and_store` helper. A fallback hit
  (the wrapped assemble raising) is relabeled `ForecastState.STALE` —
  documented as a **practically dormant path**: `assemble_forecast`
  never raises by design (every fallible source degrades internally),
  so there's normally nothing for the cache's fallback branch to catch.
  Both cache-wrapper functions accept an injectable `assemble` callable
  (defaulting to the real one) specifically so `tests/
  test_forecast_cache.py` can substitute a deliberately failing
  stand-in and actually exercise that dormant path — the same "test the
  seam directly" approach sprint 24's own `SnapshotCache` tests already
  use. Router-level tests confirm the wiring end-to-end: a second `GET`
  doesn't re-hit any upstream, and `refresh` does even immediately
  after a `GET`.
- Sprint 26, performance budget ("bounded parallel calls, no
  duplicates, warm p95 under 750 ms"): `BoundedHTTPClient`
  (`app/infra/http_client.py`) now sets `httpx.Limits` explicitly
  (`max_connections`/`max_keepalive_connections`, defaults 20/10) —
  despite ADR-003 naming "bounded concurrency" as part of the design
  from the start, the client had silently relied on httpx's own
  unexamined defaults until now. **Only takes effect when httpx builds
  its own transport** — a caller-supplied `transport` (every test in
  this codebase, via `httpx.MockTransport`) bypasses `limits` entirely,
  so `test_http_client.py` characterizes it by constructing a
  no-mock-transport client and inspecting the real transport's
  connection pool, not by exercising it through a mock. "No duplicates"
  under genuine concurrent HTTP requests (not just sequential) and
  "warm p95" are both characterized in the new
  `tests/test_performance_budget.py`: `httpx.AsyncClient` +
  `httpx.ASGITransport` drives the real FastAPI app with real
  `asyncio.gather`-driven concurrency (Starlette's synchronous
  `TestClient` can't produce genuine overlapping requests) — three
  concurrent `GET`s for the same location produce exactly one upstream
  marine-zone call, proving sprint 24's single-flight caching holds at
  the HTTP layer, not just the domain layer sprint 24/the caching-wiring
  follow-up already tested. Warm p95 is measured with real wall-clock
  timing over 20 already-cached requests (no fake clock — "warm" means
  no network call should happen at all, which this test also verifies
  directly): measured p95 ≈ 2.8ms against the 750ms budget, roughly
  270x headroom. This measures the warm path's *local* processing
  latency only — a real end-to-end cold-path p95 against live upstreams
  can't be measured in this sandboxed CI environment
  (`docs/R2_CI_BASELINE.md`'s no-live-provider-dependence rule) and
  remains open acceptance evidence for whenever this runs somewhere
  with real network access.
- Sprint 13's own deferred gridpoint-wind fallback, picked up now that
  Phase 2 is otherwise closed out: `app/providers/nws.py` gained
  `fetch_gridpoint_wind`/`parse_gridpoint_wind` (`GridpointWindForecast`
  — wind-only, no wave data, since it's a land-point forecast), ported
  from the legacy `_try_nws_gridpoint`. `app/domain/assembly.py` wires
  it in as a *last-resort* wind source: fetched only when neither the
  marine-zone forecast nor the NDBC buoy provide wind, as one extra
  sequential call (not part of the initial `asyncio.gather`) rather
  than on every request, per sprint 26's "bounded parallel calls, no
  duplicates" performance-budget discipline. A successful gridpoint
  fetch rescues `ForecastState` (FRESH instead of PARTIAL) and feeds a
  `SourceStatus`/warning into the confidence model, but — being
  wave-blind by nature — **cannot by itself rescue `score`**:
  `score_conditions` still needs both wind and wave to produce a
  number (sprint 22's contract, unchanged), so `score` stays
  `None`/`UNKNOWN` whenever wave is unavailable from every source,
  gridpoint included — documented explicitly rather than left as a
  surprising gap. The legacy module's current-weather observations
  (`fetch_current_weather` — air temp, humidity, heat index, recent
  precipitation) remain deliberately deferred: nothing in the canonical
  roadmap's required `ForecastConditions` shape names them, so porting
  now would be inventing product scope, not closing a named gap.
  `tests/test_nws_provider.py` gained 8 new tests for the parser/fetch
  functions; `tests/test_assembly.py` gained coverage for the rescue
  case, the state-vs-score distinction above, and that gridpoint is
  never fetched when marine-zone wind is already available (proven
  with a mock transport that raises on any unexpected `/points/`
  request, not by absence of assertions).
- Sprint 14's own deferred CO-OPS wind fallback, picked up right after
  sprint 13's gridpoint fallback: `app/providers/noaa_coops.py` gained
  `fetch_coops_wind` (`CoopsWindReading`), ported from the legacy
  `_try_coops_wind` — the latest wind reading from the same CO-OPS
  station already used for water temperature. `app/domain/assembly.py`
  now tries a genuine **two-step last-resort chain** in the exact
  priority order the legacy `domain/forecast.py:get_marine_conditions`
  used: CO-OPS wind first, then NWS gridpoint wind only if that also
  comes up empty — stopping as soon as one succeeds, so the typical
  case (marine-zone or buoy already has wind) never pays for either.
  Same non-critical resilience posture as gridpoint wind (degrades to
  `None`, doesn't raise) and the same score-vs-state distinction (can
  rescue `ForecastState` to FRESH, can't rescue `score` — no wave data
  from either fallback). Currents, environmental metrics (air temp,
  humidity, visibility, pressure, salinity, conductivity), and the
  tide-chart SVG helper remain deliberately deferred: nothing in the
  required `ForecastConditions` shape or `docs/product-definition.md`'s
  dashboard-hierarchy list names tidal currents or these metrics.
  `tests/test_noaa_coops_provider.py` gained 5 tests for the new fetch
  function; `tests/test_assembly.py` gained a `coops_wind_ok` client
  parameter (matching `gridpoint_ok`'s pattern), a dedicated CO-OPS-
  wind rescue test proving gridpoint is never reached when CO-OPS wind
  already succeeded, and the existing gridpoint tests were updated to
  isolate gridpoint's own behavior with `coops_wind_ok=False`.

- Sprint 44's internal-signature verification primitive (partial):
  `app/infra/internal_signature.py` implements ADR-004's
  (`docs/architecture.md`) HMAC-SHA-256 request-signing contract for the
  Next.js BFF → FastAPI boundary — canonical method/path (including query
  string)/body-digest/user-id/issued-at/expires-at/request-id/key-id,
  constant-time signature comparison, a clock-skew window, expiration,
  and replay detection by request ID with an injectable-clock
  `ReplayGuard` (per-entry expiry, same pattern as `SnapshotCache`).
  `app/api/internal_auth.py` wraps it as a FastAPI dependency
  (`InternalAuthDependency`, constructor-injected keys/clock for
  testability, matching `SnapshotCache`/`StationCatalogCache`'s style)
  that fails closed — no configured signing keys is a 500, never a
  silent pass-through. No legacy precedent: the legacy Flask app is
  single-process with no internal service boundary to sign across.
  `tests/test_internal_signature.py` covers the pure primitive (valid
  signature, tampered body/method/path, expired, clock-skew, validity-
  window-too-long, unknown key id, previous-key rotation, replay
  detection, replay-guard pruning); `tests/test_internal_auth.py` covers
  the FastAPI dependency layer against a throwaway app (missing headers,
  invalid signature, body tampered in transit, expired, malformed
  timestamp header, replay, and fail-closed with no configured keys).
- **Sprint 44's signature requirement is now wired onto the real `/v1`
  routers** (`app/api/v1/locations.py`/`forecasts.py`, via each
  `APIRouter`'s `dependencies=[Depends(require_internal_signature)]`):
  `apps/web` grew a matching signer
  (`lib/internal-api-client.ts`/`internal-signature.ts`) that computes
  the identical canonical string and HMAC, so the check is no longer
  unsatisfiable by its only real client. A plain function `Depends()`
  adds nothing to the OpenAPI schema (FastAPI only documents
  `fastapi.security` classes), so `tests/openapi_snapshot.json` is
  unaffected. Every other router test in this suite overrides
  `require_internal_signature` to a no-op via `app.dependency_overrides`
  (matching `get_app_state`'s existing pattern) — they're about
  router/domain behavior, already covered elsewhere. The one exception,
  `tests/test_internal_api_wiring.py`, deliberately does *not* override
  it: it monkeypatches real signing-key env vars and proves, against the
  real app, that an unsigned request is rejected (401), a correctly
  signed one succeeds (200), and no configured keys fails closed (500).
  `user_id` stays empty on every request for now — no Better Auth
  (sprint 28) session exists yet to source a real one from, and ADR-004
  only requires it "when required," which nothing here does until
  accounts exist. Verified against two real running servers (`uvicorn`
  + `next dev`) with matching dev signing keys: an unsigned curl to
  `apps/api` got a real 401, and `apps/web`'s forecast page (see that
  app's README) rendered a real, gracefully degraded forecast
  end-to-end through the signed path.
- Sprint 34's backend half (tide predictions, not the accessible-chart/
  text-alternative rendering, which is `apps/web`'s job):
  `app/domain/assembly.py` fetches tide predictions
  (`app.providers.noaa_coops.fetch_tide_predictions`, already built)
  in the same `asyncio.gather` as the other independent sources, for a
  local-date window (today through two days out, computed in the
  *location's* timezone via `app.infra.timezones.safe_zone` — not a
  naive UTC date, which could be off by a day). `ForecastTides`
  (station id + upcoming high/low predictions) is the sprint-34-owned
  shape of `ForecastEnvelope.tides`, populated on success and left
  `None` with an advisory `Warning` on failure — there's no fallback
  substitute for tide predictions the way water temperature has a
  monthly average, so "unavailable" is the honest answer. Verified
  against a real running server: the `noaa_coops:tides` source
  correctly reports `unavailable` with a real "could not connect to
  api.tidesandcurrents.noaa.gov" detail in this sandboxed environment
  (upstream calls are blocked per `docs/R2_CI_BASELINE.md`), proving
  the degrade-gracefully path end-to-end, not just in mocked tests.
- This PR continues sprint 34 with its remaining "timing" scope:
  `app/domain/timing.py`'s `build_hourly_outlook` ports the legacy
  `domain/forecast.py:build_activity_timeline` — a 24-hour,
  one-value-per-hour fish-activity estimate combining dawn/dusk,
  solunar major/minor periods, tide-change windows, a night-hours
  penalty (partially offset by a bright-moon nocturnal-feeding boost),
  and a wind-conditions activity ceiling — as an *adapt*, not a
  verbatim carry-over: it consumes this recovery's own typed inputs
  (`app.providers.astronomy`'s `SunTimes`/`SolunarTimes`, the tide
  predictions `app.domain.assembly` already fetches, and the wind range
  that module has already reconciled from NWS/NDBC/the wind fallback
  chain) instead of re-parsing legacy's pre-formatted strings. Wind
  thresholds are converted from the legacy mph values to this
  recovery's canonical kt unit. `app.domain.models.ForecastEnvelope.
  hourly_outlook` is now populated on every request — unlike `tides`,
  it never degrades to `None`, since astronomy is pure computation and
  both tide predictions and wind range are already-optional inputs the
  function tolerates being absent. Barometric-pressure-trend (no typed
  pressure-trend data exists yet — deferred to sprint 35) and
  `build_best_times`'s labeled-window summary (needs sprint 36's
  user-preferences data for its bridge/jetty and preferred-time/
  tide-preference boosts) are deliberately not ported — see the module
  docstring. `apps/api/tests/test_timing.py` characterizes dawn/dusk
  boosting, major-vs-minor solunar banding (including that a minor
  period never downgrades an overlapping major one), reason
  deduplication, bright-moon boosting, high-vs-low tide boost magnitude,
  same-day-only tide filtering, wind-conditions damping, and the
  is-now/peak flags — 18 tests, all passing. Verified against the real
  `/v1/forecasts/{id}` endpoint (not just the unit tests): with every
  live upstream blocked in this sandbox, `hourly_outlook` still comes
  back fully populated with real dawn/solunar reasoning (e.g. hour 6
  tagged `prime`, reasons `["Dawn", "Minor solunar"]`, `peak: true`),
  proving the "astronomy always resolves" claim end-to-end. All of
  `apps/api`'s checks (ruff, ruff format, mypy, pytest — 344 passed)
  pass clean.
  `tests/test_assembly.py` covers presence, the local-date-window
  computation, and degrade-on-failure independently.
- Post-sprint-32: `ForecastConditions` (`app/domain/assembly.py`) gains
  `wind_range_kt`/`wave_range_ft`/`wind_direction` — the exact
  already-reconciled wind/wave range and direction `score_conditions`
  was computed from (including the last-resort wind-fallback-chain
  result, when it fires), exposed as their own fields instead of only
  living as local variables. Added so `apps/web` can show a
  wind/wave/water-temperature "conditions" summary using the same
  numbers the go/no-go score used, rather than re-deriving this
  module's NWS-marine-zone-over-NDBC-buoy source-preference policy
  from the raw per-source fields on the frontend a second time (and
  risking drift from it). `apps/api/tests/test_assembly.py` extends
  four existing tests (marine-zone-preferred, buoy-fallback,
  direction-preference, gridpoint-wind-rescue) with exact-value
  assertions on the new fields, plus a presence assertion in the
  present/absent matrix, rather than adding parallel duplicate tests.
  All of `apps/api`'s checks (ruff, ruff format, mypy, pytest — 344
  passed) pass clean.
- Sprint 41's dependency-free half ("Structured observability, one
  request trace across web/API/sources with safe context" — no
  observability vendor): `app/infra/request_logging.py`'s
  `log_requests` middleware (wired onto `app.main.app` via
  `app.middleware("http")`) emits one structured JSON trace line per
  request — `request_id`/method/path/`status_code`/`duration_ms`,
  "safe context" meaning exactly that and nothing else, no query
  string/headers/body — correlated with `apps/web/lib/
  internal-api-client.ts`'s own trace line for the same call via
  ADR-004's `X-Internal-Request-Id` header, already generated for
  signing rather than a new correlation scheme. Fires even for a
  request that never reaches a route handler (an unsigned call
  `require_internal_signature` rejects), since Starlette middleware
  wraps the whole ASGI call — `apps/api/tests/
  test_request_logging.py` proves this explicitly. Caught and fixed a
  real bug: the middleware's `logger.info(...)` calls were silently
  dropped under a real `uvicorn app.main:app` run (uvicorn only wires
  up its own loggers; nothing else calls `logging.basicConfig()`),
  while pytest's `caplog` fixture had been masking this by attaching
  its own handler regardless — fixed with an explicit
  `StreamHandler(sys.stdout)` on the logger itself. Verified
  end-to-end against two real running servers: grepped the same
  `request_id` out of both services' real log output for one real
  page load, not asserted from unit tests alone — and in the process
  caught and corrected a real inaccuracy already merged in `apps/web`
  (sprint 49's `generateMetadata`/`cache()` dedup claim; see
  `docs/CANONICAL_ROADMAP.md`'s sprint 41 checkpoint entry for the
  full account). All of `apps/api`'s checks (ruff, ruff format, mypy,
  pytest — 348 passed) pass clean.

This PR also renames the FastAPI app title from the placeholder
"Surf & Pier Forecast API" to **"Saltline API"** (`app/main.py`) —
`apps/web`'s Saltline rebrand landed back in sprint 27; `apps/api`'s
OpenAPI `info.title` (visible at `/docs`, `/openapi.json`, and pinned
in `tests/openapi_snapshot.json`) was the one place in this service
still carrying the old name. Regenerated the OpenAPI snapshot
(`python -m scripts.generate_openapi_snapshot`) and reviewed the diff —
one line, `info.title` only, nothing else changed. `ruff`/`ruff
format`/`mypy`/`pytest` (348 passed) all clean; confirmed live against
a real running `uvicorn` server (`GET /openapi.json` → `Saltline API`).
Also caught two more instances of the old name that reach real
external services on every live request, not just docs/tests: the
shared `BoundedHTTPClient`'s default `USER_AGENT`
(`app/infra/http_client.py`, used by NDBC and the station catalogs)
and NWS's/CO-OPS's own override headers
(`app/providers/nws.py`/`noaa_coops.py`) all sent
`(SurfPierForecast, github.com/...)` or `surf-pier-forecast-api/0.1` —
now `Saltline`/`saltline-api`, keeping the same repo URL as the
contact reference NWS's API usage policy asks for (the GitHub repo
itself is still literally named `surf-pier-forecast`, unrelated to the
product's own display name). Updated `tests/test_http_client.py`'s
matching assertion; full check suite re-run clean after this change
too.

This service's first real Postgres connection: **sprint 36
("Preferences")**, `GET`/`PATCH /v1/me/preferences` — the last of the
canonical roadmap's six required `/v1` endpoints, deferred since sprint
25 for needing Better Auth (sprint 28, now shipped in `apps/web`) and a
Postgres-backed store (neither existed then). `app/infra/database.py`
sets up an async SQLAlchemy engine scoped entirely to the `forecast`
schema (`docs/architecture.md`'s ADR-006: separate `auth`/`forecast`
schemas, separate least-privilege roles) via `search_path`, not a
`schema=` argument repeated on every model — a `saltline_api` Postgres
role owns that schema alone, with no grant on `public` or `apps/web`'s
own `auth` schema. `app/domain/preferences.py` is the one model
(`UserPreferences`, keyed by Better Auth's opaque user id — this table
never stores an email, password, or session token, matching ADR-006's
data-ownership split) plus its Pydantic request/response schemas, field
set deliberately narrower than `v2/backend/app/models/profile.py`'s
(gear limitations, accessibility needs, target species, experience
level, theme): `docs/product-definition.md`'s "V1 capabilities" names
exactly "units, fishing style, wind threshold, surf threshold, default
location" — broader personalization would be adding v1 scope indirectly
inside an implementation sprint, which that document's own "Explicit
non-goals" section reserves for a real product decision. Migrations via
Alembic (`migrations/`), the version table itself living in `forecast`
too. `app/api/v1/preferences.py` is the one router that actually
requires a real signed-in user — every other route's
`require_internal_signature` dependency just proves the caller is
`apps/web`'s BFF; this one additionally 401s on an empty `user_id`, the
field ADR-004 always signed but no route ever needed until now.
`PATCH`'s `default_location_id` is validated through the same
`resolve_location_id` every forecast lookup uses, so an unresolvable id
is a real 422, never stored as a working default that later 404s on
every load. 11 new tests (`tests/test_preferences_router.py`) run
against an ephemeral SQLite in-memory database rather than a live
Postgres dependency in CI (`app.infra.database.Base`'s models declare no
`schema=`, so the same ORM code runs against either dialect) — covering
defaults-with-no-row, create-via-PATCH, true partial updates (an
omitted field stays as a prior PATCH left it, an explicit `null` clears
it), per-user isolation, the location-validation 422, and both the 401
and 500 (database not configured) failure paths. Verified against a
real local Postgres too, not just SQLite: a real signed `PATCH` request
against a real running `uvicorn` server, confirmed the row actually
landed in `forecast.user_preferences`. `ruff`/`ruff format`/`mypy`/
`pytest` (359 passed) all clean; OpenAPI snapshot regenerated and
reviewed (new schemas/paths only).

**Sprint 37 ("Saved locations")**: `GET`/`POST /v1/me/locations` and
`DELETE /v1/me/locations/{id}`, the ownership half of the roadmap's
"users can save locations (free tier: 1)" row — the free-tier cap
(`MAX_FREE_TIER_LOCATIONS = 1` in `app/domain/saved_locations.py`) is
recorded as a named constant per the round-2 product decision but not
enforced by any route yet, a follow-up rather than this sprint's job.
Second table in the `forecast` schema, alongside `user_preferences` —
`SavedLocation` deliberately carries no `ForeignKey` to
`user_preferences.user_id`: a preferences row isn't guaranteed to exist
before a user saves a spot, so requiring one first would be an
accidental ordering dependency between two otherwise-independent
features. `POST` validates the `location_id` through the same
`resolve_location_id` preferences' `PATCH` uses (422 on an unresolvable
id) and returns 409 on a duplicate `(user_id, location_id)` save via a
Postgres `UniqueConstraint`; `DELETE` 404s both for a missing row and
one owned by another user, so a request can't distinguish "doesn't
exist" from "exists but isn't yours" and fingerprint another user's
saved-location ids. `require_authenticated_user_id` — the same 401-on-
no-session check preferences' route always did inline — moved to
`app/api/deps.py` so both routers share it rather than each defining
their own. 12 new tests (`tests/test_saved_locations_router.py`): empty
list, save, list-shows-saved, ordering by save time, duplicate 409,
unknown-location 404, delete, delete-unknown-404, cross-user isolation
(404 + no leak of another user's row), and 401 for all three methods
with no session. Verified against a real local Postgres too: real
signed requests against a real running `uvicorn` server, confirmed rows
landing in and clearing from `forecast.saved_location`.
`ruff`/`ruff format`/`mypy`/`pytest` (371 passed) all clean; OpenAPI
snapshot regenerated and reviewed (new schemas/paths only).

**Sprint 49, closing out ("SEO and sharing")**: `GET /v1/locations` — the
one piece that row's own last-open note named, an unfiltered
enumeration of every curated location that `/v1/locations/search`'s
query-based shape can't give a caller building a real sitemap.
`app/api/v1/locations.py` gains one thin route
(`list(load_curated_locations())`, the exact same cached loader
`search` already calls, just without its query filter) — no new
provider, no new domain model. `apps/web/app/sitemap.ts` is the actual
consumer: see that repo's README for the full account of what it builds
from this. 2 new tests (`tests/test_locations_router.py`): returns every
curated location, and is unfiltered with no `q` param at all (unlike
`/search`, which 422s without one). `ruff`/`ruff format`/`mypy`/`pytest`
(373 passed) all clean; OpenAPI snapshot regenerated and reviewed (one
new path only).

**Sprint 45 ("Privacy and deletion")**: `GET /v1/me/export` and
`DELETE /v1/me` — the one piece of that row's acceptance bar buildable
without a real product/legal decision (actual "legal pages" copy needs
real legal review this session can't supply, flagged the same way
sprint 28's CAPTCHA credentials gap is flagged). `app/api/v1/account.py`
is a new router: export returns the literal stored rows for the caller
(preferences fields, saved locations' `location_id`/`saved_at`), not
re-derived data — a saved location's name/state is public curated data
this service could tell anyone, not personal data this account holds,
so it stays out of the export. Delete removes every row this service
holds for the user across both tables it owns
(`user_preferences`, `saved_location`); `apps/web`'s Better Auth
`deleteUser` hook calls this before removing the `auth`-schema account
row itself, so no `forecast`-schema data outlives a deleted account —
verified live, not just wired: a real end-to-end registration → set
preferences → save a location → delete-account flow, confirmed via
direct SQL against both schemas that every row was actually gone
afterward, not just that the login subsequently failed. 7 new tests
(`tests/test_account_router.py`): empty export, export with real data,
delete clears both tables (and preferences' own GET creates a fresh
default row afterward, proving the old row was really gone rather than
just appearing empty from a stale read), delete with nothing stored
still succeeds, per-user isolation, and 401 on both routes with no
session. `ruff`/`ruff format`/`mypy`/`pytest` (380 passed) all clean;
OpenAPI snapshot regenerated and reviewed (new schemas/paths only).

Database resilience (sprint 46) — see
[`docs/DB_RESILIENCE.md`](../../docs/DB_RESILIENCE.md) for the full
account, evidence, and what's still blocked: a real migration bug
(`migrations/env.py` was missing the `search_path=forecast` connect arg
`app.infra.database.create_engine` already sets, so `alembic upgrade
head` 500'd with `permission denied for schema public` against exactly
the least-privilege role this README's own setup commands create) found
and fixed by running the migrations from a genuinely blank database
instead of an already-migrated one; a `CHECK` constraint on
`user_preferences.units` as DB-layer defense-in-depth alongside the
existing Pydantic enum validation (migration `600375436618`, hand-
written since Alembic's autogenerate doesn't detect Postgres `CHECK`
constraint additions); `app.infra.database.create_engine` gained
`pool_pre_ping`/`pool_recycle`/`pool_size`/`max_overflow` (previously
unconfigured, i.e. whatever SQLAlchemy's bare defaults happened to be)
so a dropped idle connection to a pooled Neon endpoint reconnects
transparently instead of surfacing as a random request failure; and a
real backup/restore drill (below) — an actual `pg_dump` of real data
restored into a separate freshly created blank database, not just a
documented procedure, confirming the restored data, indexes,
constraints, and Alembic migration state all match.

Degraded-mode UX (sprint 47) — this service's half of "database/API/
upstream chaos yields actionable UI": found and fixed two real gaps by
deliberately breaking things this session already had the means to
break for real, not by inspection alone. (1) An unhandled exception (a
genuine Postgres outage is the concrete case exercised, not the only
one a real bug could hit) used to fall through to Starlette's bare
`text/plain "Internal Server Error"` — no structure, and (checked
against the actually-installed Starlette version, not assumed)
`app.exception_handler(Exception)` installs as `ServerErrorMiddleware`'s
own handler, which wraps every other middleware — including
`log_requests` — from the *outside*, so that request also got no
structured trace line at all. `app/main.py`'s new
`handle_unexpected_error` returns a small, never-leaky `{"detail":
"internal server error"}` JSON body instead (the real traceback still
goes to `apps/api`'s own logs, never the client) and
`app.infra.request_logging.log_requests` gained its own `try`/`except`
around `call_next` so that request gets a real trace line too
(`status_code: 500`) — both verified live against a real stopped local
Postgres, not just the two new tests (`tests/test_error_handling.py`,
one added case in `tests/test_request_logging.py`) that cover the same
behavior deterministically. Upstream (NWS/NOAA/CO-OPS/NDBC) chaos was
checked too and found already solid — this sandbox's own blocked
network to real upstream domains is free, always-on evidence for that
path, and the existing `SourceStatus`/confidence machinery (sprints
21-26) already renders it as honest per-source `unavailable` labels,
not a crash or invented data; nothing needed fixing there. `apps/web`'s
half of this sprint (the BFF-layer error surfaces this service's new
clean JSON body actually reaches) is in that app's own README.

Privacy-safe analytics (sprint 43) — `docs/CANONICAL_ROADMAP.md`'s own
guidance for this row: "no named vendor preference -- choose pragmatic,
free-tier-friendly tools rather than spending a sprint deciding between
options." Pragmatic here means no third-party service at all: a new
`app/domain/analytics.py` (`AnalyticsEvent`, one small table in the
same `forecast`-schema Postgres this service already owns) and
`POST /v1/analytics/events` (`app/api/v1/analytics.py`). This sprint
only builds the capture path -- actually *reporting* a signup-funnel or
return-usage rate needs real production traffic to be meaningful
(sprints 58/59, both still "Not accepted," both directional 6-12-
month-post-launch goals); what's captured here is what those later
sprints will query. Three event types, wired at exactly the places
named in this row's acceptance bar: `registration` (via the new
`POST /v1/analytics/events`, called from `apps/web`'s own Better Auth
`user.create.after` hook -- account creation happens in that app's
`auth`-schema database, which this service has no access to per
ADR-006), `location_resolved` (`POST /v1/locations/resolve`, after a
successful resolution only -- a 404/422 records nothing), and
`forecast_generated` (`GET /v1/forecasts/{location_id}`, carrying the
envelope's own `state` and this handler's own wall-clock latency, not
the explicit `.../refresh` path, to keep the signal to the common read
case). Privacy: `user_id` is Better Auth's opaque id (the same posture
`UserPreferences`/`SavedLocation` already hold) and is only ever set on
a `registration` event -- the other two carry no caller identity at
all, since neither existing endpoint threads one through today. No
email, name, IP address, or user agent, ever. Recording is deliberately
best-effort (`try_record_event` never raises, and no-ops with no
database configured at all) -- directly the lesson sprint 47 drew from
testing this exact class of dependency failure live, applied here from
the start rather than found as a bug afterward. Verified against real
running `next start`/`uvicorn`/local-Postgres servers, not just unit
tests: registered a real account and browsed real forecast/share pages,
then read the real rows back out of Postgres (`registration` with a
real Better Auth user id; `forecast_generated` with a real `partial`
state and real ~6.7s latency, this sandbox's own honest blocked-
upstream number, not a fabricated one; `location_resolved` from a
direct signed `POST /v1/locations/resolve` call) -- then killed
`apps/api` entirely and confirmed a fresh registration still succeeds
end-to-end, proving best-effort recording actually holds under real
failure, not just in a test double. 7 new tests
(`tests/test_analytics.py`); full suite 393 passed (was 386). OpenAPI
snapshot regenerated (new schemas/path only).

If you change a model in `app/domain/models.py`, its schema snapshot test
will fail — regenerate deliberately and review the diff:

```bash
python -m scripts.generate_schema_snapshots
```

Likewise, if you change a `/v1` route or a model it returns, the OpenAPI
snapshot test will fail — regenerate deliberately and review the diff:

```bash
python -m scripts.generate_openapi_snapshot
```

## Local dev

Every `/v1` route now requires ADR-004's internal request signature (see
"Status" above) and fails closed with a 500 if no signing key is
configured. Set matching values on both `apps/api` and `apps/web` for
local dev — anything works as long as both sides agree:

```bash
cd apps/api
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt   # includes runtime deps + ruff/mypy/pytest/httpx
INTERNAL_SIGNING_KEY_ID=dev-key INTERNAL_SIGNING_KEY_SECRET=dev-secret-please-change \
  uvicorn app.main:app --reload --port 8000
```

Health checks don't require a signature:

```bash
curl http://localhost:8000/health/live
curl http://localhost:8000/health/ready
# both return {"status": "ok"}
```

`/v1` routes do — an unsigned request correctly gets a 401:

```bash
curl -i http://localhost:8000/v1/locations/search?q=wrightsville
```

See `apps/web/README.md` for the matching `apps/web` env vars and the
`/forecast/demo` page that exercises this end-to-end.

Interactive docs: http://localhost:8000/docs (start the API with
`API_DOCS=1`; they're off by default so a public deploy doesn't publish
its route map)

### `/v1/me/preferences` locally

Needs a real local PostgreSQL database (see `apps/web/README.md`'s
"Authentication locally" for the matching `saltline` database/`auth`
schema setup — this is that same database, a separate schema and role):

```bash
# create a least-privilege role and its own schema, same database as
# apps/web's Better Auth setup
sudo -u postgres psql <<'EOF'
CREATE ROLE saltline_api WITH LOGIN PASSWORD 'dev-password-please-change';
GRANT CONNECT ON DATABASE saltline TO saltline_api;
GRANT CREATE ON DATABASE saltline TO saltline_api;
\c saltline
CREATE SCHEMA forecast AUTHORIZATION saltline_api;
REVOKE ALL ON SCHEMA public FROM saltline_api;
EOF

# apply the migration
DATABASE_URL="postgresql+asyncpg://saltline_api:dev-password-please-change@localhost:5432/saltline" \
  alembic upgrade head
```

Then run `uvicorn` with `DATABASE_URL` also set (alongside the signing
keys above). Without it, every route except `/v1/me/preferences` still
works fine — that route alone 500s with "database is not configured"
(`app.api.deps.get_db_session`'s fail-closed check) rather than
crashing the whole app at startup.

If you change `app/domain/preferences.py`'s model, generate a new
migration and review it before committing (Alembic's autogenerate
mis-diffs the schema-scoped `alembic_version` table as a spurious
drop/recreate when `version_table_schema` is set — strip those two
blocks out of the generated file, `migrations/versions/
28efa8760686_create_user_preferences_table.py`'s own history is the
worked example):

```bash
DATABASE_URL="postgresql+asyncpg://saltline_api:dev-password-please-change@localhost:5432/saltline" \
  alembic revision --autogenerate -m "describe the change"
```

Autogenerate doesn't reliably detect every kind of schema change —
`CHECK` constraint additions in particular produce no diff at all
against Postgres (`migrations/versions/
600375436618_add_units_check_constraint.py` is hand-written for exactly
this reason). Always review the generated (or written) migration before
committing, not just run it once successfully.

### Personal fields are encrypted at rest

Some fields identify a person or give away where they fish, so the API
never stores them in plain text:

- permit, tag and license numbers (`user_permit.number_sealed`);
- where each catch was made (`catch_entry.location_sealed`; a dropped pin
  is an exact position) and the angler's notes (`catch_entry.notes_sealed`);
- saved spots, alert spots and the home spot (`saved_location` /
  `alert_rule.location_sealed`, `user_preferences.default_location_sealed`;
  `app/domain/location_refs.py`). "One per spot" still holds: the unique
  constraint is on `location_index`, a keyed per-user fingerprint (HMAC
  under a subkey of the same key), so the database enforces it without
  reading the spot. The fingerprint differs per user, so a dump doesn't
  even show that two people saved the same spot.

`app/infra/field_crypto.py` seals each with AES-256-GCM before it's
written. The key lives only in the API's environment, so a database dump
or backup on its own reveals none of them. Each sealed value is bound to
its owner (and permit or field), so copying it onto another account's row
fails to decrypt.

| Variable | Notes |
|---|---|
| `FIELD_ENCRYPTION_KEY_ID` | Short label for the key, e.g. `2026-12` (no `:`) |
| `FIELD_ENCRYPTION_KEY` | 32 random bytes, base64: `python -c "import base64,os; print(base64.b64encode(os.urandom(32)).decode())"` |
| `FIELD_ENCRYPTION_KEY_ID_PREVIOUS` / `FIELD_ENCRYPTION_KEY_PREVIOUS` | Optional: the old key while rotating, so existing numbers still open |

Set it in production as a secret (Render's dashboard, never in the repo)
and keep a copy somewhere safe: **losing the key makes those fields
unreadable** (permits and catches themselves remain; their numbers, spots
and notes don't). Without a key the API refuses to save permits (503) rather than
store a number in plain text, and shows existing numbers as unavailable.
The `c3f7a1e9b852` (permits), `e8a4c1f6b375` (catches) and `f1b7d3e9a246`
(saved, alert and home spots) migrations seal
anything stored before them and need the key set when they run if there
are rows to seal. Without a key the API also refuses to log catches, save
spots, set alerts or a home spot (503), and leaves out what it can't open.
`install.sh` and `scripts/run-saltline.sh` generate a key once into the
settings file; back that file up.

To rotate: move the current pair to the `*_PREVIOUS` variables, set a new
active pair and redeploy. New and re-added numbers use the new key; old
ones keep opening with the previous key.

### Backup and restore

```bash
# backup: a plain-SQL dump of the forecast schema only
PGPASSWORD=dev-password-please-change pg_dump -h localhost -U saltline_api \
  -d saltline -n forecast --no-owner --no-privileges -f forecast_backup.sql

# restore: into a blank database that already has the same role/schema
# setup the "Local dev" commands above create (a fresh Neon branch or
# database in production, once sprints 9/10 provision one)
PGPASSWORD=dev-password-please-change psql -h localhost -U saltline_api \
  -d <target-db> -f forecast_backup.sql
```

See [`docs/DB_RESILIENCE.md`](../../docs/DB_RESILIENCE.md) for a real
worked drill of this procedure (real data in, dump, restore into a
separate blank database, verify data/constraints/`alembic_version` all
came back correctly) rather than just the commands above.

## Checks

Run these from `apps/api` with the dev venv active — they mirror
`.github/workflows/apps-ci.yml`:

```bash
ruff check .
ruff format --check .
mypy .
pytest -q
```
