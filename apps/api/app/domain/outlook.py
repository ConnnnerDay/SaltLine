"""The multi-day outlook: one fishability score per day of the NWS marine
zone forecast (usually 5 days), so a user can see which day is best.

Each day is scored by the same `score_conditions` the main forecast uses,
from that day's wind and seas (`MarineDay`, the day and night periods
combined), today's water temperature (it changes slowly), that day's
solunar rating, and the coast's onshore/offshore orientation. The
time-of-day bonus is deliberately left out (no `now`/`sun_times`): it
describes "right now", and would make today incomparable with the other
days. Each day also carries its moon phase, its high/low tides (the
tide predictions only cover the first few days, so later days have none)
and the NWS land forecast for that date (air temperature, sky, rain).
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from itertools import pairwise

from pydantic import BaseModel

from app.domain.models import Observation
from app.domain.scoring import (
    SHORE_STYLES,
    STYLE_PROFILES,
    compass_name,
    onshore_offshore_dirs,
    score_conditions,
    storm_level,
)
from app.domain.timing import (
    HOUR_STYLES,
    hourly_first_for_day,
    hourly_mean_for_day,
    hourly_percent_for_day,
    hourly_visibility_for_day,
    hourly_wind_for_day,
)
from app.infra.timezones import safe_zone
from app.providers.astronomy import (
    SolunarPeriod,
    SolunarTimes,
    SunTimes,
    compute_solunar_times,
    compute_sun_times,
)
from app.providers.currents import CurrentEvent
from app.providers.noaa_coops import TidePrediction
from app.providers.nws import MarineDay, WeatherDay


class DayTide(BaseModel):
    time: datetime
    kind: str
    height_ft: float


# Below this the forecast calls it fog for anyone without a limit of their
# own: about where a boat a mile off is lost from sight.
FOG_NM = 1.0


class FogSpan(BaseModel):
    """A stretch of hours the forecast gives visibility under a limit.
    `end` is the end of the last such hour."""

    start: datetime
    end: datetime
    min_nm: float


def fog_spans(
    by_hour: dict[int, float], day: date, tz_name: str, limit_nm: float = FOG_NM
) -> list[FogSpan]:
    """The day's foggy stretches, hour by hour: each run of hours under
    *limit_nm*, never the whole day for a morning that burns off."""
    zone = safe_zone(tz_name)
    spans: list[FogSpan] = []
    for hour in sorted(by_hour):
        nm = by_hour[hour]
        if nm >= limit_nm:
            continue
        start = datetime.combine(day, time(hour), tzinfo=zone)
        last = spans[-1] if spans else None
        if last is not None and last.end == start:
            last.end = start + timedelta(hours=1)
            last.min_nm = min(last.min_nm, nm)
        else:
            spans.append(
                FogSpan(start=start, end=start + timedelta(hours=1), min_nm=nm)
            )
    return spans


FOG_WINDOW_NOTE = "Fog possible during part of this window"

# A forecast chance of thunder at or over this, in an hour, is a stretch
# worth naming: NWS words 25-54% as a "chance" of thunderstorms.
THUNDER_PCT = 30.0
STORM_WINDOW_NOTE = "Thunderstorms possible during part of this window"


class StormSpan(BaseModel):
    """A stretch of hours with a forecast chance of thunder at or over
    `THUNDER_PCT`. `end` is the end of the last such hour."""

    start: datetime
    end: datetime
    max_pct: float


def storm_spans(by_hour: dict[int, float], day: date, tz_name: str) -> list[StormSpan]:
    """The day's stretches with a chance of thunder, hour by hour: an
    afternoon storm chance never stands for the whole day."""
    zone = safe_zone(tz_name)
    spans: list[StormSpan] = []
    for hour in sorted(by_hour):
        pct = by_hour[hour]
        if pct < THUNDER_PCT:
            continue
        start = datetime.combine(day, time(hour), tzinfo=zone)
        last = spans[-1] if spans else None
        if last is not None and last.end == start:
            last.end = start + timedelta(hours=1)
            last.max_pct = max(last.max_pct, pct)
        else:
            spans.append(
                StormSpan(start=start, end=start + timedelta(hours=1), max_pct=pct)
            )
    return spans


class HourSpan(BaseModel):
    """A stretch of hours where an hourly value (gusts, waves) is over a
    limit; `peak` is the highest in it. `end` is the end of the last hour."""

    start: datetime
    end: datetime
    peak: float


def over_spans(
    by_hour: dict[int, float], day: date, tz_name: str, limit: float
) -> list[HourSpan]:
    """The day's stretches over *limit*, hour by hour. Nothing when every
    hour is over it: then it's the whole day, said elsewhere, not a
    stretch to plan around."""
    if by_hour and all(value > limit for value in by_hour.values()):
        return []
    zone = safe_zone(tz_name)
    spans: list[HourSpan] = []
    for hour in sorted(by_hour):
        value = by_hour[hour]
        if value <= limit:
            continue
        start = datetime.combine(day, time(hour), tzinfo=zone)
        last = spans[-1] if spans else None
        if last is not None and last.end == start:
            last.end = start + timedelta(hours=1)
            last.peak = max(last.peak, value)
        else:
            spans.append(
                HourSpan(start=start, end=start + timedelta(hours=1), peak=value)
            )
    return spans


# From this many days out, a day's hours and best window are a rough guide.
ROUGH_AFTER_DAYS = 3


def offshore_spans(
    wind_dir_by_hour: dict[int, float],
    wind_by_hour: dict[int, float],
    coast: str,
    day: date,
    tz_name: str,
) -> list[HourSpan]:
    """Stretches of the day the wind blows off the land (5 kt or more),
    only when part of the day: for a kayak it pushes you away from shore,
    and it often lays the near-shore water down. No call where the shore
    faces every way (islands, fjords). `peak` is the strongest wind."""
    _, offshore = onshore_offshore_dirs(coast)
    if not offshore:
        return []
    off_by_hour = {
        hour: wind_by_hour.get(hour, 0.0)
        for hour, degrees in wind_dir_by_hour.items()
        if compass_name(degrees) in offshore and wind_by_hour.get(hour, 0.0) >= 5
    }
    if not off_by_hour or len(off_by_hour) == len(wind_dir_by_hour):
        return []
    return over_spans(
        {h: off_by_hour.get(h, -1.0) for h in wind_dir_by_hour}, day, tz_name, 0.0
    )


# Hours of near-shore wave forecast a day needs before it's used.
_MIN_SHORE_HOURS = 6


def near_shore_range(
    hourly_waves: list[tuple[datetime, float]],
    start: datetime,
    end: datetime,
    floor: float | None = None,
) -> tuple[float, float] | None:
    """The near-shore waves from *start* to *end* (the NWS grid's hourly
    wave height at the coast), to the half foot; never under a live
    *floor* (a nearby buoy's reading now). None without enough hours."""
    values = [value for moment, value in hourly_waves if start <= moment < end]
    if len(values) < _MIN_SHORE_HOURS:
        return None
    low, high = min(values), max(values)
    if floor is not None:
        high = max(high, floor)
    return (round(low * 2) / 2, round(high * 2) / 2)


class WaveStory(BaseModel):
    """Near-shore waves now and at their biggest in the next 24 hours,
    and when: "3 ft now, building to 8 ft by 2 PM", not "3-8 ft"."""

    now_ft: float
    peak_ft: float
    peak_at: datetime


def near_shore_story(
    hourly_waves: list[tuple[datetime, float]], now: datetime
) -> WaveStory | None:
    """Now is the hour under way; the peak the biggest in the next 24."""
    window = [
        (moment, value)
        for moment, value in hourly_waves
        if now - timedelta(hours=1) < moment <= now + timedelta(hours=24)
    ]
    if len(window) < _MIN_SHORE_HOURS:
        return None
    now_value = window[0][1]
    peak_at, peak = max(window, key=lambda item: item[1])
    return WaveStory(
        now_ft=round(now_value * 2) / 2, peak_ft=round(peak * 2) / 2, peak_at=peak_at
    )


class CurrentSpan(BaseModel):
    """A stretch where the wind blows against the running tidal current:
    the strongest wind and current in it, and which tide it is."""

    start: datetime
    end: datetime
    kind: str
    wind_kt: float
    current_kt: float


# Wind (kt) and current (kt) from which wind against the tide stacks up.
OPPOSED_WIND_KT = 10.0
OPPOSED_CURRENT_KT = 1.0
# How far either side of a max flood or ebb the current counts as running.
_RUNNING_HOURS = 2.5


def wind_against_current_spans(
    events: list[CurrentEvent],
    wind_dir_by_hour: dict[int, float],
    wind_by_hour: dict[int, float],
    day: date,
    tz_name: str,
) -> list[CurrentSpan]:
    """Hours the wind (10 kt+) blows against a running tidal current (1 kt+
    at the nearest current station): wind from within 45 degrees of the way
    the water runs. That's when inlets and channels stand up in steep,
    close chop. Hours nearest a slack never count."""
    zone = safe_zone(tz_name)
    spans: list[CurrentSpan] = []
    for hour in sorted(wind_by_hour):
        wind = wind_by_hour[hour]
        wind_from = wind_dir_by_hour.get(hour)
        moment = datetime.combine(day, time(hour, 30), tzinfo=zone)
        nearest = min(
            events, key=lambda e: abs((e.time - moment).total_seconds()), default=None
        )
        opposed = (
            nearest is not None
            and wind_from is not None
            and wind >= OPPOSED_WIND_KT
            and nearest.kind != "slack"
            and nearest.direction_deg is not None
            and abs(nearest.speed_kt) >= OPPOSED_CURRENT_KT
            and abs((nearest.time - moment).total_seconds()) <= _RUNNING_HOURS * 3600
            and abs((wind_from - nearest.direction_deg + 180) % 360 - 180) <= 45
        )
        if not opposed or nearest is None:
            continue
        start = datetime.combine(day, time(hour), tzinfo=zone)
        last = spans[-1] if spans else None
        if last is not None and last.end == start and last.kind == nearest.kind:
            last.end = start + timedelta(hours=1)
            last.wind_kt = max(last.wind_kt, wind)
            last.current_kt = max(last.current_kt, abs(nearest.speed_kt))
        else:
            spans.append(
                CurrentSpan(
                    start=start,
                    end=start + timedelta(hours=1),
                    kind=nearest.kind,
                    wind_kt=wind,
                    current_kt=abs(nearest.speed_kt),
                )
            )
    return spans


# Gusts named on a day for anyone without a wind limit of their own.
GUST_KT = 25.0
# A day's forecast rain (inches) that often leaves inshore water muddy and
# fresh for a day or two after.
HEAVY_RAIN_IN = 1.0
_MM_PER_IN = 25.4


def rain_by_day(
    hourly_rain: list[tuple[datetime, float]], tz_name: str
) -> dict[date, float]:
    """Each local day's forecast rain total, in inches."""
    zone = safe_zone(tz_name)
    totals: dict[date, float] = {}
    for moment, mm in hourly_rain:
        day = moment.astimezone(zone).date()
        totals[day] = totals.get(day, 0.0) + mm / _MM_PER_IN
    return totals


def muddy_water_note(day: date, rain: dict[date, float]) -> str | None:
    """A note for inshore anglers when heavy rain is forecast that day or the
    day before. A note only: how much water clouds depends on the place."""
    for when, label in ((day, "forecast"), (day - timedelta(days=1), "the day before")):
        inches = rain.get(when, 0.0)
        if inches >= HEAVY_RAIN_IN:
            return (
                f"Heavy rain {label} (about {inches:.1f} in): creeks and marshes"
                " may run muddy and fresh. Inlets and the beach often clear first."
            )
    return None


def window_overlaps(
    window_start: datetime,
    window_end: datetime,
    spans: list[FogSpan] | list[StormSpan] | list[HourSpan],
) -> bool:
    return any(s.start < window_end and window_start < s.end for s in spans)


class DayWindow(BaseModel):
    """The best stretch of a day to fish: dawn or dusk (the low-light
    bites), whichever lines up with a tide turn or a solunar feeding
    period, with the reasons in plain words."""

    start: datetime
    end: datetime
    reasons: list[str]


_LOW_LIGHT = timedelta(hours=1)
_TURN_NEAR = timedelta(minutes=45)


def _overlaps(start: datetime, end: datetime, periods: list[SolunarPeriod]) -> bool:
    return any(p.start < end and p.end > start for p in periods)


def _running_tides(
    tide_predictions: list[TidePrediction],
) -> list[tuple[datetime, bool]]:
    """When each tide runs hardest (half-way between turns), and whether
    it's rising."""
    turns = sorted(tide_predictions, key=lambda p: p.time)
    return [
        (before.time + (after.time - before.time) / 2, after.kind == "high")
        for before, after in pairwise(turns)
    ]


def best_window(
    sun: SunTimes,
    tide_turns: list[TidePrediction],
    solunar: SolunarTimes,
    *,
    not_before: datetime | None = None,
    tz_name: str,
    style: str = "surf",
    all_tides: list[TidePrediction] | None = None,
    hourly_wind: dict[int, float] | None = None,
) -> DayWindow | None:
    """Dawn or dusk (an hour either side of sunrise or sunset), scored by a
    tide turn near it (2), a major solunar period overlapping it (1) or a
    minor one (0.5); dawn on a tie. Windows already over (*not_before*,
    for today) are skipped; None when both are.

    *style* weighs the tide its own way (`HOUR_STYLES`): a bridge or
    jetty wants the tide running hard (*all_tides*, so a run can straddle
    midnight) more than the turn. With *hourly_wind* (local hour -> kt),
    a window too windy for the style is dropped and a breezy one marked
    down."""
    zone = safe_zone(tz_name)
    weights = HOUR_STYLES.get(style, HOUR_STYLES["surf"])
    limits = STYLE_PROFILES.get(style, STYLE_PROFILES["surf"]).wind_limits_kt
    turn_points = 2 * weights.turn
    running_points = weights.running / 8
    running = _running_tides(all_tides or tide_turns)
    best: tuple[float, DayWindow] | None = None
    # No dawn or dusk in polar night or under the midnight sun.
    edges = () if sun.polar else ((sun.sunrise, "Dawn"), (sun.sunset, "Dusk"))
    for edge, name in edges:
        start, end = edge - _LOW_LIGHT, edge + _LOW_LIGHT
        if not_before is not None and end <= not_before:
            continue
        points = 0.0
        reasons = [f"{name}, low light"]
        if hourly_wind:
            hours = {
                (start + timedelta(hours=step)).astimezone(zone).hour
                for step in range(3)
            }
            winds = [hourly_wind[h] for h in hours if h in hourly_wind]
            if winds:
                wind = max(winds)
                if wind > limits[3]:
                    continue  # too windy for this way of fishing
                if wind > limits[1]:
                    points -= 1.5
                    reasons.append(f"wind to {wind:.0f} kt")
                elif wind <= limits[0]:
                    points += 0.5
                    reasons.append("light wind")
        turn = next((t for t in tide_turns if abs(t.time - edge) <= _TURN_NEAR), None)
        if turn is not None and turn_points >= 1:
            points += turn_points
            when = turn.time.astimezone(zone).strftime("%-I:%M %p")
            reasons.append(f"{turn.kind} tide turns at {when}")
        run = next(
            (
                (when, rising)
                for when, rising in running
                if abs(when - edge) <= _TURN_NEAR
            ),
            None,
        )
        if run is not None and running_points >= 0.5:
            points += running_points
            reasons.append(f"{'incoming' if run[1] else 'outgoing'} tide running")
        if _overlaps(start, end, solunar.major_periods):
            points += 1
            reasons.append("major feeding period")
        elif _overlaps(start, end, solunar.minor_periods):
            points += 0.5
            reasons.append("minor feeding period")
        window = DayWindow(start=start, end=end, reasons=reasons)
        if best is None or points > best[0]:
            best = (points, window)
    return best[1] if best else None


class DayScore(BaseModel):
    score: int | None
    verdict: str


class DayOutlook(BaseModel):
    date: date
    label: str  # "Today", "Tomorrow", then the weekday ("Fri")
    wind_range_kt: tuple[float, float] | None
    wind_direction: str | None
    wave_range_ft: tuple[float, float] | None
    shore_wave_range_ft: tuple[float, float] | None = None
    """The day's near-shore waves (hourly NWS grid), when forecast: what a
    surf, pier or jetty angler fishes in, unlike the seas miles out."""
    score: int | None
    verdict: str
    moon_phase: str
    illumination_pct: float
    solunar_rating: str
    tides: list[DayTide]
    # The NWS land forecast for that date, when it covers it.
    high_f: float | None = None
    low_f: float | None = None
    sky: str | None = None
    short_forecast: str | None = None
    precip_pct: int | None = None
    # The day's score and verdict for each way of fishing (surf, pier,
    # kayak...); `score`/`verdict` are the surf ones.
    score_by_style: dict[str, DayScore] = {}
    # The best stretch of the day to go (`best_window`).
    best_window: DayWindow | None = None
    # The same, for each way of fishing (`best_window` is the surf one).
    best_window_by_style: dict[str, DayWindow | None] = {}
    fog: list[FogSpan] = []
    """Stretches the forecast gives visibility under `FOG_NM`."""
    visibility_nm_by_hour: dict[int, float] = {}
    """Local hour -> forecast visibility, for a limit of the angler's own."""
    storms: list[StormSpan] = []
    """Stretches with a forecast chance of thunder (`THUNDER_PCT` or more)."""
    gusts: list[HourSpan] = []
    """Stretches with gusts over `GUST_KT` (or the angler's wind limit)."""
    gust_kt_by_hour: dict[int, float] = {}
    """Local hour -> forecast gusts, for a wind limit of the angler's own."""
    wave_ft_by_hour: dict[int, float] = {}
    """Local hour -> forecast wave height, for the angler's surf limit."""
    rain_pct_by_hour: dict[int, float] = {}
    """Local hour -> forecast chance of rain, for a rain limit over the
    angler's own hours rather than the day's wettest."""
    temp_f_by_hour: dict[int, float] = {}
    """Local hour -> forecast air temperature, for a cold limit over the
    angler's own hours rather than the day's high."""
    offshore_wind: list[HourSpan] = []
    """Part-day stretches the wind blows off the land (`offshore_spans`)."""
    wind_against_current: list[CurrentSpan] = []
    """Stretches the wind opposes the running tide at `current_station`."""
    current_station: str | None = None
    """The NOAA current station those stretches come from."""
    muddy_water: str | None = None
    """Heavy rain that day or the day before: a note for inshore anglers."""
    rough: bool = False
    """`ROUGH_AFTER_DAYS` or more days out: the forecast's hours and the
    best window there can shift a good deal before the day comes."""


def _label(index: int, day: date) -> str:
    if index == 0:
        return "Today"
    if index == 1:
        return "Tomorrow"
    return day.strftime("%a")


_WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _date_offset(days: list[MarineDay], today: date) -> int:
    """How many days the forecast's periods sit off "first period is
    today". The zone forecast gives names, not dates: issued before
    midnight it still opens with last night's "Tonight", so its "Mon" is
    today, not tomorrow. The first weekday-named day says which (0 when
    none is named)."""
    for index, marine in enumerate(days):
        name = (marine.label or "")[:3].title()
        if name in _WEEKDAYS:
            ahead = (_WEEKDAYS.index(name) - today.weekday()) % 7
            # The date with that weekday nearest to where it sits.
            nearest = min((ahead - 7, ahead), key=lambda k: abs(k - index))
            # Only ever back: no forecast opens on tomorrow.
            return min(0, nearest - index)
    return 0


def build_day_outlook(
    days: list[MarineDay],
    *,
    now: datetime,
    tz_name: str,
    lat: float,
    lng: float,
    coast: str,
    water_temperature: Observation | None,
    tide_predictions: list[TidePrediction] | None,
    weather_days: list[WeatherDay] | None = None,
    fish_in_season: tuple[int, int] | None = None,
    tide_strength: dict[date, float] | None = None,
    max_current_by_day: dict[date, float] | None = None,
    hourly_winds: list[tuple[datetime, float]] | None = None,
    hourly_visibility: list[tuple[datetime, float]] | None = None,
    hourly_thunder: list[tuple[datetime, float]] | None = None,
    hourly_gusts: list[tuple[datetime, float]] | None = None,
    hourly_waves: list[tuple[datetime, float]] | None = None,
    hourly_rain: list[tuple[datetime, float]] | None = None,
    hourly_rain_pct: list[tuple[datetime, float]] | None = None,
    hourly_temp: list[tuple[datetime, float]] | None = None,
    hourly_wind_dir: list[tuple[datetime, float]] | None = None,
    current_events: list[CurrentEvent] | None = None,
    current_station: str | None = None,
) -> list[DayOutlook]:
    """*hourly_winds*: (time, kt) from an hourly forecast, when there is
    one; each style's best window avoids the hours too windy for it."""
    zone = safe_zone(tz_name)
    today = now.astimezone(zone).date()
    weather_by_date = {entry.date: entry for entry in weather_days or []}
    out: list[DayOutlook] = []
    rain_totals = rain_by_day(hourly_rain or [], tz_name)
    offset = _date_offset(days, today)
    for index, marine in enumerate(days):
        day = today + timedelta(days=index + offset)
        if day < today:
            # Last night's "Tonight" in a forecast issued before midnight:
            # the next period is today.
            continue
        noon = datetime.combine(day, time(12), tzinfo=zone)
        solunar = compute_solunar_times(noon, lat, lng, tz_name)
        # That day's tide turns (the predictions cover the first few days)
        # against that day's sunrise and sunset, and its tide size.
        sun = compute_sun_times(noon, lat, lng, tz_name)
        turns = [
            p.time
            for p in tide_predictions or []
            if p.time.astimezone(zone).date() == day
        ]
        wind = (
            (marine.wind_low_kt, marine.wind_high_kt)
            if marine.wind_low_kt is not None and marine.wind_high_kt is not None
            else None
        )
        waves = (
            (marine.wave_low_ft, marine.wave_high_ft)
            if marine.wave_low_ft is not None and marine.wave_high_ft is not None
            else None
        )
        weather = weather_by_date.get(day)
        day_start = datetime.combine(day, time(0), tzinfo=zone)
        shore_waves = near_shore_range(
            hourly_waves or [], day_start, day_start + timedelta(days=1)
        )
        by_style = {
            style: score_conditions(
                wind,
                shore_waves if style in SHORE_STYLES and shore_waves else waves,
                near_shore=style in SHORE_STYLES and shore_waves is not None,
                wind_direction=marine.wind_direction,
                swell=[(c.height_ft, c.period_s) for c in marine.swell],
                # The zone forecast this day's wind but no seas: a harbor
                # or bay zone that doesn't forecast waves.
                waves_not_forecast=wind is not None and waves is None,
                water_temperature=water_temperature,
                solunar=solunar,
                coast=coast,
                storms=storm_level(
                    weather.short_forecast if weather else None,
                    weather.precip_pct if weather else None,
                )
                == "likely",
                storm_chance=storm_level(
                    weather.short_forecast if weather else None,
                    weather.precip_pct if weather else None,
                ),
                precip_pct=weather.precip_pct if weather else None,
                sky=weather.sky if weather else None,
                fish_in_season=fish_in_season,
                style=style,
                sun_times=sun,
                tide_turns=turns,
                tide_strength=(tide_strength or {}).get(day),
                max_current_kt=(max_current_by_day or {}).get(day),
            )
            for style in STYLE_PROFILES
        }
        score = by_style["surf"]
        day_wind = hourly_wind_for_day(hourly_winds or [], day, tz_name, wind)
        day_turns = [
            p for p in tide_predictions or [] if p.time.astimezone(zone).date() == day
        ]
        windows = {
            style: best_window(
                sun,
                day_turns,
                solunar,
                not_before=now if index == 0 else None,
                tz_name=tz_name,
                style=style,
                all_tides=tide_predictions or [],
                hourly_wind=day_wind,
            )
            for style in STYLE_PROFILES
        }
        visibility = hourly_visibility_for_day(hourly_visibility or [], day, tz_name)
        fog = fog_spans(visibility, day, tz_name)
        storms = storm_spans(
            hourly_percent_for_day(hourly_thunder or [], day, tz_name), day, tz_name
        )
        gust_by_hour = hourly_percent_for_day(hourly_gusts or [], day, tz_name)
        gusts = over_spans(gust_by_hour, day, tz_name, GUST_KT)
        for style, window in windows.items():
            if window is None:
                continue
            notes = [
                note
                for note, spans in ((FOG_WINDOW_NOTE, fog), (STORM_WINDOW_NOTE, storms))
                if window_overlaps(window.start, window.end, spans)
            ]
            if notes:
                windows[style] = window.model_copy(
                    update={"reasons": [*window.reasons, *notes]}
                )
        out.append(
            DayOutlook(
                fog=fog,
                visibility_nm_by_hour=visibility,
                storms=storms,
                gusts=gusts,
                gust_kt_by_hour=gust_by_hour,
                wave_ft_by_hour=hourly_percent_for_day(
                    hourly_waves or [], day, tz_name
                ),
                muddy_water=muddy_water_note(day, rain_totals),
                offshore_wind=offshore_spans(
                    hourly_first_for_day(hourly_wind_dir or [], day, tz_name),
                    day_wind,
                    coast,
                    day,
                    tz_name,
                ),
                wind_against_current=wind_against_current_spans(
                    current_events or [],
                    hourly_first_for_day(hourly_wind_dir or [], day, tz_name),
                    day_wind,
                    day,
                    tz_name,
                ),
                current_station=current_station,
                rain_pct_by_hour=hourly_percent_for_day(
                    hourly_rain_pct or [], day, tz_name
                ),
                temp_f_by_hour=hourly_mean_for_day(hourly_temp or [], day, tz_name),
                rough=(day - today).days >= ROUGH_AFTER_DAYS,
                high_f=weather.high_f if weather else None,
                low_f=weather.low_f if weather else None,
                sky=weather.sky if weather else None,
                short_forecast=weather.short_forecast if weather else None,
                precip_pct=weather.precip_pct if weather else None,
                date=day,
                label=_label((day - today).days, day),
                wind_range_kt=wind,
                wind_direction=marine.wind_direction,
                wave_range_ft=waves,
                shore_wave_range_ft=shore_waves,
                score=score.score,
                verdict=score.verdict.value,
                best_window=windows["surf"],
                best_window_by_style=windows,
                score_by_style={
                    style: DayScore(score=result.score, verdict=result.verdict.value)
                    for style, result in by_style.items()
                },
                moon_phase=solunar.moon_phase.value,
                illumination_pct=solunar.illumination_pct,
                solunar_rating=solunar.rating.value,
                tides=[
                    DayTide(time=p.time, kind=p.kind, height_ft=p.height_ft)
                    for p in tide_predictions or []
                    if p.time.astimezone(zone).date() == day
                ],
            )
        )
    return out
