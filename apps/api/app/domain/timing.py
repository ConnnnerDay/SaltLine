"""Hourly fish-activity outlook (sprint 34's remaining "timing" scope).

Ports the core of the legacy `domain/forecast.py:build_activity_timeline`
-- a 24-hour, one-value-per-hour activity estimate combining solunar
periods, tide changes, dawn/dusk, and wind conditions. Per
docs/R1_RECONCILIATION_AUDIT.md, this is an adapt, not a verbatim
carry-over: inputs come from this recovery's own typed providers
(`app.providers.astronomy`'s `SunTimes`/`SolunarTimes`, the tide
predictions `app.domain.assembly` already fetches for sprint 34's
`ForecastTides`, and the wind range that module has already reconciled
from NWS/NDBC/the wind fallback chain) instead of parsing legacy's
pre-formatted strings ("10-15 mph", "6:12 AM / 7:45 PM") back apart.

`app.domain.models.ForecastEnvelope.hourly_outlook` is the field this
module designs, per sprint 11's domain-models docstring naming sprints
21/22/34/35 as the respective owners of `conditions`/`tides`/
`hourly_outlook`/`recommendations`.

The 24 hours cover the *calendar day containing `now`*, in the
location's own timezone -- a fixed midnight-to-midnight day, not a
rolling 24-hour window starting at `now` -- matching the legacy
function's behavior (its `now_hour` parameter only ever highlighted
"now" within that same fixed day; it didn't change the window).

Deliberately not ported, each requiring an input this recovery hasn't
built yet:

- Barometric-pressure-trend multiplier -- NDBC pressure parsing exists
  (sprint 15) but pressure-*trend* computation is explicitly deferred
  to sprint 35 (see `app.providers.ndbc`'s module docstring); applying
  a trend multiplier here without that data would invent a value, not
  read one.
- `build_best_times`'s labeled 2-3-window summary (a separate legacy
  function, not part of `build_activity_timeline`) -- its bridge/jetty
  and preferred-time/tide-preference boosts need user profile data
  that doesn't exist yet (sprint 36, "Preferences"). Its
  profile-independent subset (dawn/dusk, solunar, high-tide windows)
  is fully derivable from this module's hourly output later without
  another live fetch, so it's left as a follow-up rather than invented
  here or fetched again.

Wind speed thresholds are converted from the legacy function's mph
values to this recovery's canonical kt unit (see
`app.domain.normalize`'s docstring): 25 mph -> ~21.7 kt, 15 mph ->
~13.0 kt (1 kt = 1.15078 mph). The comparison uses the *low* end of the
already-reconciled wind range, matching the legacy function's parse of
the first (lowest) number in a "10-15 mph" string.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from datetime import time as dtime
from enum import Enum
from itertools import pairwise
from zoneinfo import ZoneInfo

from pydantic import BaseModel

from app.domain.scoring import STYLE_PROFILES
from app.infra.timezones import safe_zone
from app.providers.astronomy import SolunarPeriod, SolunarTimes, SunTimes
from app.providers.noaa_coops import TidePrediction

_BASELINE = 15.0

_DAWN_DUSK_RADIUS_H = 1.5
_DAWN_DUSK_MAX_BOOST = 30.0
_DAWN_DUSK_REASON_THRESHOLD = 8.0

_MAJOR_SOLUNAR_BOOST = 35.0
_MAJOR_SOLUNAR_EDGE_BOOST = 15.0
_MINOR_SOLUNAR_BOOST = 20.0
_MINOR_SOLUNAR_EDGE_BOOST = 8.0

_TIDE_RADIUS_H = 2.0
_HIGH_TIDE_BOOST = 20.0
_LOW_TIDE_BOOST = 12.0

_NIGHT_HOURS = (23, 0, 1, 2, 3, 4)
_NIGHT_PENALTY = 0.7

_BRIGHT_MOON_ILLUMINATION_PCT = 70.0
_BRIGHT_MOON_HOURS = (21, 22, 23, 0, 1, 2, 3)
_BRIGHT_MOON_BOOST = 1.25

_KT_PER_MPH = 1 / 1.15078
_WIND_STRONG_KT = 25 * _KT_PER_MPH
_WIND_STRONG_MULT = 0.65
_WIND_MODERATE_KT = 15 * _KT_PER_MPH
_WIND_MODERATE_MULT = 0.82

_TAG_PRIME_THRESHOLD = 75
_TAG_HIGH_THRESHOLD = 50
_TAG_MED_THRESHOLD = 30

_PEAK_MIN_LEVEL = 50


class ActivityTag(str, Enum):
    LOW = "low"
    MED = "med"
    HIGH = "high"
    PRIME = "prime"


class SunEvent(str, Enum):
    SUNRISE = "sunrise"
    SUNSET = "sunset"


class TideEvent(str, Enum):
    HIGH = "high"
    LOW = "low"


class FeedingBand(str, Enum):
    MAJOR = "major"
    MINOR = "minor"


class HourlyActivity(BaseModel):
    """One hour's estimated activity level plus the overlay rails
    (`sun_event`/`tide_event`/`feeding`) the legacy timeline drew
    alongside the bars, aligned to the same hourly column.
    """

    hour: int
    time: datetime
    level: int
    tag: ActivityTag
    is_now: bool
    peak: bool
    reasons: list[str]
    sun_event: SunEvent | None
    tide_event: TideEvent | None
    tide_time: datetime | None
    feeding: FeedingBand | None
    wind_kt: float | None = None
    """The hour's forecast wind (kt), when there's an hour-by-hour
    forecast: personalization keeps a fly or lure caster's window out of
    the windiest hours."""
    visibility_nm: float | None = None
    """The grid forecast's visibility for this hour (fog), when there is one."""
    sky_cover_pct: float | None = None
    """The grid forecast's sky cover for this hour (percent): a sight
    fisher's window looks for bright hours."""
    thunder_pct: float | None = None
    """The grid forecast's chance of thunder in this hour (percent)."""
    gust_kt: float | None = None
    """The grid forecast's gusts this hour (kt)."""
    wave_ft: float | None = None
    """The grid forecast's wave height this hour (ft)."""
    rain_pct: float | None = None
    """The grid forecast's chance of rain this hour (percent)."""


class StyleHour(BaseModel):
    """One hour as one way of fishing sees it (`HourlyOutlook.styles`)."""

    level: int
    tag: ActivityTag
    peak: bool
    reasons: list[str]


class HourlyOutlook(BaseModel):
    """The sprint-34-designed shape of `ForecastEnvelope.hourly_outlook`
    -- exactly 24 entries, hour 0 (midnight) through hour 23, for the
    calendar day containing the forecast's `now`. `hours` is the surf
    angler's day; `styles` has every way of fishing's own 24 hours (the
    tide, the dark and each hour's wind weigh differently from a bridge
    or a kayak), which personalization swaps in for the angler's style.
    """

    hours: list[HourlyActivity]
    styles: dict[str, list[StyleHour]] = {}


@dataclass(frozen=True)
class HourStyle:
    """How one way of fishing weighs the hours of a day.

    *turn*: share of the boost around high and low tide (the turn, when
    the beach's bar and trough flood or drain). *running*: points at the
    tide's mid-point, when the current runs hardest -- what feeds a
    bridge, jetty or pier, and little use offshore. *incoming*: points
    across the rising tide (water flooding the flats). *night*: the
    multiplier for 11 PM to 4 AM. *bright_moon*: whether a bright moon
    lifts the night hours."""

    turn: float
    running: float
    incoming: float
    night: float
    bright_moon: bool = True
    # The night multiplier covers every dark hour (from an hour after
    # sunset to an hour before sunrise), not just 11 PM to 4 AM: for
    # anyone for whom the dark is a safety matter, not just a slow bite.
    dark: bool = False


HOUR_STYLES: dict[str, HourStyle] = {
    # The original timeline, unchanged.
    "surf": HourStyle(turn=1.0, running=0.0, incoming=0.0, night=_NIGHT_PENALTY),
    "wade": HourStyle(turn=1.0, running=6.0, incoming=6.0, night=0.5, dark=True),
    "pier": HourStyle(turn=0.5, running=14.0, incoming=0.0, night=1.0),
    "bridge": HourStyle(turn=0.2, running=20.0, incoming=0.0, night=1.0),
    # Wet, slick rocks in the dark.
    "jetty": HourStyle(turn=0.4, running=16.0, incoming=0.0, night=0.5, dark=True),
    "kayak": HourStyle(
        turn=0.6, running=6.0, incoming=8.0, night=0.3, bright_moon=False, dark=True
    ),
    # Moving water past the dock or bank; dock lights draw bait and fish
    # after dark, so the night isn't marked down.
    "dock": HourStyle(turn=0.4, running=12.0, incoming=4.0, night=1.0),
    "inshore": HourStyle(turn=0.6, running=10.0, incoming=6.0, night=0.5),
    "offshore": HourStyle(
        turn=0.2, running=0.0, incoming=0.0, night=0.5, bright_moon=False
    ),
}

_RUNNING_RADIUS_H = 1.5


def hourly_wind_multiplier(style: str, wind_kt: float) -> float:
    """An hour's wind against this style's own limits (`STYLE_PROFILES`
    wind bands): full marks through its second band, less and less past
    it."""
    limits = STYLE_PROFILES[style].wind_limits_kt
    if wind_kt <= limits[1]:
        return 1.0
    if wind_kt <= limits[2]:
        return 0.85
    if wind_kt <= limits[3]:
        return 0.65
    if wind_kt <= limits[4]:
        return 0.45
    return 0.3


def _hour_of_day(dt: datetime, tz: ZoneInfo) -> float:
    local = dt.astimezone(tz)
    return local.hour + local.minute / 60 + local.second / 3600


def _tag_for_level(level: int) -> ActivityTag:
    if level >= _TAG_PRIME_THRESHOLD:
        return ActivityTag.PRIME
    if level >= _TAG_HIGH_THRESHOLD:
        return ActivityTag.HIGH
    if level >= _TAG_MED_THRESHOLD:
        return ActivityTag.MED
    return ActivityTag.LOW


def _wind_condition_multiplier(wind_range: tuple[float, float] | None) -> float:
    if wind_range is None:
        return 1.0
    wind_low_kt = wind_range[0]
    if wind_low_kt >= _WIND_STRONG_KT:
        return _WIND_STRONG_MULT
    if wind_low_kt >= _WIND_MODERATE_KT:
        return _WIND_MODERATE_MULT
    return 1.0


def _hour_start(today: date, hour: int, tz: ZoneInfo) -> datetime:
    return datetime.combine(today, dtime(hour, 0), tzinfo=tz)


def _hour_in_period(
    today: date, hour: int, tz: ZoneInfo, period: SolunarPeriod
) -> bool:
    """Whether *hour* of *today* starts inside *period*, by the actual
    date and time: a period running from 11 PM last night to 1 AM covers
    this morning's midnight hour, not tonight's 11 PM."""
    start = _hour_start(today, hour, tz)
    return period.start <= start <= period.end


def _hour_near_edge(
    today: date, hour: int, tz: ZoneInfo, period: SolunarPeriod
) -> bool:
    start = _hour_start(today, hour, tz)
    return abs(start - period.start) < timedelta(hours=1) or abs(
        start - period.end
    ) < timedelta(hours=1)


def _style_levels(
    style: str,
    *,
    today: date,
    tz: ZoneInfo,
    sun_times: SunTimes,
    solunar: SolunarTimes,
    tide_predictions: list[TidePrediction] | None,
    wind_range: tuple[float, float] | None,
    hourly_wind: dict[int, float] | None,
) -> tuple[list[int], list[list[str]]]:
    """The day's 24 activity levels and reasons for one way of fishing."""
    weights = HOUR_STYLES[style]
    activity = [_BASELINE] * 24
    reason_parts: list[list[str]] = [[] for _ in range(24)]

    sr_h = _hour_of_day(sun_times.sunrise, tz)
    ss_h = _hour_of_day(sun_times.sunset, tz)
    # No dawn or dusk in polar night or under the midnight sun.
    edges = () if sun_times.polar else ((sr_h, "Dawn"), (ss_h, "Dusk"))
    for h in range(24):
        for edge, name in edges:
            dist = abs(h - edge)
            if dist < _DAWN_DUSK_RADIUS_H:
                boost = _DAWN_DUSK_MAX_BOOST * max(0.0, 1 - dist / _DAWN_DUSK_RADIUS_H)
                activity[h] += boost
                if boost > _DAWN_DUSK_REASON_THRESHOLD:
                    reason_parts[h].append(name)

    for periods, inside, edge_boost, label in (
        (
            solunar.major_periods,
            _MAJOR_SOLUNAR_BOOST,
            _MAJOR_SOLUNAR_EDGE_BOOST,
            "Major solunar",
        ),
        (
            solunar.minor_periods,
            _MINOR_SOLUNAR_BOOST,
            _MINOR_SOLUNAR_EDGE_BOOST,
            "Minor solunar",
        ),
    ):
        for period in periods:
            for h in range(24):
                if _hour_in_period(today, h, tz, period):
                    activity[h] += inside
                    reason_parts[h].append(label)
                elif _hour_near_edge(today, h, tz, period):
                    activity[h] += edge_boost

    turns = sorted(tide_predictions or [], key=lambda p: p.time)
    for prediction in turns:
        if prediction.time.astimezone(tz).date() != today or not weights.turn:
            continue
        t_h = _hour_of_day(prediction.time, tz)
        ceiling = _HIGH_TIDE_BOOST if prediction.kind == "high" else _LOW_TIDE_BOOST
        for h in range(24):
            dist = abs(h - t_h)
            if dist < _TIDE_RADIUS_H:
                activity[h] += (
                    weights.turn * ceiling * max(0.0, 1 - dist / _TIDE_RADIUS_H)
                )
                if dist < 1:
                    reason_parts[h].append(
                        "High tide" if prediction.kind == "high" else "Low tide"
                    )
    # Between one turn and the next (across midnight too): the current
    # peaks mid-way, and a rising tide floods the flats.
    day_start = datetime.combine(today, dtime(0), tzinfo=tz)
    for before, after in pairwise(turns):
        start_h = (before.time - day_start).total_seconds() / 3600
        end_h = (after.time - day_start).total_seconds() / 3600
        if end_h < 0 or start_h > 24:
            continue
        mid_h = (start_h + end_h) / 2
        rising = after.kind == "high"
        for h in range(24):
            if weights.running:
                dist = abs(h + 0.5 - mid_h)
                if dist < _RUNNING_RADIUS_H:
                    activity[h] += weights.running * (1 - dist / _RUNNING_RADIUS_H)
                    if dist < 1:
                        reason_parts[h].append(
                            "Incoming tide running"
                            if rising
                            else "Outgoing tide running"
                        )
            if weights.incoming and rising and start_h <= h + 0.5 <= end_h:
                activity[h] += weights.incoming

    night_hours = set(_NIGHT_HOURS)
    if weights.dark and sun_times.polar == "night":
        night_hours = set(range(24))
    elif weights.dark and sun_times.polar is None:
        night_hours |= {h for h in range(24) if h + 1 <= sr_h - 1 or h >= ss_h + 1}
    for h in night_hours:
        activity[h] *= weights.night
        if weights.dark:
            reason_parts[h].append("After dark")

    if (
        weights.bright_moon
        and solunar.illumination_pct >= _BRIGHT_MOON_ILLUMINATION_PCT
    ):
        for h in _BRIGHT_MOON_HOURS:
            activity[h] *= _BRIGHT_MOON_BOOST

    max_val = max(activity) if max(activity) > 0 else 1.0
    normalized = [min(100.0, activity[h] / max_val * 100) for h in range(24)]

    levels: list[int] = []
    for h in range(24):
        wind = (hourly_wind or {}).get(h)
        if wind is None:
            # No hour-by-hour wind: the day's (the legacy rule).
            mult = _wind_condition_multiplier(wind_range)
        else:
            mult = hourly_wind_multiplier(style, wind)
            if mult < 1:
                reason_parts[h].append(f"Wind {wind:.0f} kt")
        levels.append(min(100, round(normalized[h] * mult)))
    return levels, reason_parts


def hourly_wind_for_day(
    winds: list[tuple[datetime, float]],
    day: date,
    tz_name: str,
    day_range_kt: tuple[float, float] | None = None,
) -> dict[int, float]:
    """Local hour -> wind (kt) on *day*, from an hourly forecast. That
    forecast is the nearest land grid point's, which can run far lighter
    than the water (a calm town, a 20-30 kt sound). With the marine
    forecast's range for the day (*day_range_kt*), the hours keep the
    land forecast's shape (the calm morning, the afternoon sea breeze)
    but are mapped onto the marine range: the calmest hour gets its low,
    the windiest its high."""
    tz = safe_zone(tz_name)
    hours = {
        moment.astimezone(tz).hour: speed
        for moment, speed in winds
        if moment.astimezone(tz).date() == day
    }
    if not hours or day_range_kt is None:
        return hours
    low, high = day_range_kt
    calm, top = min(hours.values()), max(hours.values())
    if top - calm < 1:
        return {hour: round((low + high) / 2, 1) for hour in hours}
    return {
        hour: round(low + (speed - calm) / (top - calm) * (high - low), 1)
        for hour, speed in hours.items()
    }


def hourly_visibility_for_day(
    visibility: list[tuple[datetime, float]], day: date, tz_name: str
) -> dict[int, float]:
    """Local hour -> forecast visibility (nm) on *day*: the lowest the
    forecast gives inside that hour. Hour by hour, never one figure for the
    day: fog can roll in and burn off within an hour or two."""
    tz = safe_zone(tz_name)
    hours: dict[int, float] = {}
    for moment, nm in visibility:
        local = moment.astimezone(tz)
        if local.date() == day:
            hours[local.hour] = min(nm, hours.get(local.hour, nm))
    return hours


def hourly_percent_for_day(
    values: list[tuple[datetime, float]], day: date, tz_name: str
) -> dict[int, float]:
    """Local hour -> the highest forecast percentage inside that hour on
    *day* (sky cover, thunder chance). Hour by hour, never the day's."""
    tz = safe_zone(tz_name)
    hours: dict[int, float] = {}
    for moment, value in values:
        local = moment.astimezone(tz)
        if local.date() == day:
            hours[local.hour] = max(value, hours.get(local.hour, value))
    return hours


def hourly_first_for_day(
    values: list[tuple[datetime, float]], day: date, tz_name: str
) -> dict[int, float]:
    """Local hour -> the first forecast value inside that hour on *day*
    (wind direction, which can't be averaged as a plain number)."""
    tz = safe_zone(tz_name)
    hours: dict[int, float] = {}
    for moment, value in values:
        local = moment.astimezone(tz)
        if local.date() == day:
            hours.setdefault(local.hour, value)
    return hours


def hourly_mean_for_day(
    values: list[tuple[datetime, float]], day: date, tz_name: str
) -> dict[int, float]:
    """Local hour -> the average forecast value inside that hour on *day*
    (air temperature)."""
    tz = safe_zone(tz_name)
    sums: dict[int, list[float]] = {}
    for moment, value in values:
        local = moment.astimezone(tz)
        if local.date() == day:
            sums.setdefault(local.hour, []).append(value)
    return {hour: round(sum(v) / len(v), 1) for hour, v in sums.items()}


def _dedupe(reasons: list[str]) -> list[str]:
    return list(dict.fromkeys(reasons))


def build_hourly_outlook(
    *,
    sun_times: SunTimes,
    solunar: SolunarTimes,
    tide_predictions: list[TidePrediction] | None,
    wind_range: tuple[float, float] | None,
    now: datetime,
    tz_name: str,
    hourly_wind: dict[int, float] | None = None,
    hourly_visibility: dict[int, float] | None = None,
    hourly_sky_cover: dict[int, float] | None = None,
    hourly_thunder: dict[int, float] | None = None,
    hourly_gust: dict[int, float] | None = None,
    hourly_wave: dict[int, float] | None = None,
    hourly_rain_pct: dict[int, float] | None = None,
) -> HourlyOutlook:
    """*hourly_wind*: local hour -> forecast wind (kt) for today, when
    there is an hour-by-hour forecast; each style weighs it against its
    own limits."""
    tz = safe_zone(tz_name)
    local_now = now.astimezone(tz)
    today = local_now.date()

    styles: dict[str, list[StyleHour]] = {}
    for style in HOUR_STYLES:
        levels, reasons = _style_levels(
            style,
            today=today,
            tz=tz,
            sun_times=sun_times,
            solunar=solunar,
            tide_predictions=tide_predictions,
            wind_range=wind_range,
            hourly_wind=hourly_wind,
        )
        peak_level = max(levels) if levels else 0
        styles[style] = [
            StyleHour(
                level=level,
                tag=_tag_for_level(level),
                peak=level == peak_level and level >= _PEAK_MIN_LEVEL,
                reasons=_dedupe(reasons[h]),
            )
            for h, level in enumerate(levels)
        ]

    feeding_tag: list[FeedingBand | None] = [None] * 24
    for band, periods in (
        (FeedingBand.MINOR, solunar.minor_periods),
        (FeedingBand.MAJOR, solunar.major_periods),
    ):
        for period in periods:
            for h in range(24):
                if _hour_in_period(today, h, tz, period):
                    feeding_tag[h] = band

    sun_events: dict[int, SunEvent] = (
        {}
        if sun_times.polar
        else {
            round(_hour_of_day(sun_times.sunrise, tz)) % 24: SunEvent.SUNRISE,
            round(_hour_of_day(sun_times.sunset, tz)) % 24: SunEvent.SUNSET,
        }
    )
    # A turn at 11:40 PM belongs to tonight's last hour, not this
    # morning's midnight.
    tide_events: dict[int, TidePrediction] = {
        min(23, round(_hour_of_day(p.time, tz))): p
        for p in tide_predictions or []
        if p.time.astimezone(tz).date() == today
    }

    now_hour = local_now.hour
    hours: list[HourlyActivity] = []
    for h in range(24):
        surf = styles["surf"][h]
        tide_prediction = tide_events.get(h)
        hours.append(
            HourlyActivity(
                hour=h,
                time=datetime.combine(today, dtime(h, 0), tzinfo=tz),
                level=surf.level,
                tag=surf.tag,
                is_now=h == now_hour,
                peak=surf.peak,
                reasons=surf.reasons,
                sun_event=sun_events.get(h),
                tide_event=(
                    TideEvent(tide_prediction.kind)
                    if tide_prediction is not None
                    else None
                ),
                tide_time=tide_prediction.time if tide_prediction is not None else None,
                feeding=feeding_tag[h],
                wind_kt=(hourly_wind or {}).get(h),
                visibility_nm=(hourly_visibility or {}).get(h),
                sky_cover_pct=(hourly_sky_cover or {}).get(h),
                thunder_pct=(hourly_thunder or {}).get(h),
                gust_kt=(hourly_gust or {}).get(h),
                wave_ft=(hourly_wave or {}).get(h),
                rain_pct=(hourly_rain_pct or {}).get(h),
            )
        )
    return HourlyOutlook(hours=hours, styles=styles)


__all__ = [
    "HOUR_STYLES",
    "ActivityTag",
    "FeedingBand",
    "HourlyActivity",
    "HourlyOutlook",
    "StyleHour",
    "SunEvent",
    "TideEvent",
    "build_hourly_outlook",
    "hourly_first_for_day",
    "hourly_mean_for_day",
    "hourly_percent_for_day",
    "hourly_visibility_for_day",
    "hourly_wind_for_day",
]
