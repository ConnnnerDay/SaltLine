"""NOAA CO-OPS (Center for Operational Oceanographic Products and
Services) provider adapter (sprint 14; wind fallback added picking up
sprint 14's own deferred scope once Phase 2 closed out).

Ports water-temperature and tide-prediction fetching from the legacy
`services/noaa.py`, behind typed contracts and
`app.infra.http_client.BoundedHTTPClient`. Per
docs/R1_RECONCILIATION_AUDIT.md, this is an adapt, not a verbatim
carry-over.

Both water temperature and tide predictions are decision-relevant (unlike
sprint 13's NWS active alerts), so fetch failures — including a station
reporting no reading for the requested product, a valid response with an
empty data row — propagate as a `ProviderError` subclass rather than
being silently swallowed. The legacy module's silent-failure /
monthly-average-fallback behavior (`get_water_temp`) is deliberately not
ported here: deciding *when* to fall back to a historical average, and
recording that decision on an `Observation.is_fallback`
(`app.domain.models.Observation`), is forecast-assembly's job (sprint 21),
which has the full picture (which sources succeeded, what the location's
own data offers) that a single provider adapter doesn't.

Original scope: water temperature and tide predictions.

**Wind fallback, picked up from sprint 14's own deferred scope.** Ports
the legacy module's `_try_coops_wind`: the latest wind reading from the
same CO-OPS station used for water temperature — if that succeeds, this
is very likely to as well. `app.domain.assembly` wires it in at the
exact priority the legacy `domain/forecast.py:get_marine_conditions`
used (marine-zone forecast, then NDBC buoy, then this, then NWS
gridpoint wind last), tried only when neither of the first two provide
wind — same "bounded parallel calls, no duplicates" performance-budget
discipline as the gridpoint fallback. It's a fallback, not a
decision-relevant primary source, so — unlike `fetch_water_temperature`/
`fetch_tide_predictions` — it degrades to `None` on failure rather than
raising, matching `app.providers.nws.fetch_gridpoint_wind`'s posture.

The legacy module's currents (`fetch_currents_predictions`/
`fetch_currents_observation`), environmental metrics
(`fetch_coops_environmental_metrics` — air temp, humidity, visibility,
pressure, salinity, conductivity), and `build_tide_chart_svg` rendering
helper remain deliberately deferred: nothing in the canonical roadmap's
required `ForecastConditions` shape or `docs/product-definition.md`'s
dashboard-hierarchy list names tidal currents or these environmental
metrics, so porting them now would be inventing product scope, not
closing a named gap; SVG rendering isn't a provider-adapter concern at
all.

CO-OPS timestamps are requested in UTC (`time_zone=gmt`) and converted
to the spot's own timezone. Not `lst_ldt`: that is the *station's*
catalog offset, which can be an hour off the spot's clock (Okaloosa
Island, in Central-time Destin, is listed at UTC-5; Indian Rocks Beach
(Coastal), in Eastern-time Pinellas, at UTC-6), so a dropped pin near
one got every tide an hour early or late. Date ranges are UTC too, so
range fetches ask for a day either side and keep the spot's local days. The
`ZoneInfo`-with-fallback helper itself now lives in
`app.infra.timezones` (extracted in sprint 16, once
`app.providers.astronomy` needed the identical helper — a second copy
was fine, a third wasn't).
"""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime, timedelta
from typing import Any, Literal, cast
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderError
from app.infra.timezones import DEFAULT_TIMEZONE
from app.infra.timezones import safe_zone as _safe_zone

logger = logging.getLogger(__name__)

_COOPS_HEADERS = {
    "User-Agent": "(Saltline, github.com/ConnnnerDay/surf-pier-forecast)",
    "Accept": "application/json",
}

_DATAGETTER_URL = "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter"


class NoaaDataUnavailableError(ProviderError):
    """The request succeeded, but the station reported no usable data for
    the requested product (e.g. a sensor outage) — distinct from a
    transport or HTTP-status failure, but still a `ProviderError` so
    callers can handle "this source is unavailable" as one concern
    regardless of why.
    """


class WaterTemperatureReading(BaseModel):
    value_f: float
    observed_at: datetime


class TidePrediction(BaseModel):
    time: datetime
    kind: Literal["high", "low"]
    height_ft: float


class CoopsWindReading(BaseModel):
    """The latest wind reading from a CO-OPS station. `None` fields mean
    the station didn't report that quantity, not that it was zero.
    """

    wind_low_kt: float | None = None
    wind_high_kt: float | None = None
    wind_direction: str | None = None


def _parse_coops_time(raw: str, tz: ZoneInfo) -> datetime:
    """A `time_zone=gmt` CO-OPS timestamp, in *tz*."""
    return datetime.strptime(raw, "%Y-%m-%d %H:%M").replace(tzinfo=UTC).astimezone(tz)


def utc_request_days(begin: date, end: date) -> tuple[str, str]:
    """(begin_date, end_date) for a `time_zone=gmt` request that covers
    the local days *begin*..*end* anywhere from UTC-12 to UTC+14."""
    return (
        (begin - timedelta(days=1)).strftime("%Y%m%d"),
        (end + timedelta(days=1)).strftime("%Y%m%d"),
    )


async def fetch_water_temperature(
    client: BoundedHTTPClient, station_id: str, tz_name: str = DEFAULT_TIMEZONE
) -> WaterTemperatureReading:
    """Fetch the latest water temperature reading for a CO-OPS station.

    Raises `NoaaDataUnavailableError` if the station has no current
    reading for this product.
    """
    url = (
        f"{_DATAGETTER_URL}?date=latest&station={station_id}"
        "&product=water_temperature&units=english"
        "&time_zone=gmt&format=json"
    )
    data = cast("dict[str, Any]", await client.get_json(url, headers=_COOPS_HEADERS))
    rows = data.get("data") or []
    raw_time = rows[0].get("t") if rows else None
    raw_value = rows[0].get("v") if rows else None
    if not raw_time or raw_value in (None, ""):
        raise NoaaDataUnavailableError(
            f"station {station_id} has no water temperature reading"
        )
    assert raw_value is not None
    tz = _safe_zone(tz_name)
    return WaterTemperatureReading(
        value_f=float(raw_value), observed_at=_parse_coops_time(raw_time, tz)
    )


async def fetch_water_temperature_change(
    client: BoundedHTTPClient, station_id: str
) -> float | None:
    """How much the station's water temperature has changed over the last
    ~24 hours (°F; positive is warming), from its hourly readings. `None`
    when there's no station, too few readings, or any failure: it only
    nudges the score."""
    if not station_id:
        return None
    url = (
        f"{_DATAGETTER_URL}?range=26&station={station_id}"
        "&product=water_temperature&units=english&interval=h"
        "&time_zone=gmt&format=json"
    )
    try:
        data = cast(
            "dict[str, Any]", await client.get_json(url, headers=_COOPS_HEADERS)
        )
        values = [
            float(row["v"])
            for row in data.get("data") or []
            if row.get("v") not in (None, "")
        ]
    except (ProviderError, ValueError, KeyError, TypeError):
        return None
    if len(values) < 20:  # not a full day of readings
        return None
    return round(values[-1] - values[0], 1)


TIDE_STRENGTH_DAYS = 14


async def fetch_tide_strength(
    client: BoundedHTTPClient, station_id: str, today: date, tz_name: str
) -> dict[date, float] | None:
    """How big each day's tide is for this station, from today on: the
    day's range (highest high minus lowest low) over the station's average
    daily range across the next two weeks, which spans a spring and a neap.
    1.2+ is a big (spring) tide, 0.7 and under a small (neap) one. `None`
    without a station, with too few days, or on any failure: it only
    nudges the score."""
    if not station_id:
        return None
    try:
        predictions = await fetch_tide_predictions(
            client,
            station_id,
            today.strftime("%Y%m%d"),
            (today + timedelta(days=TIDE_STRENGTH_DAYS)).strftime("%Y%m%d"),
            tz_name=tz_name,
        )
    except (ProviderError, ValueError, KeyError, TypeError):
        return None
    by_day: dict[date, list[float]] = {}
    for prediction in predictions:
        by_day.setdefault(prediction.time.date(), []).append(prediction.height_ft)
    ranges = {
        day: max(heights) - min(heights)
        for day, heights in by_day.items()
        if len(heights) >= 2
    }
    if today not in ranges or len(ranges) < 7:
        return None
    mean = sum(ranges.values()) / len(ranges)
    if mean <= 0:
        return None
    return {day: round(value / mean, 2) for day, value in ranges.items()}


async def fetch_coops_wind(
    client: BoundedHTTPClient, station_id: str
) -> CoopsWindReading | None:
    """Fetch the latest wind reading from a CO-OPS station. A last-resort
    wind fallback (see `app.domain.assembly`'s docstring for the
    reconciliation order among this, NWS gridpoint wind, marine-zone,
    and buoy) — degrades to `None` on any failure rather than raising,
    unlike `fetch_water_temperature`/`fetch_tide_predictions`.
    """
    url = (
        f"{_DATAGETTER_URL}?date=latest&station={station_id}"
        "&product=wind&units=english"
        "&time_zone=gmt&format=json"
    )
    try:
        data = cast(
            "dict[str, Any]", await client.get_json(url, headers=_COOPS_HEADERS)
        )
    except ProviderError:
        logger.warning(
            "CO-OPS wind unavailable for station %r", station_id, exc_info=True
        )
        return None

    rows = data.get("data") or []
    if not rows:
        return None
    speed = rows[0].get("s")
    if speed in (None, ""):
        return None
    speed_f = float(speed)
    gust_raw = rows[0].get("g")
    gust_f = float(gust_raw) if gust_raw not in (None, "", "0.00") else speed_f
    return CoopsWindReading(
        wind_low_kt=round(speed_f, 1),
        wind_high_kt=round(max(speed_f, gust_f), 1),
        wind_direction=_coops_direction(rows[0]),
    )


_COMPASS_POINTS = (
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
)


def _coops_direction(row: dict[str, Any]) -> str | None:
    """CO-OPS wind rows carry `d` (degrees, e.g. "32.0") and `dr` (a
    compass label, e.g. "NE"). Every other provider reports a compass
    label, so prefer `dr` and convert `d` only when it is missing --
    passing the raw degrees through showed up as "32.0 11-13 kt"."""
    for key in ("dr", "d"):
        label = str(row.get(key) or "").strip().upper()
        if label in _COMPASS_POINTS:
            return label
    try:
        degrees = float(row.get("d") or "")
    except ValueError:
        return None
    return _COMPASS_POINTS[round(degrees / 22.5) % 16]


async def fetch_tide_predictions(
    client: BoundedHTTPClient,
    station_id: str,
    begin_date: str,
    end_date: str,
    tz_name: str = DEFAULT_TIMEZONE,
) -> list[TidePrediction]:
    """Fetch high/low tide predictions for a CO-OPS station between
    *begin_date* and *end_date* (each `YYYYMMDD`).

    Rows missing a timestamp or height are skipped rather than
    substituted with a placeholder — unlike the legacy module, which
    filled in a fake noon-hour default to avoid crashing a
    dict-based pipeline. A typed `TidePrediction.time` shouldn't lie.
    Raises `NoaaDataUnavailableError` if the station has no tide
    predictions for the range, or if every row it returned was
    unusable.
    """
    tz = _safe_zone(tz_name)
    first = date.fromisoformat(f"{begin_date[:4]}-{begin_date[4:6]}-{begin_date[6:8]}")
    last = date.fromisoformat(f"{end_date[:4]}-{end_date[4:6]}-{end_date[6:8]}")
    utc_begin, utc_end = utc_request_days(first, last)
    url = (
        f"{_DATAGETTER_URL}?begin_date={utc_begin}&end_date={utc_end}"
        f"&station={station_id}"
        "&product=predictions&datum=MLLW&units=english"
        "&time_zone=gmt&format=json&interval=hilo"
    )
    data = cast("dict[str, Any]", await client.get_json(url, headers=_COOPS_HEADERS))
    predictions = data.get("predictions") or []
    if not predictions:
        # Say what NOAA said: "no predictions" and a passing server error
        # look the same otherwise.
        error = data.get("error")
        said = error.get("message") if isinstance(error, dict) else None
        raise NoaaDataUnavailableError(
            f"station {station_id} has no tide predictions for {begin_date}-{end_date}"
            + (f" (NOAA: {str(said)[:160]})" if said else "")
        )

    out: list[TidePrediction] = []
    for row in predictions:
        raw_time = row.get("t")
        raw_height = row.get("v")
        if not raw_time or raw_height in (None, ""):
            logger.debug("Skipping tide prediction row missing time or height: %r", row)
            continue
        time = _parse_coops_time(raw_time, tz)
        if not first <= time.date() <= last:
            continue  # the extra UTC day either side
        out.append(
            TidePrediction(
                time=time,
                kind="high" if row.get("type") == "H" else "low",
                height_ft=float(raw_height),
            )
        )

    if not out:
        raise NoaaDataUnavailableError(
            f"station {station_id} returned tide predictions with no usable rows"
        )
    return out
