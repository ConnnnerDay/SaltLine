"""Forecast assembly (sprint 21; scoring and confidence wiring added
post-sprint-25).

Concurrently fans out to the three independent, fallible live sources
(NWS marine-zone conditions, NOAA CO-OPS water temperature, NDBC buoy
readings) plus astronomy (pure computation, no failure mode given a
resolved location), and assembles the result into a typed
`ForecastEnvelope` (sprint 11's ADR-003 model) — the actual "one source
failing doesn't blank the forecast" mechanism named in
docs/CANONICAL_ROADMAP.md's product contract's Reliability bullet.

**This sprint designs `ForecastEnvelope.conditions`**, per sprint 11's
domain-models docstring, which named sprints 21/22/34/35 as the owners
of `conditions`/`tides`/`hourly_outlook`/`recommendations`.
`recommendations` is sprint 35's `app.domain.guidance.FishingGuidance`,
built from the same water temperature/wave range as the score. `tides` was
originally deferred here too -- the legacy
architecture and the roadmap's sprint 34 ("Tides and timing") both
treat tide predictions as a distinct time-series/schedule concern from
"current conditions" -- but sprint 34's backend half (fetch + shape,
not the accessible-chart/text-alternative rendering, which is
`apps/web`'s job) landed once search/forecast wiring made a real
per-location lookup worth enriching. `ForecastTides` (this module) is
that shape: the location's tide station id plus upcoming high/low
predictions from `app.providers.noaa_coops.fetch_tide_predictions`,
timezone/DST-safe via that function's own `zoneinfo` handling. Fetched
in the same `asyncio.gather` as the other independent sources (not
sequentially), degrading to `tides=None` plus an advisory `Warning` on
failure -- there's no fallback substitute for tide predictions the way
water temperature has a monthly average, so "unavailable" is the
honest answer, never invented.

**`hourly_outlook` (sprint 34's remaining "timing" scope) lands in the
same PR as the rest of this docstring update.** `app.domain.timing.
build_hourly_outlook` turns the sun/solunar/tide/wind data this
function already has into a 24-hour fish-activity estimate — see that
module's own docstring for the full port-vs-legacy accounting. Unlike
`tides`, it never degrades to `None`: astronomy is pure computation
(always resolves) and both tide predictions and wind range are already
optional inputs the function itself tolerates being `None` for, so
there's no new failure mode to represent.

**Every present/absent matrix.** The three fallible sources give
2**3 = 8 combinations, each exercised in `tests/test_assembly.py`.
Wind/wave data is redundant across NWS (marine-zone forecast range) and
NDBC (buoy reading) — either alone is enough, matching the Reliability
bullet. Water temperature has no redundant live source, so it falls
back to the monthly climatological average for the location's
`temp_region` (sprint 19) when the live CO-OPS fetch fails — the
fallback-substitution policy repeatedly deferred to "forecast
assembly" since sprint 14 finally lands here. The substitution is
never presented as a live reading: `Observation.is_fallback=True` and
`fallback_reason` are set, per the product contract's Integrity bullet
("missing observations are never turned into invented measurements") —
a labeled fallback is not an invented measurement.

`ForecastState` here is intentionally simple:

- `ForecastState.FRESH` if wind/wave data is available from either
  source (live or fallback water temp doesn't affect this); `PARTIAL`
  if neither NWS nor NDBC succeeded (temperature-only); `UNAVAILABLE`
  is defined but not reachable through this matrix in practice, since
  the water-temperature fallback and astronomy always resolve — it
  exists for type completeness (e.g. a future scenario where even
  climatology data is missing), not because this sprint's inputs
  produce it.
- `ForecastState.STALE` is not produced here at all: staleness is a
  caching-layer concept (serving a previous fetch past its freshness
  window) and there is no cache yet — that's sprint 24's job.

`Confidence` (originally a basic liveness-only stub here) now comes
from sprint 23's `assess_confidence`, see the confidence-wiring section
below.

**Scoring wiring (added after sprint 25, still not a numbered sprint).**
`ForecastConditions.score` is sprint 22's `ForecastScore`, computed here
from a source-reconciliation policy this module owns: when both NWS's
marine-zone range and the NDBC buoy report wind/wave, the marine-zone
range is used — it already expresses genuine forecast uncertainty as a
low/high spread, where the buoy gives one live point-in-time reading
turned into a degenerate zero-width range (`(v, v)`) only when NWS
didn't report. Wind direction prefers NWS's parsed direction, falling
back to the buoy's. `score_conditions`'s `coast` parameter comes from
`app.domain.scoring.wind_orientation_for(location)` (the beach's own facing, else its region).
`score` is `None` (via `score_conditions`'s own contract) only when
neither source reported wind/wave at all — the same condition that
already produces `ForecastState.PARTIAL` above.

`ForecastConditions.wind_range_kt`/`wave_range_ft`/`wind_direction`
(added post-sprint-32) are the same reconciled `wind_range`/
`wave_range`/`wind_direction` values `score_conditions` was called
with, including any last-resort wind-fallback-chain result below —
exposed as their own fields so a caller can show "the wind is X" once,
reconciled the same way the score was, rather than re-deriving this
policy from the raw per-source fields a second time.

**Confidence wiring (added after the scoring-wiring PR, still not a
numbered sprint).** `ForecastEnvelope.confidence` is now sprint 23's
`assess_confidence`, given: `sources` (per-source liveness, unchanged
from sprint 21); one `AgedObservation` for `water_temperature` (its age
and `is_fallback` flag — the only `Observation` this module produces
outside `ForecastConditions`'s per-source fields, and the only one
worth a confidence penalty on its own, since wind/wave data isn't
represented as a single `Observation` at all here); and, when
`location.anchor_miles` is set (dynamic points only —
`resolve_dynamic_location`'s nearest-anchor distance, now embedded on
`ResolvedLocation` itself rather than dropped), one `StationDistance`
labeled `"location:anchor"`. This is a deliberate simplification, not a
full per-source distance breakdown: `resolve_dynamic_location` only
returns the *single nearest* anchor's distance (whichever of the
curated neighbor, CO-OPS station, or NDBC buoy is closest), not a
distance per individual source. A curated location's `anchor_miles` is
always `None` — it *is* the named station, so no distance factor
applies. Sprint 24's `SnapshotCache` is now wired *around* this
function (not inside it) by `app.domain.forecast_cache`, keyed by
location id — this module stays a pure "assemble one envelope right
now" function, with caching, freshness, and the resulting
`ForecastState.STALE` labeling entirely that module's concern. See its
docstring for the fresh/stale/miss/expiry/fallback policy and why
`STALE` is a documented-but-dormant path given this function's own
never-raises design.

**Last-resort wind fallback chain (picked up from sprints 13/14's own
deferred scope once Phase 2 closed out).** When neither the marine-zone
forecast nor the NDBC buoy provide a wind reading (`_reconcile_range`
for wind returns `None`), this function tries two more *sequential*
sources (not part of the initial `asyncio.gather`), in the exact
priority order the legacy `domain/forecast.py:get_marine_conditions`
used: `app.providers.noaa_coops.fetch_coops_wind` (the same CO-OPS
station already used for water temperature) first, then
`app.providers.nws.fetch_gridpoint_wind` (the nearest land grid
point's standard forecast) only if CO-OPS wind also came up empty.
Deliberately not fetched on every request: each is a network call this
module didn't need before, and per sprint 26's "bounded parallel
calls, no duplicates" performance-budget discipline, paying for them
only in the already-degraded case (both primary wind sources down) —
and stopping as soon as one succeeds — is the right trade; the typical
case's latency and upstream-call count are unaffected. A successful
fetch from either adds a `SourceStatus` (`noaa_coops:wind` or
`nws:gridpoint_wind`) and a matching `fallback:*` warning, feeds its
range/direction into `score_conditions` (only if `wind_direction`
isn't already set by an earlier-tried source), and counts toward
`wind_wave_available`/`ForecastState.FRESH`. A *failed* attempt at
either also adds its own `SourceStatus` (state `UNAVAILABLE`) so the
confidence model sees exactly which fallbacks were tried, even though
both fetch functions degrade to `None` rather than raising
(non-critical enrichment, not decision-relevant sources — see their
own docstrings). Neither has wave data (CO-OPS wind is a point
reading, the gridpoint forecast is land-based) — this fallback chain
can rescue `ForecastState` (FRESH instead of PARTIAL) and per-source
confidence, but *not* `score`: `score_conditions` needs both wind and
wave to produce a number (sprint 22's contract, unchanged here), so
`score` stays `None`/`UNKNOWN` whenever wave is unavailable from every
source, the fallback chain included.
"""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any, Generic, TypeVar

from pydantic import BaseModel

from app.domain.confidence import AgedObservation, StationDistance, assess_confidence
from app.domain.guidance import (
    GOOD_SCORE,
    FishingGuidance,
    build_fishing_guidance,
    local_month,
    rate_picks_for_day,
)
from app.domain.local_notices import holiday_alert, river_alert
from app.domain.models import (
    ForecastEnvelope,
    ForecastState,
    Location,
    Observation,
    SourceState,
    SourceStatus,
    Warning,
    WarningSeverity,
)
from app.domain.normalize import NormalizedBuoyReadings as NormalizedBuoy
from app.domain.normalize import (
    ObservationRange,
    normalize_buoy_readings,
    normalize_marine_zone_wave_range,
    normalize_marine_zone_wind_range,
    normalize_water_temperature,
)
from app.domain.outlook import (
    THUNDER_PCT,
    DayOutlook,
    DayScore,
    WaveStory,
    build_day_outlook,
    near_shore_range,
    near_shore_story,
)
from app.domain.regional import (
    RiverMouth,
    count_site_for,
    river_mouth_for,
    wants_mpas,
    wants_red_tide,
)
from app.domain.regulation_areas import regulation_areas
from app.domain.scoring import (
    SHORE_STYLES,
    STYLE_PROFILES,
    ForecastScore,
    score_conditions,
    storm_level,
    wind_orientation_for,
)
from app.domain.seen_nearby import seen_counts
from app.domain.timing import (
    HourlyOutlook,
    build_hourly_outlook,
    hourly_percent_for_day,
    hourly_visibility_for_day,
    hourly_wind_for_day,
)
from app.domain.wind import WindEffect, wind_effect_for
from app.infra.http_client import BoundedHTTPClient, ProviderError
from app.infra.timezones import safe_zone
from app.providers.astronomy import LunarDetails, SolunarTimes, SunTimes, TwilightTimes
from app.providers.astronomy import compute_lunar_details as _compute_lunar_details
from app.providers.astronomy import compute_solunar_times as _compute_solunar_times
from app.providers.astronomy import compute_sun_times as _compute_sun_times
from app.providers.astronomy import compute_twilight_times as _compute_twilight_times
from app.providers.cdfw_mpa import MarineProtectedArea, fetch_mpas_near, mpa_alert
from app.providers.currents import TidalCurrents, fetch_tidal_currents
from app.providers.dart import FishCountReport, fetch_fish_counts
from app.providers.federal_register import (
    FisheryNotice,
    closure_alert,
    fetch_fishery_notices,
    notices_for,
)
from app.providers.habsos import RedTideReport, fetch_red_tide, red_tide_alert
from app.providers.inaturalist import SEEN_DAYS, fetch_seen_counts
from app.providers.locations import ResolvedLocation, monthly_water_temps_for_region
from app.providers.ndbc import (
    BuoyObservation,
    BuoyWaterTemperature,
    fetch_buoy_observation,
    fetch_buoy_water_temperature,
)
from app.providers.nhc import (
    TropicalSystem,
    fetch_tropical_systems,
    tropical_alerts,
)
from app.providers.noaa_coops import (
    CoopsWindReading,
    NoaaDataUnavailableError,
    TidePrediction,
    WaterTemperatureReading,
    fetch_coops_wind,
    fetch_tide_predictions,
    fetch_tide_strength,
    fetch_water_temperature,
    fetch_water_temperature_change,
)
from app.providers.nws import (
    GridpointWindForecast,
    MarinePeriod,
    MarineZoneConditions,
    PointWeather,
    StationTemp,
    SwellComponent,
    WeatherAlert,
    fetch_gridpoint_wind,
    fetch_marine_zone_conditions,
    fetch_point_alerts,
    fetch_point_weather,
)
from app.providers.stations import (
    NdbcLatestObservation,
    ndbc_latest,
    nearest_live_water_temp,
    nearest_shore_air_temp,
)
from app.providers.usgs import RiverFlow, fetch_river_flow

_logger = logging.getLogger(__name__)

_MAX_BUOYS_TRIED = 3

_SOURCE_NWS_MARINE_ZONE = "nws:marine_zone"
_SOURCE_NOAA_COOPS_WATER_TEMP = "noaa_coops:water_temperature"
_SOURCE_NDBC_BUOY = "ndbc:buoy"
_SOURCE_NWS_GRIDPOINT_WIND = "nws:gridpoint_wind"
_SOURCE_NOAA_COOPS_WIND = "noaa_coops:wind"
_SOURCE_NOAA_COOPS_TIDES = "noaa_coops:tides"
_SOURCE_HABSOS_RED_TIDE = "noaa_habsos:red_tide"
_SOURCE_DART_COUNTS = "dart:fish_counts"
_SOURCE_CDFW_MPAS = "cdfw:mpas"
_SOURCE_NHC_TROPICAL = "nhc:tropical"
_SOURCE_USGS_RIVER = "usgs:river_flow"
_SOURCE_FEDERAL_NOTICES = "federal_register:fishery_notices"
# Extras around the forecast: when one is down the wind, waves and water
# temperature are just as sure, so they never count against confidence.
_EXTRA_SOURCES = frozenset(
    {
        _SOURCE_HABSOS_RED_TIDE,
        _SOURCE_DART_COUNTS,
        _SOURCE_CDFW_MPAS,
        _SOURCE_NHC_TROPICAL,
        _SOURCE_USGS_RIVER,
        _SOURCE_FEDERAL_NOTICES,
    }
)

# Today and the next four days: the Week tab's "Next few days" draws a
# tide curve on each of its five day cards.
_TIDE_WINDOW_DAYS = 4

T = TypeVar("T")


@dataclass
class _FetchResult(Generic[T]):
    """The outcome of one fallible source fetch: exactly one of `value`
    (success) or `error` (a human-readable reason, from either a
    `ProviderError` or "this location has no station assigned for this
    source") is set.
    """

    value: T | None
    error: str | None


class ForecastConditions(BaseModel):
    """The sprint-21-designed shape of `ForecastEnvelope.conditions`.

    Each provider's raw normalized output is kept as its own field
    rather than merged into one reconciled "the wind is X" value —
    callers that want per-source detail still have it. `score`,
    `wind_range_kt`/`wave_range_ft`/`wind_direction` are the reconciled
    exceptions: `_reconcile_range` (this module) picks one wind/wave
    range per the policy in the module docstring's scoring-wiring
    section, sprint 22's `score_conditions` turns that into the go/no-go
    index, and both the range and the index are exposed here — added
    post-sprint-32 so a frontend "conditions" summary panel can show the
    exact number the score was computed from, instead of re-deriving
    this module's own NWS-marine-zone-over-NDBC-buoy source-preference
    policy a second time and risking drift from it.
    """

    water_temperature: Observation
    marine_zone_wind: ObservationRange | None
    marine_zone_wave: ObservationRange | None
    buoy: NormalizedBuoy | None
    coops_wind: CoopsWindReading | None
    gridpoint_wind: GridpointWindForecast | None
    alerts: list[WeatherAlert]
    sun_times: SunTimes
    twilight: TwilightTimes
    lunar: LunarDetails
    solunar: SolunarTimes
    score: ForecastScore
    # The day scored for each way of fishing (surf, pier, kayak...); `score`
    # is the surf one.
    score_by_style: dict[str, ForecastScore] = {}
    # Slack, max flood and max ebb at the nearest current station within a
    # few miles (bridges, inlets, jetties), or None.
    currents: TidalCurrents | None = None
    wind_range_kt: tuple[float, float] | None
    wave_range_ft: tuple[float, float] | None
    # The rest of today of near-shore waves (`near_shore_range`), when the
    # NWS grid forecasts them: what shore styles are scored on.
    shore_wave_range_ft: tuple[float, float] | None = None
    # The marine forecast's first periods as they read ("Tonight: seas 3 to
    # 5 ft, building to 5 to 7"), for display instead of one 24-hour range.
    marine_periods: list[MarinePeriod] = []
    # Near-shore waves now and at their peak in the next 24 hours.
    shore_waves: WaveStory | None = None
    wind_direction: str | None
    # The multi-day outlook (app.domain.outlook); empty when the marine
    # zone forecast is unavailable.
    days: list[DayOutlook] = []
    # NWS land forecast (air temperature, sky, rain); None if unavailable.
    weather: PointWeather | None = None
    # Wave trains from the marine text's "Wave Detail", largest first.
    swell: list[SwellComponent] = []
    # How today's wind meets this coast (`wind_effect_for`).
    wind_effect: WindEffect | None = None
    # Last week's salmon and steelhead over the nearest counting dam, for
    # spots near the river's mouth (app.domain.regional.COUNT_SITES).
    fish_counts: FishCountReport | None = None
    # NOAA Fisheries' recent rules for this region's federal waters
    # (closures, seasons, limits), newest first.
    fishery_notices: list[FisheryNotice] = []
    # This spot's monthly average water temperatures, January first (the
    # same regional profile the monthly-average fallback uses).
    water_temp_normals_f: list[float] = []


class ForecastTides(BaseModel):
    """The sprint-34-designed shape of `ForecastEnvelope.tides` -- a
    distinct time-series/schedule concern from `conditions`, per this
    module's docstring. Just the upcoming high/low predictions for the
    location's tide station; accessible-chart rendering and text
    alternatives are `apps/web`'s job, not this backend shape's.
    """

    station_id: str
    predictions: list[TidePrediction]


def _to_domain_location(location: ResolvedLocation) -> Location:
    station_ids = [
        s
        for s in (
            location.coops_station,
            location.water_temp_station,
            *location.ndbc_stations,
        )
        if s
    ]
    return Location(
        id=location.id,
        label=location.name,
        lat=location.lat,
        lng=location.lng,
        timezone=location.timezone,
        marine_zone=location.nws_zone or None,
        station_ids=list(dict.fromkeys(station_ids)),
    )


def _marine_places(location: ResolvedLocation) -> tuple[str, ...]:
    """The place names a marine forecast's named area is matched against: a
    curated spot's name, or a dropped pin's "Near <spot>" (within 5 miles).
    A pin named "12 mi NW of <spot>" isn't at that spot, so it matches no
    named area and reads the general wind."""
    if not location.is_dynamic:
        return (location.name,)
    if location.name.startswith("Near "):
        return (location.name.removeprefix("Near "),)
    return ()


async def _fetch_marine_zone(
    client: BoundedHTTPClient, zone: str, places: tuple[str, ...] = ()
) -> _FetchResult[MarineZoneConditions]:
    if not zone:
        return _FetchResult(
            value=None, error="no NWS marine zone assigned to this location"
        )
    try:
        value = await fetch_marine_zone_conditions(client, zone, places)
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception as exc:  # a parser bug must not 500 the whole forecast
        _logger.exception("unexpected provider failure")
        return _FetchResult(value=None, error=f"unexpected {type(exc).__name__}")
    return _FetchResult(value=value, error=None)


async def _ndbc_latest_or_empty(
    client: BoundedHTTPClient,
) -> list[NdbcLatestObservation]:
    try:
        return await ndbc_latest(client)
    except Exception:
        _logger.exception("NDBC latest observations failed")
        return []


# A tide station's water temperature is set aside when it reads this much
# warmer than the nearest other live sensor, and this much above the
# month's normal. Only warm: a bay legitimately runs far colder than an
# offshore buoy in winter (Cape Hatteras beside the Gulf Stream).
_WARM_OUTLIER_VS_NEIGHBOR_F = 8.0
_WARM_OUTLIER_VS_NORMAL_F = 10.0


async def _implausibly_warm(
    client: BoundedHTTPClient,
    location: ResolvedLocation,
    reading_f: float,
    profiles: Any,
    now: datetime,
) -> tuple[NdbcLatestObservation, float] | None:
    """The nearest other live water temperature, when the spot's own
    reading is a warm outlier against it and against the season."""
    normal = monthly_water_temps_for_region(
        location.temp_region, location.temp_offset, profiles
    ).get(local_month(now, location.timezone))
    if normal is None or reading_f - normal <= _WARM_OUTLIER_VS_NORMAL_F:
        return None
    live = nearest_live_water_temp(
        await _ndbc_latest_or_empty(client), location.lat, location.lng, now
    )
    if live is None:
        return None
    station, neighbor, _miles = live
    if reading_f - neighbor <= _WARM_OUTLIER_VS_NEIGHBOR_F:
        return None
    return station, neighbor


async def _bay_water_temp(
    client: BoundedHTTPClient, station_id: str, now: datetime
) -> BuoyWaterTemperature | None:
    """The closer NDBC station's water temperature; None on any failure
    (the CO-OPS station is the fallback)."""
    try:
        return await fetch_buoy_water_temperature(client, station_id, now=now)
    except ProviderError:
        return None
    except Exception:
        _logger.exception("bay water temperature lookup failed")
        return None


async def _fetch_water_temp(
    client: BoundedHTTPClient, station_id: str
) -> _FetchResult[WaterTemperatureReading]:
    if not station_id:
        return _FetchResult(
            value=None,
            error="no CO-OPS water-temperature station assigned to this location",
        )
    try:
        value = await fetch_water_temperature(client, station_id)
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception as exc:  # a parser bug must not 500 the whole forecast
        _logger.exception("unexpected provider failure")
        return _FetchResult(value=None, error=f"unexpected {type(exc).__name__}")
    return _FetchResult(value=value, error=None)


async def _fetch_buoy(
    client: BoundedHTTPClient, station_ids: list[str], now: datetime | None = None
) -> _FetchResult[BuoyObservation]:
    """Tries the location's buoys in order (up to _MAX_BUOYS_TRIED) and
    uses the first that reports: buoys go offline or get decommissioned
    often enough that relying on the first alone left 14 of 101 curated
    spots with no wave/wind readings in a live scan."""
    if not station_ids:
        return _FetchResult(value=None, error="no NDBC buoy assigned to this location")
    first_error: str | None = None
    for station_id in station_ids[:_MAX_BUOYS_TRIED]:
        try:
            value = await fetch_buoy_observation(client, station_id, now=now)
        except ProviderError as exc:
            first_error = first_error or str(exc)
            continue
        except Exception as exc:  # a parser bug must not 500 the whole forecast
            _logger.exception("unexpected provider failure")
            first_error = first_error or f"unexpected {type(exc).__name__}"
            continue
        return _FetchResult(
            value=value.model_copy(update={"station_id": station_id}), error=None
        )
    return _FetchResult(value=None, error=first_error)


async def _fetch_red_tide(
    client: BoundedHTTPClient, lat: float, lng: float, now: datetime
) -> _FetchResult[RedTideReport]:
    try:
        return _FetchResult(
            value=await fetch_red_tide(client, lat, lng, now), error=None
        )
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception:
        # A regional extra must never cost the forecast itself.
        _logger.exception("red tide lookup failed")
        return _FetchResult(value=None, error="red tide lookup failed")


async def _fetch_notices(
    client: BoundedHTTPClient, today: date
) -> _FetchResult[list[FisheryNotice]]:
    try:
        return _FetchResult(
            value=await fetch_fishery_notices(client, today), error=None
        )
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception:
        _logger.exception("fishery notice lookup failed")
        return _FetchResult(value=None, error="fishery notice lookup failed")


async def _fetch_tropical(
    client: BoundedHTTPClient,
) -> _FetchResult[list[TropicalSystem]]:
    try:
        return _FetchResult(value=await fetch_tropical_systems(client), error=None)
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception:
        _logger.exception("tropical system lookup failed")
        return _FetchResult(value=None, error="tropical system lookup failed")


async def _fetch_river(
    client: BoundedHTTPClient, mouth: RiverMouth, today: date
) -> _FetchResult[RiverFlow | None]:
    try:
        return _FetchResult(
            value=await fetch_river_flow(client, mouth.gauge, today), error=None
        )
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception:
        _logger.exception("river flow lookup failed")
        return _FetchResult(value=None, error="river flow lookup failed")


async def _fetch_mpas(
    client: BoundedHTTPClient, lat: float, lng: float
) -> _FetchResult[list[MarineProtectedArea]]:
    try:
        return _FetchResult(value=await fetch_mpas_near(client, lat, lng), error=None)
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception:
        _logger.exception("MPA lookup failed")
        return _FetchResult(value=None, error="MPA lookup failed")


async def _fetch_counts(
    client: BoundedHTTPClient, *, project: str, site: str, river: str, today: date
) -> _FetchResult[FishCountReport | None]:
    try:
        report = await fetch_fish_counts(
            client, project=project, site=site, river=river, today=today
        )
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception:
        _logger.exception("fish count lookup failed")
        return _FetchResult(value=None, error="fish count lookup failed")
    return _FetchResult(value=report, error=None)


async def _fetch_tides(
    client: BoundedHTTPClient, station_id: str, now: datetime, tz_name: str
) -> _FetchResult[list[TidePrediction]]:
    if not station_id:
        return _FetchResult(
            value=None, error="no CO-OPS tide station assigned to this location"
        )
    local_today = now.astimezone(safe_zone(tz_name)).date()
    begin_date = local_today.strftime("%Y%m%d")
    end_date = (local_today + timedelta(days=_TIDE_WINDOW_DAYS)).strftime("%Y%m%d")
    try:
        try:
            value = await fetch_tide_predictions(
                client, station_id, begin_date, end_date, tz_name=tz_name
            )
        except NoaaDataUnavailableError:
            # Tides are the heart of the forecast, and CO-OPS now and then
            # answers a good station with an empty or error body: ask once
            # more before giving up.
            value = await fetch_tide_predictions(
                client, station_id, begin_date, end_date, tz_name=tz_name
            )
    except ProviderError as exc:
        return _FetchResult(value=None, error=str(exc))
    except Exception as exc:  # a parser bug must not 500 the whole forecast
        _logger.exception("unexpected provider failure")
        return _FetchResult(value=None, error=f"unexpected {type(exc).__name__}")
    return _FetchResult(value=value, error=None)


def _source_status(name: str, result: _FetchResult[T], now: datetime) -> SourceStatus:
    if result.error is None:
        return SourceStatus(provider=name, state=SourceState.OK, as_of=now)
    return SourceStatus(
        provider=name, state=SourceState.UNAVAILABLE, as_of=now, detail=result.error
    )


def _reconcile_range(
    marine_zone_range: ObservationRange | None, buoy_point: Observation | None
) -> tuple[float, float] | None:
    """Prefer the NWS marine-zone range (a genuine low/high forecast
    spread) over the NDBC buoy's single live reading (a degenerate
    zero-width range) — see the module docstring's scoring-wiring
    section for why. `None` only when neither source reported it.
    """
    if marine_zone_range is not None:
        return (marine_zone_range.low.value, marine_zone_range.high.value)
    if buoy_point is not None:
        return (buoy_point.value, buoy_point.value)
    return None


def _rip_risk_today(weather: PointWeather | None) -> str | None:
    """The surf zone forecast's rip current risk for its first period."""
    if weather is None or weather.surf_zone is None:
        return None
    return next(
        (p.rip_current_risk for p in weather.surf_zone.periods if p.rip_current_risk),
        None,
    )


async def _currents_or_none(
    client: BoundedHTTPClient, location: ResolvedLocation, today: date
) -> TidalCurrents | None:
    """Tidal currents are enrichment: any failure, even a bug, leaves them
    out rather than costing the forecast."""
    try:
        return await fetch_tidal_currents(
            client, location.lat, location.lng, today, location.timezone
        )
    except Exception:
        _logger.warning("tidal currents unavailable for %s", location.id, exc_info=True)
        return None


def _next_local_midnight(now: datetime, tz_name: str) -> datetime:
    """The start of tomorrow at the spot, as an aware datetime."""
    zone = safe_zone(tz_name)
    tomorrow = now.astimezone(zone).date() + timedelta(days=1)
    return datetime.combine(tomorrow, time.min, tzinfo=zone)


def _rest_of_today_end(now: datetime, tz_name: str) -> datetime:
    """Where today's score stops looking: the spot's midnight, or six
    hours on late at night so there's always something to judge by."""
    return max(_next_local_midnight(now, tz_name), now + timedelta(hours=6))


def _todays_top_gust(
    weather: PointWeather | None,
    buoy_gust: float | None,
    now: datetime,
    tz_name: str,
) -> float | None:
    """The strongest gust for the rest of today: the hourly forecast's,
    never under what the buoy measures now. A calm buoy at noon doesn't
    hide a gusty afternoon, and a gust that's blown through doesn't count
    tonight."""
    end = _rest_of_today_end(now, tz_name)
    ahead = [
        entry.value
        for entry in (weather.hourly_gust_kt if weather else [])
        if now - timedelta(hours=1) <= entry.time < end
    ]
    values = [v for v in (*ahead, buoy_gust) if v is not None]
    return max(values) if values else None


def _max_current_on(
    currents: TidalCurrents | None,
    day: date,
    tz_name: str,
    after: datetime | None = None,
) -> float | None:
    """The day's fastest predicted current at the spot's current station;
    with *after*, only what's still to come (today's score covers the rest
    of today, so this afternoon's peak doesn't count at 9 PM)."""
    if currents is None:
        return None
    zone = safe_zone(tz_name)
    speeds = [
        e.speed_kt
        for e in currents.events
        if e.time.astimezone(zone).date() == day
        and (after is None or e.time >= after - timedelta(hours=1))
    ]
    return max(speeds) if speeds else None


def _precip_today(
    weather: PointWeather | None, now: datetime, tz_name: str
) -> int | None:
    """Today's chance of rain: the current period's, else the day's."""
    if weather is None:
        return None
    if weather.now is not None and weather.now.precip_pct is not None:
        return weather.now.precip_pct
    today = now.astimezone(safe_zone(tz_name)).date()
    return next((day.precip_pct for day in weather.days if day.date == today), None)


_STORM_RANK = {"slight": 1, "chance": 2, "likely": 3}
# The hourly chance of thunder that makes each grade: "likely" from 55%,
# a "chance" from the Week tab's storm threshold (`THUNDER_PCT`), "slight"
# from 10%.
_THUNDER_GRADES = (("likely", 55.0), ("chance", THUNDER_PCT), ("slight", 10.0))


def _clock(moment: datetime) -> str:
    hour = moment.hour % 12 or 12
    return f"{hour} {'AM' if moment.hour < 12 else 'PM'}"


def _storms_rest_of_today(
    weather: PointWeather | None, now: datetime, tz_name: str
) -> tuple[str | None, str | None] | None:
    """Thunder for the rest of today from the hourly forecast: its grade
    and the stretches it covers ("2 PM-7 PM, 9 PM-11 PM"), so an evening storm chance is
    named as the evening, not the whole day, and a morning storm that has
    passed stops counting. None without an hourly forecast for these
    hours (the day's wording decides then)."""
    if weather is None or not weather.hourly_thunder:
        return None
    zone = safe_zone(tz_name)
    start = now - timedelta(hours=1)
    end = _rest_of_today_end(now, tz_name)
    hours = sorted(
        (entry.time.astimezone(zone), entry.value)
        for entry in weather.hourly_thunder
        if start <= entry.time < end
    )
    if not hours:
        return None
    top = max(pct for _, pct in hours)
    grade = next((name for name, floor in _THUNDER_GRADES if top >= floor), None)
    if grade is None:
        return None, None
    floor = dict(_THUNDER_GRADES)[grade]
    spans: list[list[datetime]] = []
    for moment, pct in hours:
        if pct < floor:
            continue
        if spans and spans[-1][1] == moment:
            spans[-1][1] = moment + timedelta(hours=1)
        else:
            spans.append([moment, moment + timedelta(hours=1)])
    return grade, ", ".join(
        f"{_clock(first)}\u2013{_clock(last)}" for first, last in spans
    )


def _storm_level_today(
    weather: PointWeather | None, now: datetime, tz_name: str
) -> str | None:
    """The surest thunderstorm wording in today's forecast (the current
    period or today's), graded by `storm_level`."""
    if weather is None:
        return None
    today = now.astimezone(safe_zone(tz_name)).date()
    levels = [
        storm_level(weather.now.short_forecast, weather.now.precip_pct)
        if weather.now
        else None,
        *(
            storm_level(day.short_forecast, day.precip_pct)
            for day in weather.days
            if day.date == today
        ),
    ]
    return max(
        (level for level in levels if level), key=_STORM_RANK.__getitem__, default=None
    )


def _storms_today(weather: PointWeather, now: datetime, tz_name: str) -> bool:
    today = now.astimezone(safe_zone(tz_name)).date()
    return (weather.now is not None and weather.now.sky == "storm") or any(
        day.date == today and day.sky == "storm" for day in weather.days
    )


async def assemble_forecast(
    location: ResolvedLocation,
    client: BoundedHTTPClient,
    water_temp_profiles: dict[str, dict[int, float]],
    *,
    now: datetime,
) -> ForecastEnvelope:
    # Alongside the main fetches (gather's typing stops at six).
    water_temp_change_task = asyncio.create_task(
        fetch_water_temperature_change(client, location.water_temp_station)
    )
    # A sound, bay or inlet whose nearest water-temperature sensor is an
    # NDBC station rather than a CO-OPS one (ResolvedLocation.water_temp_buoy).
    bay_temp_task = (
        asyncio.create_task(_bay_water_temp(client, location.water_temp_buoy, now))
        if location.water_temp_buoy
        else None
    )
    local_today = now.astimezone(safe_zone(location.timezone)).date()
    currents_task = asyncio.create_task(
        _currents_or_none(client, location, local_today)
    )
    # Regional sources (app.domain.regional): only where they mean something.
    red_tide_task = (
        asyncio.create_task(_fetch_red_tide(client, location.lat, location.lng, now))
        if wants_red_tide(location)
        else None
    )
    tropical_task = asyncio.create_task(_fetch_tropical(client))
    notices_task = asyncio.create_task(_fetch_notices(client, local_today))
    river_mouth = river_mouth_for(location)
    river_task = (
        asyncio.create_task(_fetch_river(client, river_mouth, local_today))
        if river_mouth is not None
        else None
    )
    mpas_task = (
        asyncio.create_task(_fetch_mpas(client, location.lat, location.lng))
        if wants_mpas(location)
        else None
    )
    count_site = count_site_for(location)
    counts_task = (
        asyncio.create_task(
            _fetch_counts(
                client,
                project=count_site.project,
                site=count_site.site,
                river=count_site.river,
                today=local_today,
            )
        )
        if count_site is not None
        else None
    )
    tide_strength_task = asyncio.create_task(
        fetch_tide_strength(
            client, location.coops_station, local_today, location.timezone
        )
    )
    # What people have reported around here lately, for "What's biting"
    # (enrichment only: None on any failure).
    seen_task = asyncio.create_task(
        fetch_seen_counts(client, location.lat, location.lng, now)
    )
    (
        marine_zone_result,
        water_temp_result,
        buoy_result,
        alerts,
        tides_result,
        point_weather,
    ) = await asyncio.gather(
        _fetch_marine_zone(client, location.nws_zone, _marine_places(location)),
        _fetch_water_temp(client, location.water_temp_station),
        _fetch_buoy(client, location.ndbc_stations, now),
        fetch_point_alerts(client, location.lat, location.lng),
        _fetch_tides(client, location.coops_station, now, location.timezone),
        fetch_point_weather(client, location.lat, location.lng, [location.name]),
    )
    if point_weather is not None:
        shore_air = nearest_shore_air_temp(
            await _ndbc_latest_or_empty(client), location.lat, location.lng, now
        )
        if shore_air and shore_air.air_temp_f is not None and shore_air.observed_at:
            point_weather.observed_temp = StationTemp(
                station_name=f"shore station {shore_air.id.upper()}",
                value_f=shore_air.air_temp_f,
                at=shore_air.observed_at,
            )
    water_temp_change = await water_temp_change_task
    tide_strength = await tide_strength_task
    currents = await currents_task

    sources = [
        _source_status(_SOURCE_NWS_MARINE_ZONE, marine_zone_result, now),
        _source_status(_SOURCE_NOAA_COOPS_WATER_TEMP, water_temp_result, now),
        _source_status(_SOURCE_NDBC_BUOY, buoy_result, now),
        _source_status(_SOURCE_NOAA_COOPS_TIDES, tides_result, now),
    ]
    if red_tide_task is not None:
        red_tide_result = await red_tide_task
        sources.append(_source_status(_SOURCE_HABSOS_RED_TIDE, red_tide_result, now))
        # Shown with (and scored like) the NWS alerts.
        red_tide = (
            red_tide_alert(red_tide_result.value)
            if red_tide_result.value is not None
            else None
        )
        if red_tide is not None:
            alerts = [red_tide, *alerts]
    tropical_result = await tropical_task
    sources.append(_source_status(_SOURCE_NHC_TROPICAL, tropical_result, now))
    if tropical_result.value:
        alerts = [
            *alerts,
            *tropical_alerts(
                tropical_result.value,
                location.lat,
                location.lng,
                location.conditions_region,
            ),
        ]
    if river_task is not None and river_mouth is not None:
        river_result = await river_task
        sources.append(_source_status(_SOURCE_USGS_RIVER, river_result, now))
        runoff = (
            river_alert(river_result.value, river_mouth, local_today)
            if river_result.value is not None
            else None
        )
        if runoff is not None:
            alerts = [*alerts, runoff]
    notices_result = await notices_task
    sources.append(_source_status(_SOURCE_FEDERAL_NOTICES, notices_result, now))
    fishery_notices = notices_for(
        notices_result.value or [], location.conditions_region, location.state
    )
    rule_change = closure_alert(fishery_notices, local_today)
    if rule_change is not None:
        alerts = [*alerts, rule_change]
    crowds = holiday_alert(local_today)
    if crowds is not None:
        alerts = [*alerts, crowds]
    if mpas_task is not None:
        mpas_result = await mpas_task
        sources.append(_source_status(_SOURCE_CDFW_MPAS, mpas_result, now))
        # A rule, not a condition: shown with the alerts, never scored.
        mpas = mpa_alert(mpas_result.value) if mpas_result.value else None
        if mpas is not None:
            alerts = [*alerts, mpas]
    fish_counts: FishCountReport | None = None
    if counts_task is not None:
        counts_result = await counts_task
        sources.append(_source_status(_SOURCE_DART_COUNTS, counts_result, now))
        fish_counts = counts_result.value

    warnings: list[Warning] = []
    if marine_zone_result.error is not None:
        warnings.append(
            Warning(
                code="source_unavailable:nws_marine_zone",
                message=f"NWS marine zone forecast unavailable: {marine_zone_result.error}",
                severity=WarningSeverity.ADVISORY,
            )
        )
    if tides_result.error is not None:
        warnings.append(
            Warning(
                code="source_unavailable:noaa_coops_tides",
                message=f"Tide predictions unavailable: {tides_result.error}",
                severity=WarningSeverity.ADVISORY,
            )
        )
    if buoy_result.error is not None:
        warnings.append(
            Warning(
                code="source_unavailable:ndbc_buoy",
                message=f"NDBC buoy observation unavailable: {buoy_result.error}",
                severity=WarningSeverity.ADVISORY,
            )
        )

    buoy_water_f = (
        buoy_result.value.water_temp_f if buoy_result.value is not None else None
    )
    bay_temp = await bay_temp_task if bay_temp_task is not None else None
    if bay_temp is not None and location.water_temp_buoy:
        water_temperature = Observation(
            value=bay_temp.value_f,
            unit="degF",
            provider="ndbc",
            station_id=location.water_temp_buoy,
            observed_at=bay_temp.observed_at,
        )
        water_temp_change = bay_temp.change_24h_f
    elif water_temp_result.value is not None and (
        hot := await _implausibly_warm(
            client, location, water_temp_result.value.value_f, water_temp_profiles, now
        )
    ):
        # The tide station's sensor reads far warmer than both its
        # neighbors and the season (Port Everglades: 92°F in December,
        # beside warm discharge water): the nearest other live reading.
        station, reading = hot
        water_temperature = Observation(
            value=reading,
            unit="degF",
            provider="ndbc",
            station_id=station.id,
            observed_at=station.observed_at or now,
        )
    elif water_temp_result.value is not None:
        water_temperature = normalize_water_temperature(
            water_temp_result.value, station_id=location.water_temp_station
        )
    elif (
        live_temp := nearest_live_water_temp(
            await _ndbc_latest_or_empty(client), location.lat, location.lng, now
        )
    ) is not None:
        # The spot's own sensor is down (22 of 165 checked spots on one
        # day): the nearest station measuring water temperature right now.
        station, reading, _miles = live_temp
        water_temperature = Observation(
            value=reading,
            unit="degF",
            provider="ndbc",
            station_id=station.id,
            observed_at=station.observed_at or now,
        )
    elif buoy_water_f is not None and buoy_result.value is not None:
        # The tide station's sensor is down (or it has none), but the
        # buoy measures water temperature too: a live reading beats the
        # monthly average.
        water_temperature = Observation(
            value=buoy_water_f,
            unit="degF",
            provider="ndbc",
            station_id=buoy_result.value.station_id,
            observed_at=buoy_result.value.water_temp_at or now,
        )
    else:
        fallback_temps = monthly_water_temps_for_region(
            location.temp_region, location.temp_offset, water_temp_profiles
        )
        water_temperature = Observation(
            # The spot's local month: on the evening of the last day of a
            # month, UTC is already in the next one.
            value=fallback_temps[now.astimezone(safe_zone(location.timezone)).month],
            unit="degF",
            provider="noaa_coops",
            station_id=None,
            observed_at=now,
            is_fallback=True,
            fallback_reason=(
                f"live water temperature unavailable ({water_temp_result.error}); "
                f"substituted the {location.temp_region} monthly average"
            ),
        )
        warnings.append(
            Warning(
                code="fallback:water_temperature",
                message=(
                    "Live water temperature unavailable; showing the monthly "
                    "average instead."
                ),
                severity=WarningSeverity.ADVISORY,
            )
        )

    marine_zone_conditions = marine_zone_result.value
    buoy_observation = buoy_result.value

    marine_zone_wind = (
        normalize_marine_zone_wind_range(
            marine_zone_conditions, zone=location.nws_zone, observed_at=now
        )
        if marine_zone_conditions is not None
        else None
    )
    marine_zone_wave = (
        normalize_marine_zone_wave_range(
            marine_zone_conditions, zone=location.nws_zone, observed_at=now
        )
        if marine_zone_conditions is not None
        else None
    )
    buoy = (
        normalize_buoy_readings(
            buoy_observation,
            # The buoy that actually reported (a later one when the first
            # was offline), not just the first on the list.
            station_id=buoy_observation.station_id or location.ndbc_stations[0],
            observed_at=buoy_observation.observed_at or now,
        )
        if buoy_observation is not None
        else None
    )
    sun_times = _compute_sun_times(now, location.lat, location.lng, location.timezone)
    solunar = _compute_solunar_times(now, location.lat, location.lng, location.timezone)

    wind_range = _reconcile_range(marine_zone_wind, buoy.wind_speed if buoy else None)
    wave_range = _reconcile_range(marine_zone_wave, buoy.wave_height if buoy else None)
    wind_direction = (
        marine_zone_conditions.wind_direction
        if marine_zone_conditions and marine_zone_conditions.wind_direction
        else (buoy_observation.wind_direction if buoy_observation else None)
    )

    coops_wind: CoopsWindReading | None = None
    gridpoint_wind: GridpointWindForecast | None = None
    if wind_range is None:
        # Last-resort chain: neither the marine-zone forecast nor the
        # NDBC buoy provided wind. Tried in the module docstring's
        # documented priority order, sequentially (not part of the
        # initial gather) and only here, not on every request, per
        # sprint 26's "bounded parallel calls, no duplicates"
        # discipline — stopping as soon as one succeeds.
        coops_wind = (
            await fetch_coops_wind(client, location.water_temp_station)
            if location.water_temp_station
            else None
        )
        if coops_wind is not None:
            sources.append(
                SourceStatus(
                    provider=_SOURCE_NOAA_COOPS_WIND, state=SourceState.OK, as_of=now
                )
            )
            if (
                coops_wind.wind_low_kt is not None
                and coops_wind.wind_high_kt is not None
            ):
                wind_range = (coops_wind.wind_low_kt, coops_wind.wind_high_kt)
            if wind_direction is None:
                wind_direction = coops_wind.wind_direction
            warnings.append(
                Warning(
                    code="fallback:coops_wind",
                    message=(
                        "Marine wind data unavailable; showing the tide "
                        "station's wind instead."
                    ),
                    severity=WarningSeverity.ADVISORY,
                )
            )
        else:
            sources.append(
                SourceStatus(
                    provider=_SOURCE_NOAA_COOPS_WIND,
                    state=SourceState.UNAVAILABLE,
                    as_of=now,
                    detail="CO-OPS wind reading unavailable",
                )
            )

        if wind_range is None:
            gridpoint_wind = await fetch_gridpoint_wind(
                client, location.lat, location.lng
            )
            if gridpoint_wind is not None:
                sources.append(
                    SourceStatus(
                        provider=_SOURCE_NWS_GRIDPOINT_WIND,
                        state=SourceState.OK,
                        as_of=now,
                    )
                )
                if (
                    gridpoint_wind.wind_low_kt is not None
                    and gridpoint_wind.wind_high_kt is not None
                ):
                    wind_range = (
                        gridpoint_wind.wind_low_kt,
                        gridpoint_wind.wind_high_kt,
                    )
                if wind_direction is None:
                    wind_direction = gridpoint_wind.wind_direction
                warnings.append(
                    Warning(
                        code="fallback:gridpoint_wind",
                        message=(
                            "Marine wind data unavailable; showing the nearest "
                            "land forecast's wind instead."
                        ),
                        severity=WarningSeverity.ADVISORY,
                    )
                )
            else:
                sources.append(
                    SourceStatus(
                        provider=_SOURCE_NWS_GRIDPOINT_WIND,
                        state=SourceState.UNAVAILABLE,
                        as_of=now,
                        detail="NWS gridpoint wind forecast unavailable",
                    )
                )

    normals = monthly_water_temps_for_region(
        location.temp_region, location.temp_offset, water_temp_profiles
    )
    # The fish picks come first: how many are in season and in their best
    # water feeds the day's score (a season-relative measure, not a fixed
    # "warm water is good"). Enrichment only: a guidance bug must never
    # cost the visitor the forecast itself.
    # Never held up long for it: started with the other sources, so it has
    # had their whole fetch to answer.
    try:
        seen = await asyncio.wait_for(seen_task, timeout=3)
    except TimeoutError:
        seen = None
    # Shore anglers fish the waves at the beach: the rest of today of the
    # near-shore forecast (at least the next 6 hours, late at night), never
    # under what a nearby buoy reads now. Boats and kayaks keep the marine
    # forecast's seas, which cover the same rest of today.
    shore_wave_range = near_shore_range(
        [
            (entry.time, entry.value)
            for entry in (point_weather.hourly_wave_ft if point_weather else [])
        ],
        now - timedelta(hours=1),
        _rest_of_today_end(now, location.timezone),
        floor=buoy.wave_height.value if buoy and buoy.wave_height else None,
    )
    guidance: FishingGuidance | None
    try:
        guidance = build_fishing_guidance(
            region=location.conditions_region,
            zone=location.season_zone,
            reg_areas=regulation_areas(
                location.state,
                location.lat,
                location.lng,
                location.conditions_region,
                location.season_zone,
            ),
            water_temp_f=water_temperature.value,
            water_temp_is_fallback=water_temperature.is_fallback,
            month=local_month(now, location.timezone),
            wave_range_ft=wave_range,
            shore_wave_range_ft=shore_wave_range,
            monthly_temps=normals,
            state=location.state,
            today=now.astimezone(safe_zone(location.timezone)).date(),
            coast=wind_orientation_for(location),
            wind_direction=wind_direction,
            wind_range_kt=wind_range,
            # No hour: the time of day is applied when the forecast is
            # served (personalize.legal_today), not baked into the cache.
            seen_nearby=seen_counts(
                (row.name, row.scientific_name, row.count) for row in seen or []
            ),
            seen_days=SEEN_DAYS,
        )
    except Exception:
        _logger.exception("fishing guidance failed for %s", location.id)
        guidance = None
    fish_in_season = (
        (
            sum(
                1
                for fish in guidance.season_fish
                if not fish.boat and not fish.release_only and fish.score >= GOOD_SCORE
            ),
            sum(
                1
                for fish in guidance.season_fish
                if not fish.boat and not fish.release_only
            ),
        )
        if guidance is not None
        else None
    )
    hourly_storms = _storms_rest_of_today(point_weather, now, location.timezone)
    storm_grade, storm_hours = (
        hourly_storms
        if hourly_storms is not None
        else (_storm_level_today(point_weather, now, location.timezone), None)
    )
    # The same inputs scored for every way of fishing: the shared score is
    # the surf one; a signed-in angler sees their main style's
    # (`personalize`), and the others say when another style has a better day.
    score_inputs: dict[str, Any] = {
        "wind_direction": wind_direction,
        "water_temperature": water_temperature,
        "sun_times": sun_times,
        "now": now,
        "solunar": solunar,
        "coast": wind_orientation_for(location),
        "pressure_trend": (
            point_weather.barometer.trend
            if point_weather and point_weather.barometer
            else None
        ),
        # Graded: "Chance Showers And Thunderstorms" at 37% isn't a storm day.
        "storms": storm_grade == "likely",
        "storm_chance": storm_grade,
        "storm_hours": storm_hours,
        "precip_pct": _precip_today(point_weather, now, location.timezone),
        "alerts": [alert.event for alert in alerts],
        "water_temp_normal_f": normals.get(local_month(now, location.timezone)),
        # Cloud cover only matters for the daytime bite.
        "sky": (
            point_weather.now.sky
            if point_weather and point_weather.now and point_weather.now.is_daytime
            else None
        ),
        "rip_current_risk": _rip_risk_today(point_weather),
        "wind_gust_kt": _todays_top_gust(
            point_weather,
            buoy_observation.wind_gust_kt if buoy_observation else None,
            now,
            location.timezone,
        ),
        "swell": [
            (component.height_ft, component.period_s)
            for component in (
                marine_zone_conditions.swell if marine_zone_conditions else []
            )
        ],
        "water_temp_change_24h": water_temp_change,
        "fish_in_season": fish_in_season,
        "air_temp_f": (
            point_weather.now.temperature_f
            if point_weather and point_weather.now
            else None
        ),
    }
    score_inputs["tide_turns"] = [
        prediction.time
        for prediction in tides_result.value or []
        if prediction.time.astimezone(safe_zone(location.timezone)).date()
        == local_today
    ]
    score_inputs["tide_strength"] = (tide_strength or {}).get(local_today)
    score_inputs["max_current_kt"] = _max_current_on(
        currents, local_today, location.timezone, after=now
    )
    # A marine forecast that came in with wind but no seas is a harbor or
    # bay zone that doesn't forecast waves, not missing data.
    score_inputs["waves_not_forecast"] = (
        marine_zone_conditions is not None
        and marine_zone_wind is not None
        and wave_range is None
    )
    score_by_style = {
        style: score_conditions(
            wind_range,
            shore_wave_range
            if style in SHORE_STYLES and shore_wave_range
            else wave_range,
            style=style,
            near_shore=style in SHORE_STYLES and shore_wave_range is not None,
            **score_inputs,
        )
        for style in STYLE_PROFILES
    }
    score = score_by_style["surf"]

    conditions = ForecastConditions(
        water_temperature=water_temperature,
        marine_zone_wind=marine_zone_wind,
        marine_zone_wave=marine_zone_wave,
        buoy=buoy,
        coops_wind=coops_wind,
        gridpoint_wind=gridpoint_wind,
        alerts=alerts,
        sun_times=sun_times,
        twilight=_compute_twilight_times(
            now, location.lat, location.lng, location.timezone
        ),
        lunar=_compute_lunar_details(now, location.lng, location.timezone),
        solunar=solunar,
        score=score,
        score_by_style=score_by_style,
        wind_range_kt=wind_range,
        wave_range_ft=wave_range,
        shore_wave_range_ft=shore_wave_range,
        shore_waves=near_shore_story(
            [
                (entry.time, entry.value)
                for entry in (point_weather.hourly_wave_ft if point_weather else [])
            ],
            now,
        ),
        marine_periods=(
            marine_zone_conditions.periods if marine_zone_conditions else []
        ),
        wind_direction=wind_direction,
    )

    wind_wave_available = (
        conditions.marine_zone_wind is not None
        or (conditions.buoy is not None and conditions.buoy.wind_speed is not None)
        or wind_range is not None
    )
    state = ForecastState.FRESH if wind_wave_available else ForecastState.PARTIAL

    confidence = assess_confidence(
        [source for source in sources if source.provider not in _EXTRA_SOURCES],
        now=now,
        observations=[
            AgedObservation("noaa_coops:water_temperature", water_temperature)
        ],
        station_distances=(
            [StationDistance("location:anchor", location.anchor_miles)]
            if location.anchor_miles is not None
            else []
        ),
    )

    tides = (
        ForecastTides(
            station_id=location.coops_station, predictions=tides_result.value
        ).model_dump(mode="json")
        if tides_result.value is not None
        else None
    )

    hourly_winds = [
        (entry.time, entry.speed_kt)
        for entry in (point_weather.hourly_wind if point_weather else [])
    ]
    hourly_visibility = [
        (entry.time, entry.nm)
        for entry in (point_weather.hourly_visibility if point_weather else [])
    ]
    hourly_sky_cover = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_sky_cover if point_weather else [])
    ]
    hourly_thunder = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_thunder if point_weather else [])
    ]
    hourly_gusts = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_gust_kt if point_weather else [])
    ]
    hourly_waves = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_wave_ft if point_weather else [])
    ]
    hourly_rain = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_rain_mm if point_weather else [])
    ]
    hourly_rain_pct = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_rain_pct if point_weather else [])
    ]
    hourly_temp = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_temp_f if point_weather else [])
    ]
    hourly_wind_dir = [
        (entry.time, entry.value)
        for entry in (point_weather.hourly_wind_dir if point_weather else [])
    ]
    # Enrichment only, like guidance below: never cost the forecast itself.
    try:
        conditions.days = build_day_outlook(
            marine_zone_conditions.days if marine_zone_conditions else [],
            now=now,
            tz_name=location.timezone,
            lat=location.lat,
            lng=location.lng,
            coast=wind_orientation_for(location),
            water_temperature=water_temperature,
            tide_predictions=tides_result.value,
            weather_days=point_weather.days if point_weather else None,
            fish_in_season=fish_in_season,
            tide_strength=tide_strength,
            max_current_by_day={
                day: speed
                for day in {
                    e.time.astimezone(safe_zone(location.timezone)).date()
                    for e in (currents.events if currents else [])
                }
                if (speed := _max_current_on(currents, day, location.timezone))
                is not None
            },
            hourly_winds=hourly_winds,
            hourly_visibility=hourly_visibility,
            hourly_thunder=hourly_thunder,
            hourly_gusts=hourly_gusts,
            hourly_waves=hourly_waves,
            hourly_rain=hourly_rain,
            hourly_rain_pct=hourly_rain_pct,
            hourly_temp=hourly_temp,
            hourly_wind_dir=hourly_wind_dir,
            current_events=currents.events if currents else None,
            current_station=currents.station_name if currents else None,
        )
    except Exception:
        _logger.exception("day outlook failed for %s", location.id)
    # "Today" in the outlook is the headline itself: same score, verdict
    # and reconciled wind/wave ranges (the headline also uses the live buoy
    # and the time-of-day bonus), so the two can never disagree.
    if conditions.days:
        conditions.days[0] = conditions.days[0].model_copy(
            update={
                "score": score.score,
                "verdict": score.verdict.value,
                "score_by_style": {
                    style: DayScore(score=result.score, verdict=result.verdict.value)
                    for style, result in score_by_style.items()
                },
                "wind_range_kt": wind_range,
                "wave_range_ft": wave_range,
                "wind_direction": wind_direction or conditions.days[0].wind_direction,
            }
        )
    conditions.water_temp_normals_f = [
        round(normals[month], 1) for month in range(1, 13) if month in normals
    ]
    conditions.weather = point_weather
    conditions.currents = currents
    conditions.fish_counts = fish_counts
    conditions.fishery_notices = fishery_notices
    conditions.swell = marine_zone_conditions.swell if marine_zone_conditions else []
    conditions.wind_effect = wind_effect_for(
        wind_orientation_for(location), wind_direction
    )
    if point_weather and _storms_today(point_weather, now, location.timezone):
        warnings.append(
            Warning(
                code="lightning_risk",
                message=(
                    "Thunderstorms are in today's forecast. Lightning finds fishing "
                    "rods: leave the beach, pier or water at the first rumble of thunder."
                ),
                severity=WarningSeverity.ADVISORY,
            )
        )

    hourly_outlook: HourlyOutlook = build_hourly_outlook(
        sun_times=sun_times,
        solunar=solunar,
        tide_predictions=tides_result.value,
        wind_range=wind_range,
        now=now,
        tz_name=location.timezone,
        hourly_wind=hourly_wind_for_day(
            hourly_winds,
            now.astimezone(safe_zone(location.timezone)).date(),
            location.timezone,
            wind_range,
        ),
        hourly_visibility=hourly_visibility_for_day(
            hourly_visibility,
            now.astimezone(safe_zone(location.timezone)).date(),
            location.timezone,
        ),
        hourly_sky_cover=hourly_percent_for_day(
            hourly_sky_cover,
            now.astimezone(safe_zone(location.timezone)).date(),
            location.timezone,
        ),
        hourly_thunder=hourly_percent_for_day(
            hourly_thunder,
            now.astimezone(safe_zone(location.timezone)).date(),
            location.timezone,
        ),
        hourly_gust=hourly_percent_for_day(
            hourly_gusts,
            now.astimezone(safe_zone(location.timezone)).date(),
            location.timezone,
        ),
        hourly_wave=hourly_percent_for_day(
            hourly_waves,
            now.astimezone(safe_zone(location.timezone)).date(),
            location.timezone,
        ),
        hourly_rain_pct=hourly_percent_for_day(
            hourly_rain_pct,
            now.astimezone(safe_zone(location.timezone)).date(),
            location.timezone,
        ),
    )

    recommendations: dict[str, Any] | None = None
    try:
        if guidance is None:
            raise LookupError("no guidance")
        recommendations = guidance.model_dump(mode="json")
        day_verdict = conditions.score.verdict.value if conditions.score else None
        for key in ("species", "boat_species", "tidal_species"):
            if recommendations.get(key):
                recommendations[key] = rate_picks_for_day(
                    recommendations[key], day_verdict
                )
    except LookupError:
        recommendations = None
    except Exception:
        _logger.exception("fishing guidance failed for %s", location.id)
        recommendations = None

    return ForecastEnvelope(
        location=_to_domain_location(location),
        generated_at=now,
        state=state,
        sources=sources,
        confidence=confidence,
        warnings=warnings,
        conditions=conditions.model_dump(mode="json"),
        tides=tides,
        hourly_outlook=hourly_outlook.model_dump(mode="json"),
        recommendations=recommendations,
    )
