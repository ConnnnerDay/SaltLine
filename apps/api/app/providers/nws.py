"""NWS (National Weather Service) provider adapter (sprint 13;
gridpoint wind fallback added picking up sprint 13's own deferred scope
once Phase 2 closed out).

Ports the marine-zone conditions parsing and active-alerts handling from
the legacy `services/nws.py`, behind typed contracts and
`app.infra.http_client.BoundedHTTPClient` instead of the legacy
`requests`-based `http_client.get`. Per docs/R1_RECONCILIATION_AUDIT.md,
this is an adapt, not a verbatim carry-over: the two near-duplicate
GeoJSON/JSON-LD alert parsers in the legacy module (`fetch_weather_alerts`
and `fetch_state_alerts`) are unified into one `_parse_alerts` here.

Original scope: marine-zone wind/wave/direction parsing and fetch, plus
point and state active-alerts parsing and fetch.

**Gridpoint wind fallback, picked up from sprint 13's own deferred
scope.** Ports the legacy module's `_try_nws_gridpoint`: the standard
(land) forecast for the grid point nearest a coordinate, wind speed/
direction only — no wave data, since it's a land forecast. `app.domain.
assembly` wires this in as a last-resort wind source, fetched only when
neither the marine-zone forecast nor the NDBC buoy provide wind (see
that module's docstring) — not on every request, matching sprint 26's
"bounded parallel calls, no duplicates" performance-budget discipline.
Given that, its own failure is non-critical enrichment, not a
decision-relevant reading: it degrades to `None` rather than raising,
matching `fetch_point_alerts`'s resilience posture, not
`fetch_marine_zone_conditions`'s. The legacy module's current-weather
observations (`fetch_current_weather` — air temp, humidity, heat index,
recent-precipitation) remain deliberately deferred: unlike the
gridpoint wind fallback, nothing in the canonical roadmap's required
`ForecastConditions` shape names air-temperature/humidity/heat-index as
a needed field, so porting it now would be inventing product scope, not
closing a named gap.
"""

from __future__ import annotations

import asyncio
import logging
import math
import re
from datetime import UTC, date, datetime, timedelta
from typing import Any

from pydantic import BaseModel, Field

from app.infra.http_client import (
    BoundedHTTPClient,
    ProviderError,
    ProviderHTTPStatusError,
    ProviderParseError,
)
from app.providers.surf_zone import SurfZoneForecast, fetch_surf_zone

logger = logging.getLogger(__name__)

NWS_MARINE_ZONE_DEFAULT = "AMZ158"

_NWS_HEADERS = {
    "User-Agent": "(Saltline, github.com/ConnnnerDay/surf-pier-forecast)",
    "Accept": "application/ld+json",
}

_DIR_MAP: dict[str, str] = {
    "north": "N",
    "northeast": "NE",
    "northwest": "NW",
    "south": "S",
    "southeast": "SE",
    "southwest": "SW",
    "east": "E",
    "west": "W",
    "variable": "Variable",
}

_WIND_DIR_RE = re.compile(
    r"(north(?:east|west)?|south(?:east|west)?|east|west|"
    r"NE|NW|SE|SW|N|E|S|W|VARIABLE)\s+wind",
    re.IGNORECASE,
)
_WIND_SPEED_RE = re.compile(
    r"(less than\s+|up to\s+)?(\d+)(?:\s*to\s*(\d+))?\s*(?:kt|knots?)(\s+or less)?",
    re.IGNORECASE,
)
# Gusts aren't sustained wind, and "occasionally to 13 feet" is the odd
# bigger set, not the sea state: both are left out of the ranges.
_GUSTS_RE = re.compile(
    r"(?:with\s+)?(?:occasional\s+)?gusts?\s+(?:up\s+)?to\s+"
    r"(?:\d+\s*(?:kt|knots?)|gale\s+force|storm\s+force)",
    re.IGNORECASE,
)
_OCCASIONAL_SEAS_RE = re.compile(
    r",?\s*occasionally\s+to\s+\d+\s*(?:ft|feet|foot)", re.IGNORECASE
)
_SEAS_SENTENCE_RE = re.compile(r"\b(?:seas?|waves?)\b[^.]*", re.IGNORECASE)
_HEIGHT_RE = re.compile(r"(\d+)(?:\s*to\s*(\d+))?\s*(?:ft|feet|foot)", re.IGNORECASE)


def _wind_range(text: str) -> tuple[float, float] | None:
    """Every sustained speed in a period ("NE winds 20 to 25 kt, increasing
    to 25 to 30 kt") as one low-high range; gusts excluded."""
    speeds = _WIND_SPEED_RE.findall(_GUSTS_RE.sub("", text))
    if not speeds:
        return None
    # "Variable wind less than 10 kt", "5 kt or less": calm up to that.
    lows = [
        0.0 if under or or_less else float(low) for under, low, _, or_less in speeds
    ]
    highs = [float(high or low) for _, low, high, _ in speeds]
    return min(lows), max(highs)


_OTHERWISE_RE = re.compile(r"(?:^|(?<=\.))\s*Otherwise,\s*", re.IGNORECASE)
_AREA_SPLIT_RE = re.compile(r",|\s+to\s+|\s+and\s+", re.IGNORECASE)
_AREA_GENERIC_RE = re.compile(
    r"\s+(?:channel|bay|sound|waters?|coast|harbou?r|passage|strait)$", re.IGNORECASE
)


def _area_places(area: str) -> list[str]:
    """ "Malibu to Santa Monica and the San Pedro Channel" -> ["Malibu",
    "Santa Monica", "San Pedro"]: the place names a local clause names."""
    out: list[str] = []
    for part in _AREA_SPLIT_RE.split(area):
        name = re.sub(r"^\s*the\s+", "", part.strip(), flags=re.IGNORECASE)
        name = _AREA_GENERIC_RE.sub("", name).strip()
        if len(name) >= 4:
            out.append(name)
    return out


class LocalWind(BaseModel):
    """A named part of a marine zone whose wind differs from the rest."""

    area: str
    direction: str | None = None
    wind_kt: tuple[float, float]


def _for_spot(text: str, places: tuple[str, ...] = ()) -> tuple[str, LocalWind | None]:
    """A marine period's text as it applies to one spot, plus a note on a
    named area's different wind.

    Some forecasts single out part of the zone first: "Malibu to Santa
    Monica and the San Pedro Channel, NE wind 15 to 25 kt. Otherwise, N
    wind 10 to 15 kt." Reading every number would give the whole zone the
    named area's wind. A spot whose name matches one of the named places
    reads that area's wind (and the seas); every other spot reads what follows
    "Otherwise" and gets the named area's wind as a note."""
    match = _OTHERWISE_RE.search(text)
    if match is None or match.start() == 0:
        return text, None
    local, general = text[: match.start()], text[match.end() :]
    area = local.split(",", 1)[0].strip()
    local_wind = _wind_range(local)
    if local_wind is None or _wind_range(general) is None or len(area) > 120:
        return text, None
    named = _area_places(area)
    if any(
        re.search(rf"\b{re.escape(name)}\b", place, re.IGNORECASE)
        for name in named
        for place in places
    ):
        # The named area's wind, then the rest (seas, wave detail) without
        # the other wind sentence.
        first, _, rest = general.partition(". ")
        return f"{local.strip()} {rest if 'kt' in first else general}", None
    direction = None
    if dir_match := _WIND_DIR_RE.search(local):
        raw = dir_match.group(1)
        direction = _DIR_MAP.get(raw.lower(), raw.upper())
    return general, LocalWind(area=area, direction=direction, wind_kt=local_wind)


def _sea_range(text: str) -> tuple[float, float] | None:
    """Every sea height in a period's seas/waves sentence ("Seas 4 to 5 ft,
    building to 5 to 7 ft"; "1 foot or less, then around 2 ft") as one
    low-high range; the wave-detail sentence and "occasionally to" sets
    excluded."""
    match = _SEAS_SENTENCE_RE.search(_WAVE_DETAIL_STRIP_RE.sub("", text))
    heights = (
        _HEIGHT_RE.findall(_OCCASIONAL_SEAS_RE.sub("", match.group(0))) if match else []
    )
    if not heights:
        return _bay_state_range(text)
    lows = [float(low) for low, _ in heights]
    highs = [float(high or low) for low, high in heights]
    return min(lows), max(highs)


# Bay and inland-water forecasts describe the water instead of giving a
# height ("Bay and inland waters light chop"): NWS's own scale.
_BAY_STATES: tuple[tuple[re.Pattern[str], tuple[float, float]], ...] = (
    (re.compile(r"\bvery rough\b", re.IGNORECASE), (5.0, 7.0)),
    (re.compile(r"(?<!very )\brough\b", re.IGNORECASE), (3.0, 5.0)),
    (re.compile(r"\b(?:slightly|occasionally )?choppy\b", re.IGNORECASE), (2.0, 3.0)),
    (re.compile(r"\bmoderate chop\b", re.IGNORECASE), (1.0, 2.0)),
    (re.compile(r"\blight chop\b", re.IGNORECASE), (1.0, 1.0)),
    (re.compile(r"\bsmooth\b", re.IGNORECASE), (0.0, 1.0)),
)
_BAY_SENTENCE_RE = re.compile(
    r"\b(?:bay|inland|sound|harbor|lake|lagoon|river)s?\b[^.]*\bwaters?\b[^.]*"
    r"|\bwaters?\b[^.]*",
    re.IGNORECASE,
)
_SLIGHTLY_CHOPPY_RE = re.compile(r"\bslightly choppy\b", re.IGNORECASE)


def _bay_state_range(text: str) -> tuple[float, float] | None:
    """A height range from bay-water words ("light chop", "choppy to
    rough"), or None when the period doesn't describe the water."""
    lows: list[float] = []
    highs: list[float] = []
    for sentence in _BAY_SENTENCE_RE.findall(text):
        rest = sentence
        if _SLIGHTLY_CHOPPY_RE.search(rest):
            lows.append(1.0)
            highs.append(2.0)
            rest = _SLIGHTLY_CHOPPY_RE.sub("", rest)
        for pattern, (low, high) in _BAY_STATES:
            if pattern.search(rest):
                lows.append(low)
                highs.append(high)
    if not lows:
        return None
    return min(lows), max(highs)


_WAVE_DETAIL_STRIP_RE = re.compile(r"wave detail:[^.]*\.?", re.IGNORECASE)
_GRIDPOINT_WIND_SPEED_RE = re.compile(r"(\d+)(?:\s*to\s*(\d+))?\s*mph", re.IGNORECASE)
_MPH_TO_KNOTS = 0.868976


class MarineDay(BaseModel):
    """One calendar day of an NWS marine zone forecast: its day and night
    periods combined. `label` is NWS's own name for the day's first
    period ("Rest Of Today", "Wed", or "Tonight" when the forecast starts
    in the evening)."""

    label: str
    wind_low_kt: float | None = None
    wind_high_kt: float | None = None
    wind_direction: str | None = None
    wave_low_ft: float | None = None
    wave_high_ft: float | None = None
    # The day's wave trains ("Wave Detail"), largest first.
    swell: list[SwellComponent] = []


class SwellComponent(BaseModel):
    """One wave train from the marine text's "Wave Detail" ("SE 1 ft at
    8 seconds"): where it comes from, how big, and its period."""

    direction: str
    height_ft: float
    period_s: int


class MarinePeriod(BaseModel):
    """One NWS marine forecast period ("Tonight", "Mon") as it reads: the
    wind and seas it starts with and where they end up ("Seas 3 to 5 ft,
    building to 5 to 7 ft after midnight"), so a day isn't one useless
    low-to-high envelope of everything."""

    name: str
    wind_direction: str | None = None
    wind_start_kt: tuple[float, float] | None = None
    wind_end_kt: tuple[float, float] | None = None
    seas_start_ft: tuple[float, float] | None = None
    seas_end_ft: tuple[float, float] | None = None
    # A named part of the zone with different wind (`_for_spot`).
    local_wind: LocalWind | None = None


class MarineZoneConditions(BaseModel):
    """Wind and wave ranges parsed from an NWS marine zone forecast for the
    rest of today (`todays_periods`). `None` fields mean the source text didn't
    mention that quantity in the periods examined, not that it was zero.
    """

    wind_low_kt: float | None = None
    wind_high_kt: float | None = None
    wind_direction: str | None = None
    wave_low_ft: float | None = None
    wave_high_ft: float | None = None
    # The whole forecast (usually 5 days), one entry per calendar day.
    days: list[MarineDay] = []
    # The first period's wave trains, largest first.
    swell: list[SwellComponent] = []
    # The first few periods as they read (`parse_marine_periods`).
    periods: list[MarinePeriod] = []
    # Rest of today: a named part of the zone with different wind
    # (`_for_spot`), when the spot isn't in it.
    local_wind: LocalWind | None = None


class WeatherNow(BaseModel):
    """The NWS land forecast's current period ("This Afternoon")."""

    name: str
    temperature_f: float | None = None
    """The period's high (daytime) or low (night), never the temperature
    right now: that's `PointWeather.observed_temp` / `air_temps`."""
    short_forecast: str = ""
    sky: str = "unknown"
    precip_pct: int | None = None
    is_daytime: bool = True


class WeatherDay(BaseModel):
    """One calendar day of the NWS land forecast (its day and night
    periods). `high_f`/`low_f` are None when the forecast starts after
    that day's daytime period, or ends before its night."""

    date: date
    high_f: float | None = None
    low_f: float | None = None
    short_forecast: str = ""
    sky: str = "unknown"
    precip_pct: int | None = None


class PressurePoint(BaseModel):
    time: datetime
    mb: float


class Barometer(BaseModel):
    """Air pressure at the nearest NWS observation station, its change
    over the last 3 hours, and an hourly series for the last day."""

    station_id: str
    station_name: str
    latest_mb: float
    latest_at: datetime
    change_3h_mb: float | None = None
    # steady / rising / falling, "rapidly" when 3 h change >= 3 mb.
    trend: str = "steady"
    history: list[PressurePoint] = []


class HourlyWind(BaseModel):
    """One hour of the NWS hourly forecast's wind (the land grid point's)."""

    time: datetime
    speed_kt: float
    direction: str | None = None


class HourlyVisibility(BaseModel):
    """One hour of the NWS grid forecast's visibility (the land grid
    point's), in nautical miles."""

    time: datetime
    nm: float


class HourlyValue(BaseModel):
    """One hour of a grid forecast percentage (sky cover, thunder chance)."""

    time: datetime
    value: float


class StationTemp(BaseModel):
    """The air temperature last measured at the nearest NWS observation
    station."""

    station_name: str
    value_f: float
    at: datetime


class PointWeather(BaseModel):
    now: WeatherNow | None = None
    observed_temp: StationTemp | None = None
    # The hourly air temperature (F) for the next day or so: a cached
    # forecast is served for hours, so "right now" is picked from these
    # when it's shown, not when it's built.
    air_temps: list[HourlyValue] = []
    days: list[WeatherDay] = []
    barometer: Barometer | None = None
    surf_zone: SurfZoneForecast | None = None
    # Hour-by-hour wind for the next several days (empty when NWS's hourly
    # forecast isn't available).
    hourly_wind: list[HourlyWind] = Field(default_factory=list, exclude=True)
    # Hour-by-hour visibility (fog), the same way; empty when the grid
    # forecast isn't available.
    hourly_visibility: list[HourlyVisibility] = Field(
        default_factory=list, exclude=True
    )
    # Hour-by-hour sky cover and thunder chance (percent), from the same
    # grid forecast.
    hourly_sky_cover: list[HourlyValue] = Field(default_factory=list, exclude=True)
    hourly_thunder: list[HourlyValue] = Field(default_factory=list, exclude=True)
    # Hour-by-hour gusts (kt), wave height (ft) and rain (mm in that hour),
    # from the same grid forecast.
    hourly_gust_kt: list[HourlyValue] = Field(default_factory=list, exclude=True)
    hourly_wave_ft: list[HourlyValue] = Field(default_factory=list, exclude=True)
    hourly_rain_mm: list[HourlyValue] = Field(default_factory=list, exclude=True)
    # Hour-by-hour chance of rain (percent) and air temperature (F).
    hourly_rain_pct: list[HourlyValue] = Field(default_factory=list, exclude=True)
    hourly_temp_f: list[HourlyValue] = Field(default_factory=list, exclude=True)
    # Hour-by-hour wind direction (degrees the wind blows from).
    hourly_wind_dir: list[HourlyValue] = Field(default_factory=list, exclude=True)


_METERS_PER_NM = 1852.0
# A grid value's span: "2026-12-13T16:00:00+00:00/PT3H", "/P1DT6H".
_SPAN_RE = re.compile(r"^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:\d+M)?)?$")


def _grid_hours(
    grid: object, name: str, *, spread: bool = False
) -> list[tuple[datetime, float]]:
    """Each hour of one NWS grid forecast series (`forecastGridData`),
    whose values each cover a span of hours ("/PT3H"). Values that can't be
    read are left out. *spread*: the value is an amount over the whole span
    (rain), so each hour gets its share."""
    try:
        series = _field(grid, name, "gridpoints")
    except ProviderError:
        return []
    values = series.get("values") if isinstance(series, dict) else None
    out: list[tuple[datetime, float]] = []
    for entry in values or []:
        if not isinstance(entry, dict):
            continue
        value = entry.get("value")
        start_text, _, span = str(entry.get("validTime") or "").partition("/")
        match = _SPAN_RE.match(span)
        if not isinstance(value, (int, float)) or not match:
            continue
        try:
            start = datetime.fromisoformat(start_text)
        except ValueError:
            continue
        hours = max(1, int(match.group(1) or 0) * 24 + int(match.group(2) or 0))
        each = float(value) / hours if spread else float(value)
        out.extend(
            (start + timedelta(hours=h), each) for h in range(min(hours, 24 * 8))
        )
    return out


def parse_visibility(grid: object) -> list[HourlyVisibility]:
    """Each hour's visibility from the grid forecast, in meters there."""
    return [
        HourlyVisibility(time=time, nm=round(meters / _METERS_PER_NM, 1))
        for time, meters in _grid_hours(grid, "visibility")
    ]


_KMH_PER_KT = 1.852
_FT_PER_M = 3.28084


def parse_grid_extras(
    grid: object,
) -> tuple[list[HourlyValue], list[HourlyValue], list[HourlyValue]]:
    """Each hour's gusts (kt), wave height (ft) and rain (mm in that hour)
    from the grid forecast, where it has them."""
    gusts = [
        HourlyValue(time=time, value=round(kmh / _KMH_PER_KT, 1))
        for time, kmh in _grid_hours(grid, "windGust")
        if kmh >= 0
    ]
    waves = [
        HourlyValue(time=time, value=round(meters * _FT_PER_M, 1))
        for time, meters in _grid_hours(grid, "waveHeight")
        if meters >= 0
    ]
    if waves and all(wave.value == 0 for wave in waves):
        # Days of exactly 0 ft is a grid cell over land, not flat water: no
        # wave forecast here (the marine seas and buoys take over).
        waves = []
    rain = [
        HourlyValue(time=time, value=mm)
        for time, mm in _grid_hours(grid, "quantitativePrecipitation", spread=True)
        if mm >= 0
    ]
    return gusts, waves, rain


def parse_grid_temperature(grid: object) -> list[HourlyValue]:
    """Each hour's air temperature from the grid forecast (Celsius there),
    in Fahrenheit."""
    return [
        HourlyValue(time=time, value=round(celsius * 9 / 5 + 32, 1))
        for time, celsius in _grid_hours(grid, "temperature")
    ]


def parse_grid_percent(grid: object, name: str) -> list[HourlyValue]:
    """Each hour of a percentage series ("skyCover", "probabilityOfThunder")."""
    return [
        HourlyValue(time=time, value=max(0.0, min(100.0, value)))
        for time, value in _grid_hours(grid, name)
    ]


def parse_hourly_wind(periods: list[dict[str, Any]]) -> list[HourlyWind]:
    """Each hour's wind from NWS's hourly forecast ("10 mph", or the top
    of "5 to 10 mph"), in knots. Hours without a readable speed are left
    out."""
    out: list[HourlyWind] = []
    for period in periods:
        match = _GRIDPOINT_WIND_SPEED_RE.search(str(period.get("windSpeed") or ""))
        start = period.get("startTime")
        if not match or not start:
            continue
        try:
            moment = datetime.fromisoformat(str(start))
        except ValueError:
            continue
        top = float(match.group(2) or match.group(1))
        out.append(
            HourlyWind(
                time=moment,
                speed_kt=round(top * _MPH_TO_KNOTS, 1),
                direction=str(period.get("windDirection") or "") or None,
            )
        )
    return out


class GridpointWindForecast(BaseModel):
    """Wind-only forecast for the land grid point nearest a coordinate —
    no wave data, since it's a land forecast. `None` fields mean the
    source didn't report that quantity, not that it was zero.
    """

    wind_low_kt: float | None = None
    wind_high_kt: float | None = None
    wind_direction: str | None = None


class WeatherAlert(BaseModel):
    event: str
    severity: str
    headline: str
    description: str
    # When the alert ends (`ends`, else `expires`); shown as "until 1:29 PM".
    expires: datetime | None = None


def todays_periods(periods: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The forecast periods that make up the rest of today: the first
    period, plus tonight when the first is still the daytime one. Never
    tomorrow, so a gale due at sunrise doesn't sink tonight's score;
    tomorrow has its own day card."""
    if not periods:
        return []
    first = periods[0]
    if not _is_night_period(str(first.get("name") or "")) and len(periods) > 1:
        second = periods[1]
        if _is_night_period(str(second.get("name") or "")):
            return [first, second]
    return [first]


def parse_marine_zone_conditions(
    periods: list[dict[str, Any]], places: tuple[str, ...] = ()
) -> MarineZoneConditions:
    """Extract wind and wave ranges from NWS marine forecast periods.

    Reads the rest of today's periods (`todays_periods`) and regex-parses
    wind speed (kt), wind direction, and sea height (ft) from each
    period's `detailedForecast` text.
    """
    wind_ranges: list[tuple[float, float]] = []
    wave_ranges: list[tuple[float, float]] = []
    wind_directions: list[str] = []
    local_wind: LocalWind | None = None

    for period in todays_periods(periods):
        text, note = _for_spot(str(period.get("detailedForecast") or ""), places)
        local_wind = local_wind or note

        dir_match = _WIND_DIR_RE.search(text)
        if dir_match:
            raw = dir_match.group(1)
            wind_directions.append(_DIR_MAP.get(raw.lower(), raw.upper()))

        if (wind := _wind_range(text)) is not None:
            wind_ranges.append(wind)

        if (seas := _sea_range(text)) is not None:
            wave_ranges.append(seas)

    conditions = MarineZoneConditions(
        wind_direction=wind_directions[0] if wind_directions else None,
        local_wind=local_wind,
    )
    if wind_ranges:
        conditions.wind_low_kt = min(w[0] for w in wind_ranges)
        conditions.wind_high_kt = max(w[1] for w in wind_ranges)
    if wave_ranges:
        conditions.wave_low_ft = min(s[0] for s in wave_ranges)
        conditions.wave_high_ft = max(s[1] for s in wave_ranges)
    conditions.days = parse_marine_zone_days(periods, places)
    conditions.periods = parse_marine_periods(periods, places=places)
    conditions.swell = parse_wave_detail(
        next(
            (
                str(p.get("detailedForecast") or "")
                for p in periods
                if "wave detail" in str(p.get("detailedForecast") or "").lower()
            ),
            "",
        )
    )
    return conditions


_WAVE_DETAIL_RE = re.compile(r"wave detail:\s*(.+?)(?:\.\s|\.$|$)", re.IGNORECASE)
_SWELL_RE = re.compile(
    r"\b([NSEW]{1,3})\s+(\d+(?:\.\d+)?)\s*(?:ft|feet)\s+at\s+(\d+)\s*seconds?",
    re.IGNORECASE,
)


def parse_wave_detail(text: str) -> list[SwellComponent]:
    """The wave trains in a marine period's "Wave Detail: N 3 ft at 4
    seconds and SE 1 ft at 8 seconds." sentence, largest first."""
    match = _WAVE_DETAIL_RE.search(text)
    if not match:
        return []
    # The same train can be named twice ("W 2 ft at 12 seconds, becoming
    # W 4 ft at 12 seconds"): keep its biggest height, once.
    trains: dict[tuple[str, int], SwellComponent] = {}
    for direction, height, period in _SWELL_RE.findall(match.group(1)):
        component = SwellComponent(
            direction=direction.upper(), height_ft=float(height), period_s=int(period)
        )
        key = (component.direction, component.period_s)
        if key not in trains or component.height_ft > trains[key].height_ft:
            trains[key] = component
    return sorted(trains.values(), key=lambda c: c.height_ft, reverse=True)


def _first_and_last(
    groups: list[tuple[float, float]],
) -> tuple[tuple[float, float] | None, tuple[float, float] | None]:
    if not groups:
        return None, None
    return groups[0], groups[-1]


def parse_marine_periods(
    periods: list[dict[str, Any]], count: int = 4, places: tuple[str, ...] = ()
) -> list[MarinePeriod]:
    """The first *count* marine periods, each with the wind and seas it
    starts and ends with (the first and last ranges its text names)."""
    out: list[MarinePeriod] = []
    for period in periods[:count]:
        text, note = _for_spot(str(period.get("detailedForecast") or ""), places)
        winds = [
            (0.0 if under or or_less else float(low), float(high or low))
            for under, low, high, or_less in _WIND_SPEED_RE.findall(
                _GUSTS_RE.sub("", text)
            )
        ]
        sentence = _SEAS_SENTENCE_RE.search(_WAVE_DETAIL_STRIP_RE.sub("", text))
        seas = [
            (float(low), float(high or low))
            for low, high in (
                _HEIGHT_RE.findall(_OCCASIONAL_SEAS_RE.sub("", sentence.group(0)))
                if sentence
                else []
            )
        ]
        if not seas and (bay := _bay_state_range(text)) is not None:
            seas = [bay]
        direction = None
        if match := _WIND_DIR_RE.search(text):
            direction = _DIR_MAP.get(match.group(1).lower(), match.group(1).upper())
        wind_start, wind_end = _first_and_last(winds)
        seas_start, seas_end = _first_and_last(seas)
        out.append(
            MarinePeriod(
                name=str(period.get("name") or ""),
                wind_direction=direction,
                wind_start_kt=wind_start,
                wind_end_kt=wind_end,
                seas_start_ft=seas_start,
                seas_end_ft=seas_end,
                local_wind=note,
            )
        )
    return out


def _is_night_period(name: str) -> bool:
    """ "Tonight", "Wed Night", "Overnight"; never "Wed and Wed Night", a
    whole day the NWS rolls into one period further out."""
    low = name.lower()
    return ("night" in low) and " and " not in low


def parse_marine_zone_days(
    periods: list[dict[str, Any]], places: tuple[str, ...] = ()
) -> list[MarineDay]:
    """Group marine forecast periods into calendar days. NWS names periods
    "Rest Of Today", "Tonight", "Wed", "Wed Night", ...: every period after
    the first that isn't a night period starts a new day. Each day's wind
    and seas span all of its periods (same regexes as
    `parse_marine_zone_conditions`); direction is the first one named."""
    grouped: list[tuple[str, list[str]]] = []
    for index, period in enumerate(periods):
        name = str(period.get("name") or "")
        text, _ = _for_spot(str(period.get("detailedForecast") or ""), places)
        if index == 0 or not _is_night_period(name):
            # "Wed and Wed Night" is one day: "Wed".
            grouped.append(
                (re.split(r"\s+and\s+", name, flags=re.IGNORECASE)[0], [text])
            )
        else:
            grouped[-1][1].append(text)

    days: list[MarineDay] = []
    for label, texts in grouped:
        day = MarineDay(label=label)
        winds: list[tuple[float, float]] = []
        seas: list[tuple[float, float]] = []
        trains: list[SwellComponent] = []
        for text in texts:
            if day.wind_direction is None and (match := _WIND_DIR_RE.search(text)):
                raw = match.group(1)
                day.wind_direction = _DIR_MAP.get(raw.lower(), raw.upper())
            if (wind := _wind_range(text)) is not None:
                winds.append(wind)
            if (sea := _sea_range(text)) is not None:
                seas.append(sea)
            trains.extend(parse_wave_detail(text))
        # Each train once (by direction and period), at its biggest.
        biggest: dict[tuple[str, int], SwellComponent] = {}
        for train in trains:
            key = (train.direction, train.period_s)
            if key not in biggest or train.height_ft > biggest[key].height_ft:
                biggest[key] = train
        day.swell = sorted(biggest.values(), key=lambda c: c.height_ft, reverse=True)
        if winds:
            day.wind_low_kt = min(w[0] for w in winds)
            day.wind_high_kt = max(w[1] for w in winds)
        if seas:
            day.wave_low_ft = min(w[0] for w in seas)
            day.wave_high_ft = max(w[1] for w in seas)
        days.append(day)
    return days


def parse_gridpoint_wind(periods: list[dict[str, Any]]) -> GridpointWindForecast:
    """Extract wind speed/direction from a standard NWS grid forecast's
    periods for the rest of today (`todays_periods`). Unlike `parse_marine_zone_conditions`'s free-text
    regex parsing, the gridpoint API returns `windSpeed` ("10 mph" or "5
    to 10 mph") and `windDirection` (already abbreviated, e.g. "SW") as
    separate structured fields — no direction-text regex or `_DIR_MAP`
    lookup needed. Ported verbatim in behavior from the legacy
    `services/nws.py:_try_nws_gridpoint`, including the direction choice
    (first period's, not marine-zone's "first direction mentioned
    anywhere in 3 periods" — the legacy functions differ here too).
    """
    wind_ranges: list[tuple[float, float]] = []
    wind_dirs: list[str] = []

    for period in todays_periods(periods):
        speed_match = _GRIDPOINT_WIND_SPEED_RE.search(period.get("windSpeed", "") or "")
        if speed_match:
            low = float(speed_match.group(1)) * _MPH_TO_KNOTS
            high = (
                float(speed_match.group(2)) * _MPH_TO_KNOTS
                if speed_match.group(2)
                else low
            )
            wind_ranges.append((round(low, 1), round(high, 1)))

        direction = period.get("windDirection", "")
        if direction:
            wind_dirs.append(direction)

    conditions = GridpointWindForecast(
        wind_direction=wind_dirs[0] if wind_dirs else None
    )
    if wind_ranges:
        conditions.wind_low_kt = min(w[0] for w in wind_ranges)
        conditions.wind_high_kt = max(w[1] for w in wind_ranges)
    return conditions


def _parse_alerts(payload: dict[str, Any], limit: int) -> list[WeatherAlert]:
    """Parse NWS active-alerts JSON, handling both response shapes the API
    can return depending on the `Accept` header: GeoJSON (`features`, with
    alert fields nested under `properties`) and JSON-LD (`@graph`, with
    alert fields at the top level). Descriptions are truncated to 300
    characters, matching the legacy behavior.
    """
    raw = payload.get("features", []) or payload.get("@graph", [])
    alerts: list[WeatherAlert] = []
    for item in raw:
        if len(alerts) >= limit:
            break
        fields = item.get("properties", item)
        event = fields.get("event", "")
        if not event or not _is_real_alert(fields):
            continue
        alerts.append(
            WeatherAlert(
                event=event,
                severity=fields.get("severity", ""),
                headline=fields.get("headline", ""),
                description=(fields.get("description", "") or "")[:300],
                expires=_alert_time(fields.get("ends") or fields.get("expires")),
            )
        )
    return alerts


def _is_real_alert(fields: dict[str, Any]) -> bool:
    """NWS sends test messages and cancellations through the same active
    feed (a live "TEST Tsunami Warning" showed up on a forecast). Only an
    in-force, real alert is kept: `status` "Actual" (when present), not a
    cancellation, and no "TEST" headline."""
    status = str(fields.get("status") or "Actual")
    message_type = str(fields.get("messageType") or "Alert")
    headline = str(fields.get("headline") or "")
    return (
        status.lower() == "actual"
        and message_type.lower() != "cancel"
        and not headline.upper().startswith("TEST")
    )


def _alert_time(value: object) -> datetime | None:
    try:
        return datetime.fromisoformat(str(value)) if value else None
    except ValueError:
        return None


def _field(payload: object, name: str, source: str) -> Any:
    """Read *name* from an NWS response in either shape it can come in.

    `_NWS_HEADERS` asks for JSON-LD (`application/ld+json`), where fields
    sit at the top level (`{"periods": [...]}`); GeoJSON nests them under
    `properties`. The parsers here originally read only the GeoJSON shape,
    so every live JSON-LD response raised `KeyError`, which no caller
    caught -- a 500 for the whole forecast. Missing either way is now a
    `ProviderParseError`, which callers already degrade on.
    """
    if isinstance(payload, dict):
        body = payload.get("properties", payload)
        if isinstance(body, dict) and name in body:
            return body[name]
    raise ProviderParseError(f"NWS response from {source} has no '{name}'")


# Marine zones whose /zones/forecast endpoint doesn't answer (most of
# Alaska's zones 404 there) are still in a Coastal Waters Forecast text
# bulletin. Alaska's are AJK (Juneau: Southeast inside waters, PKZ0xx),
# YAK (Yakutat: PKZ053), AEG (the Gulf's outer coast, PKZ6xx: Sitka,
# Ketchikan's outside waters) and AER/ALU (Anchorage east/west: the rest).
_CWF_LOCATIONS: dict[str, tuple[str, ...]] = {
    "PKZ": ("AER", "ALU", "AJK", "AEG", "YAK")
}


def _cwf_issuers(zone: str) -> tuple[str, ...]:
    """The CWF issuing locations to look in for *zone*, likeliest first,
    so one zone costs one or two bulletins rather than all five."""
    issuers = _CWF_LOCATIONS.get(zone[:3], ())
    number = zone[3:]
    if zone[:3] == "PKZ" and number.isdigit():
        first = {"0": ("AJK", "YAK"), "6": ("AEG",)}.get(number[0], ("AER", "ALU"))
        return (*first, *(i for i in issuers if i not in first))
    return issuers


_UGC_TIME = re.compile(r"^\d{6}$")
_CWF_PERIOD = re.compile(
    r"^\.([A-Z][A-Z ]*?)\.\.\.(.*?)(?=^\.[A-Z]|\Z)", re.MULTILINE | re.DOTALL
)


def _ugc_zones(header: str) -> set[str]:
    """Zone ids in a bulletin section's UGC header: "PKZ740-741>743-281200-"
    -> {PKZ740, PKZ741, PKZ742, PKZ743}."""
    zones: set[str] = set()
    prefix = ""
    for token in header.replace("\n", "").split("-"):
        token = token.strip()
        if not token or _UGC_TIME.match(token):
            continue
        if token[:3].isalpha():
            prefix, token = token[:3], token[3:]
        if not prefix:
            continue
        low, _, high = token.partition(">")
        if low.isdigit() and (not high or high.isdigit()):
            for number in range(int(low), int(high or low) + 1):
                zones.add(f"{prefix}{number:03d}")
    return zones


_WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _days_through(name: str) -> list[str]:
    """ "Wed Through Fri" -> ["Wed", "Thu", "Fri"]; any other name as is."""
    first, sep, last = name.partition(" Through ")
    start, end = first[:3], last[:3]
    if not sep or start not in _WEEKDAYS or end not in _WEEKDAYS:
        return [name]
    days = [start]
    index = _WEEKDAYS.index(start)
    while _WEEKDAYS[index] != end and len(days) < 7:
        index = (index + 1) % 7
        days.append(_WEEKDAYS[index])
    return days


def parse_cwf_zone_periods(text: str, zone: str) -> list[dict[str, Any]]:
    """*zone*'s forecast periods from a Coastal Waters Forecast bulletin, in
    the shape the zone endpoint returns ({"name", "detailedForecast"}), so
    `parse_marine_zone_conditions` reads both the same way. "SAT NIGHT"
    becomes "Sat Night"; "SUN AND SUN NIGHT" starts a day ("Sun"). Empty
    when the bulletin has no section for *zone*."""
    for section in text.split("$$"):
        lines = section.strip().splitlines()
        # The UGC header starts at the first zone code ("PKZ740-...", after
        # the bulletin's own title lines in the first section) and runs to
        # the line ending in a 6-digit expiry time ("...-281200-").
        start = next(
            (
                i
                for i, line in enumerate(lines)
                if re.match(r"^[A-Z]{2}Z\d{3}[->]", line)
            ),
            None,
        )
        if start is None:
            continue
        header: list[str] = []
        for line in lines[start:]:
            header.append(line)
            if re.search(r"\d{6}-\s*$", line):
                break
        if zone not in _ugc_zones(" ".join(header)):
            continue
        periods: list[dict[str, Any]] = []
        for match in _CWF_PERIOD.finditer(section):
            name = match.group(1).strip().title()
            if " And " in name:  # "Sun And Sun Night": one day
                name = name.split(" And ")[0]
            detail = " ".join(match.group(2).split())
            # "Wed Through Fri": the same forecast for each of those days.
            periods.extend(
                {"name": day, "detailedForecast": detail} for day in _days_through(name)
            )
        return periods
    return []


async def _cwf_periods(client: BoundedHTTPClient, zone: str) -> list[dict[str, Any]]:
    for location in _cwf_issuers(zone):
        listing: Any = await client.get_json(
            f"https://api.weather.gov/products/types/CWF/locations/{location}",
            headers=_NWS_HEADERS,
        )
        graph = listing.get("@graph") or []
        if not graph:
            continue
        product: Any = await client.get_json(
            f"https://api.weather.gov/products/{graph[0]['id']}", headers=_NWS_HEADERS
        )
        periods = parse_cwf_zone_periods(str(product.get("productText") or ""), zone)
        if periods:
            return periods
    return []


async def fetch_marine_zone_conditions(
    client: BoundedHTTPClient,
    zone: str = NWS_MARINE_ZONE_DEFAULT,
    places: tuple[str, ...] = (),
) -> MarineZoneConditions:
    """Fetch and parse the NWS marine zone forecast. Raises a
    `ProviderError` subclass on failure — marine conditions are
    decision-relevant, so callers must see the failure rather than get a
    silently empty result (unlike alerts, see `fetch_point_alerts`).

    Falls back to the office's Coastal Waters Forecast text for zones
    the forecast endpoint doesn't serve (`_CWF_LOCATIONS`).
    """
    url = f"https://api.weather.gov/zones/forecast/{zone}/forecast"
    try:
        data = await client.get_json(url, headers=_NWS_HEADERS)
        periods = _field(data, "periods", url)
    except ProviderError:
        if zone[:3] not in _CWF_LOCATIONS:
            raise
        try:
            periods = await _cwf_periods(client, zone)
        except ProviderError:
            periods = []
        if not periods:
            raise
    return parse_marine_zone_conditions(periods, places)


async def fetch_gridpoint_wind(
    client: BoundedHTTPClient, lat: float, lng: float
) -> GridpointWindForecast | None:
    """Fetch the standard NWS forecast for the grid point nearest
    (lat, lng) and extract wind speed/direction only. A last-resort wind
    fallback (see the module docstring) — degrades to `None` on any
    failure rather than raising, unlike `fetch_marine_zone_conditions`.
    """
    try:
        points = await client.get_json(
            f"https://api.weather.gov/points/{lat},{lng}", headers=_NWS_HEADERS
        )
        forecast_url = _field(points, "forecast", "points")
        forecast = await client.get_json(forecast_url, headers=_NWS_HEADERS)
        periods = _field(forecast, "periods", forecast_url)
    except ProviderError:
        logger.warning("NWS gridpoint wind forecast unavailable", exc_info=True)
        return None
    return parse_gridpoint_wind(periods)


# Sky category from NWS's shortForecast text, most severe match first.
_SKY_KEYWORDS: list[tuple[str, tuple[str, ...]]] = [
    ("storm", ("thunder", "tstorm", "t-storm")),
    ("snow", ("snow", "sleet", "ice", "freezing")),
    ("rain", ("rain", "shower", "drizzle")),
    ("fog", ("fog", "haze", "smoke")),
    ("cloudy", ("mostly cloudy", "cloudy", "overcast")),
    ("partly", ("partly", "mostly sunny", "mostly clear")),
    ("clear", ("sunny", "clear", "fair")),
    ("wind", ("breezy", "windy")),
]


def sky_category(short_forecast: str) -> str:
    text = short_forecast.lower()
    for category, keywords in _SKY_KEYWORDS:
        if any(keyword in text for keyword in keywords):
            return category
    return "unknown"


def _precip(period: dict[str, Any]) -> int | None:
    value = (period.get("probabilityOfPrecipitation") or {}).get("value")
    return int(value) if isinstance(value, (int, float)) else None


def parse_point_weather(periods: list[dict[str, Any]]) -> PointWeather:
    """The current period plus one entry per calendar day (by each
    period's own start date), from a standard NWS gridpoint forecast."""
    weather = PointWeather()
    if not periods:
        return weather
    first = periods[0]
    weather.now = WeatherNow(
        name=str(first.get("name") or ""),
        temperature_f=first.get("temperature"),
        short_forecast=str(first.get("shortForecast") or ""),
        sky=sky_category(str(first.get("shortForecast") or "")),
        precip_pct=_precip(first),
        is_daytime=bool(first.get("isDaytime", True)),
    )
    by_date: dict[date, WeatherDay] = {}
    for period in periods:
        try:
            start = datetime.fromisoformat(str(period.get("startTime")))
        except ValueError:
            continue
        day = by_date.setdefault(start.date(), WeatherDay(date=start.date()))
        text = str(period.get("shortForecast") or "")
        temp = period.get("temperature")
        if period.get("isDaytime"):
            day.high_f = temp
            day.short_forecast, day.sky = text, sky_category(text)
        else:
            day.low_f = temp
            if not day.short_forecast:
                day.short_forecast, day.sky = text, sky_category(text)
        chance = _precip(period)
        if chance is not None:
            day.precip_pct = max(day.precip_pct or 0, chance)
    weather.days = sorted(by_date.values(), key=lambda day: day.date)
    return weather


def _items(payload: object) -> list[dict[str, Any]]:
    """A collection's members in either NWS response shape."""
    if not isinstance(payload, dict):
        return []
    raw = payload.get("@graph") or payload.get("features") or []
    return [item.get("properties", item) for item in raw if isinstance(item, dict)]


def parse_barometer(
    observations: list[dict[str, Any]], station_id: str, station_name: str
) -> Barometer | None:
    """Build the barometer from a station's observations (any order):
    the latest pressure, its change from about 3 hours earlier, and the
    last 24 hours sampled to one reading per hour. Pressures arrive in
    pascals; NWS leaves `value` null for a missing reading."""
    readings: list[tuple[datetime, float]] = []
    for item in observations:
        value = (item.get("barometricPressure") or {}).get("value")
        if not isinstance(value, (int, float)):
            value = (item.get("seaLevelPressure") or {}).get("value")
        try:
            moment = datetime.fromisoformat(str(item.get("timestamp")))
        except ValueError:
            continue
        if isinstance(value, (int, float)):
            readings.append((moment, round(value / 100, 1)))
    if not readings:
        return None
    readings.sort()
    latest_at, latest_mb = readings[-1]
    earlier = [r for r in readings if r[0] <= latest_at - timedelta(hours=3)]
    change = round(latest_mb - earlier[-1][1], 1) if earlier else None
    if change is None or abs(change) < 1.0:
        trend = "steady"
    else:
        trend = ("rising" if change > 0 else "falling") + (
            " rapidly" if abs(change) >= 3.0 else ""
        )
    hourly: dict[datetime, tuple[datetime, float]] = {}
    for moment, mb in readings:
        if moment >= latest_at - timedelta(hours=24):
            hourly[moment.replace(minute=0, second=0, microsecond=0)] = (moment, mb)
    return Barometer(
        station_id=station_id,
        station_name=station_name,
        latest_mb=latest_mb,
        latest_at=latest_at,
        change_3h_mb=change,
        trend=trend,
        history=[PressurePoint(time=t, mb=mb) for t, mb in sorted(hourly.values())],
    )


def parse_station_temp(
    observations: list[dict[str, Any]], station_name: str
) -> StationTemp | None:
    """The newest measured air temperature among a station's observations
    (any order, in Celsius); missing and rejected ("X") readings skipped."""
    latest: StationTemp | None = None
    for item in observations:
        reading = item.get("temperature") or {}
        value = reading.get("value")
        if not isinstance(value, (int, float)) or reading.get("qualityControl") == "X":
            continue
        try:
            moment = datetime.fromisoformat(str(item.get("timestamp")))
        except ValueError:
            continue
        if latest is None or moment > latest.at:
            latest = StationTemp(
                station_name=station_name,
                value_f=round(value * 9 / 5 + 32, 1),
                at=moment,
            )
    return latest


async def _fetch_station(
    client: BoundedHTTPClient, stations_url: str
) -> tuple[Barometer | None, StationTemp | None]:
    """The nearest observation station's pressure and air temperature."""
    try:
        stations = _items(await client.get_json(stations_url, headers=_NWS_HEADERS))
        if not stations:
            return None, None
        station = stations[0]
        station_id = str(station.get("stationIdentifier") or "")
        observations = _items(
            await client.get_json(
                f"https://api.weather.gov/stations/{station_id}/observations?limit=150",
                headers=_NWS_HEADERS,
            )
        )
        name = str(station.get("name") or station_id)
        return (
            parse_barometer(observations, station_id, name),
            parse_station_temp(observations, name),
        )
    except Exception:  # enrichment only
        logger.warning("NWS station observations unavailable", exc_info=True)
        return None, None


async def _fetch_surf_zone(
    client: BoundedHTTPClient, points: object, names: list[str]
) -> SurfZoneForecast | None:
    try:
        office = str(_field(points, "cwa", "points"))
        zone = str(_field(points, "forecastZone", "points")).rsplit("/", 1)[-1]
        return await fetch_surf_zone(client, _NWS_HEADERS, office, zone, names)
    except Exception:  # enrichment only; many offices issue none
        logger.info("NWS surf zone forecast unavailable", exc_info=True)
        return None


async def fetch_point_weather(
    client: BoundedHTTPClient,
    lat: float,
    lng: float,
    names: list[str] | None = None,
) -> PointWeather | None:
    """The standard NWS forecast for the land grid point nearest
    (lat, lng): air temperature, sky and rain chance, plus the barometer
    at the nearest observation station. Enrichment only: degrades to
    `None` (or no barometer) on any failure."""
    key = (round(lat, 2), round(lng, 2))
    if key in _LAND_POINT:
        land = _LAND_POINT[key]
        if land is None:
            return None
        rings: list[list[tuple[float, float]]] = [[land]]
    else:
        # Over water NWS has no point forecast ("Marine Forecast Not
        # Supported"): the nearest land around a bay or sound pin, a ring
        # at a time.
        rings = [[(lat, lng)], *(_ring(lat, lng, m) for m in _LAND_PROBE_MILES)]
    for ring in rings:
        results = await asyncio.gather(
            *(_point_weather_at(client, a, b, names) for a, b in ring),
            return_exceptions=True,
        )
        for spot, result in zip(ring, results, strict=True):
            if isinstance(result, PointWeather):
                _remember_land(key, spot)
                return result
        water = all(
            isinstance(r, ProviderHTTPStatusError) and r.status_code == 404
            for r in results
        )
        if not water:
            # Not just water: NWS is down or erroring; try again next time.
            logger.warning("NWS point weather forecast unavailable: %s", results[0])
            return None
    _remember_land(key, None)
    return None


def _remember_land(key: tuple[float, float], land: tuple[float, float] | None) -> None:
    if len(_LAND_POINT) >= 4096:
        _LAND_POINT.clear()
    _LAND_POINT[key] = land


_LAND_PROBE_MILES = (2.0, 5.0, 10.0)
_LAND_POINT: dict[tuple[float, float], tuple[float, float] | None] = {}


def _ring(lat: float, lng: float, miles: float) -> list[tuple[float, float]]:
    return [
        (
            lat + miles / 69.0 * math.cos(math.radians(bearing)),
            lng
            + miles
            / (69.0 * math.cos(math.radians(lat)))
            * math.sin(math.radians(bearing)),
        )
        for bearing in range(0, 360, 45)
    ]


async def _point_weather_at(
    client: BoundedHTTPClient, lat: float, lng: float, names: list[str] | None
) -> PointWeather:
    points = await client.get_json(
        f"https://api.weather.gov/points/{lat:.4f},{lng:.4f}", headers=_NWS_HEADERS
    )
    forecast_url = _field(points, "forecast", "points")
    stations_url = _field(points, "observationStations", "points")
    forecast, (barometer, observed), surf_zone, hourly, grid = await asyncio.gather(
        client.get_json(forecast_url, headers=_NWS_HEADERS),
        _fetch_station(client, str(stations_url)),
        _fetch_surf_zone(client, points, names or []),
        _fetch_hourly_wind(client, points),
        _fetch_grid(client, points),
    )
    weather = parse_point_weather(_field(forecast, "periods", forecast_url))
    weather.barometer = barometer
    weather.observed_temp = observed
    weather.surf_zone = surf_zone
    weather.hourly_wind = hourly
    if grid is not None:
        weather.hourly_visibility = parse_visibility(grid)
        weather.hourly_sky_cover = parse_grid_percent(grid, "skyCover")
        weather.hourly_thunder = parse_grid_percent(grid, "probabilityOfThunder")
        (
            weather.hourly_gust_kt,
            weather.hourly_wave_ft,
            weather.hourly_rain_mm,
        ) = parse_grid_extras(grid)
        weather.hourly_rain_pct = parse_grid_percent(grid, "probabilityOfPrecipitation")
        weather.hourly_temp_f = parse_grid_temperature(grid)
        now = datetime.now(UTC)
        weather.air_temps = [
            entry
            for entry in weather.hourly_temp_f
            if now - timedelta(hours=1) < entry.time < now + timedelta(hours=24)
        ]
        weather.hourly_wind_dir = [
            HourlyValue(time=time, value=degrees % 360)
            for time, degrees in _grid_hours(grid, "windDirection")
        ]
    return weather


async def _fetch_grid(client: BoundedHTTPClient, points: object) -> object | None:
    """The grid forecast (visibility, sky cover, thunder chance); enrichment
    only, so None on any failure."""
    try:
        url = _field(points, "forecastGridData", "points")
        return await client.get_json(str(url), headers=_NWS_HEADERS)
    except Exception:
        logger.warning("NWS grid forecast unavailable", exc_info=True)
        return None


async def _fetch_hourly_wind(
    client: BoundedHTTPClient, points: object
) -> list[HourlyWind]:
    """The hourly forecast's wind; enrichment only, so [] on any failure."""
    try:
        url = _field(points, "forecastHourly", "points")
        hourly = await client.get_json(str(url), headers=_NWS_HEADERS)
        return parse_hourly_wind(_field(hourly, "periods", str(url)))
    except Exception:
        logger.warning("NWS hourly forecast unavailable", exc_info=True)
        return []


async def fetch_point_alerts(
    client: BoundedHTTPClient, lat: float, lng: float, limit: int = 5
) -> list[WeatherAlert]:
    """Fetch active weather alerts for a lat/lng. Alerts are non-critical
    enrichment, so failures are logged and swallowed to an empty list —
    matching the legacy `fetch_weather_alerts`'s resilience choice —
    rather than failing the whole forecast.
    """
    url = f"https://api.weather.gov/alerts/active?point={lat},{lng}"
    try:
        data = await client.get_json(url, headers=_NWS_HEADERS)
    except ProviderError:
        logger.warning("NWS point alerts unavailable", exc_info=True)
        return []
    return _parse_alerts(data, limit)  # type: ignore[arg-type]


async def fetch_state_alerts(
    client: BoundedHTTPClient, state_code: str, limit: int = 10
) -> list[WeatherAlert]:
    """Fetch active alerts for an entire state. Same non-critical
    resilience posture as `fetch_point_alerts`.
    """
    if not state_code:
        return []
    url = f"https://api.weather.gov/alerts/active?area={state_code.upper()}"
    try:
        data = await client.get_json(url, headers=_NWS_HEADERS)
    except ProviderError:
        logger.warning("NWS state alerts unavailable", exc_info=True)
        return []
    return _parse_alerts(data, limit)  # type: ignore[arg-type]


# --- marine zone lookup for a point -------------------------------------

_OFFSHORE_ZONE = re.compile(
    r"(from|out) (10|20) to|10 to 60|20 to 60|beyond|offshore|60 nm", re.IGNORECASE
)
_INNER_ZONE = re.compile(
    r"\b(bay|harbor|sound|channel|bar|lake|river|lagoon|laguna|intra ?coastal)\b",
    re.IGNORECASE,
)
_ZONE_PROBE_MILES = (2.0, 5.0, 9.0)


_ZONE_NAMES: dict[str, str] = {}


def is_inner_zone(zone: str) -> bool | None:
    """Whether a zone `find_marine_zone` returned is a bay, sound, harbor or
    river zone (None if its name wasn't seen)."""
    name = _ZONE_NAMES.get(zone)
    if name is None:
        return None
    return bool(_INNER_ZONE.search(name)) and "coastal" not in name.lower()


def pick_marine_zone(candidates: dict[str, tuple[str, float]]) -> str | None:
    """The zone to forecast a coastal point from, among `{id: (name,
    miles from the point)}`. A zone that contains the point itself (0 mi)
    wins unless it's an offshore (10–60 nm) zone; otherwise prefer the
    nearshore open-coast zone over bays and harbors and offshore zones,
    then the nearest."""

    def offshore(name: str) -> bool:
        return bool(_OFFSHORE_ZONE.search(name))

    def inner(name: str) -> bool:
        return bool(_INNER_ZONE.search(name)) and "coastal" not in name.lower()

    containing = [
        zone
        for zone, (name, miles) in candidates.items()
        if miles == 0 and not offshore(name)
    ]
    if containing:
        return containing[0]
    ranked = sorted(
        candidates.items(),
        key=lambda item: (offshore(item[1][0]), inner(item[1][0]), item[1][1]),
    )
    return ranked[0][0] if ranked else None


async def _zones_at_point(
    client: BoundedHTTPClient, lat: float, lng: float
) -> list[tuple[str, str]]:
    try:
        data: Any = await client.get_json(
            f"https://api.weather.gov/zones?type=marine&point={lat:.4f},{lng:.4f}",
            headers={**_NWS_HEADERS, "Accept": "application/geo+json"},
        )
    except ProviderError:
        return []
    return [
        (str(f["properties"]["id"]), str(f["properties"].get("name", "")))
        for f in data.get("features", [])
        if isinstance(f, dict) and isinstance(f.get("properties"), dict)
    ]


async def find_point_state(
    client: BoundedHTTPClient, lat: float, lng: float
) -> str | None:
    """The state whose county contains (lat, lng), from NWS's county
    zones: the real line, where the nearest tide station can be across it
    (Seaford, Delaware's nearest station is in Maryland). None out on open
    water, where no county covers the point. Raises `ProviderError` when
    NWS can't be reached (so callers don't cache a blip as "no state")."""
    data: Any = await client.get_json(
        f"https://api.weather.gov/zones?type=county&point={lat:.4f},{lng:.4f}",
        headers={**_NWS_HEADERS, "Accept": "application/geo+json"},
    )
    for feature in data.get("features", []) if isinstance(data, dict) else []:
        props = feature.get("properties") if isinstance(feature, dict) else None
        state = props.get("state") if isinstance(props, dict) else None
        if isinstance(state, str) and len(state) == 2 and state.isalpha():
            return state.upper()
    return None


async def find_marine_zone(
    client: BoundedHTTPClient, lat: float, lng: float
) -> str | None:
    """The NWS marine zone for a coastal point: zones at the point and on
    rings around it (a beach point is often just on land), picked by
    `pick_marine_zone`. None if NWS has none nearby or can't be reached."""
    found: dict[str, tuple[str, float]] = {}
    for zone, name in await _zones_at_point(client, lat, lng):
        found[zone] = (name, 0.0)
    for miles in _ZONE_PROBE_MILES:
        points = [
            (
                lat + miles / 69.0 * math.cos(math.radians(bearing)),
                lng
                + miles
                / (69.0 * math.cos(math.radians(lat)))
                * math.sin(math.radians(bearing)),
            )
            for bearing in range(0, 360, 45)
        ]
        rings = await asyncio.gather(
            *(_zones_at_point(client, a, b) for a, b in points)
        )
        for ring in rings:
            for zone, name in ring:
                if zone not in found or miles < found[zone][1]:
                    found[zone] = (name, miles)
        if found:
            pick = await _pick_forecast_zone(client, found)
            if pick:
                return pick
    return None


_ZONE_HAS_FORECAST: dict[str, bool] = {}


async def _zone_has_forecast(client: BoundedHTTPClient, zone: str) -> bool:
    """Whether NWS issues a forecast for *zone*: some zones have none at
    all (Humboldt Bay, PZZ415). CWF-covered zones count; a failure other
    than a 404 counts too (a blip shouldn't drop a real zone)."""
    if zone in _ZONE_HAS_FORECAST:
        return _ZONE_HAS_FORECAST[zone]
    if zone[:3] in _CWF_LOCATIONS:
        return True
    try:
        data: Any = await client.get_json(
            f"https://api.weather.gov/zones/forecast/{zone}/forecast",
            headers=_NWS_HEADERS,
        )
    except ProviderHTTPStatusError as exc:
        if exc.status_code != 404:
            return True
        has = False
    except ProviderError:
        return True
    else:
        has = bool(isinstance(data, dict) and data.get("periods"))
    if len(_ZONE_HAS_FORECAST) >= 4096:
        _ZONE_HAS_FORECAST.clear()
    _ZONE_HAS_FORECAST[zone] = has
    return has


async def _pick_forecast_zone(
    client: BoundedHTTPClient, found: dict[str, tuple[str, float]]
) -> str | None:
    """`pick_marine_zone`'s choice, passing over zones with no forecast."""
    for zone_id, (name, _miles) in found.items():
        if len(_ZONE_NAMES) >= 4096:
            _ZONE_NAMES.clear()
        _ZONE_NAMES[zone_id] = name
    candidates = dict(found)
    while candidates:
        zone = pick_marine_zone(candidates)
        if zone is None:
            return None
        if await _zone_has_forecast(client, zone):
            return zone
        del candidates[zone]
    return None
