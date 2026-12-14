"""Forecast scoring (sprint 22).

Ports the core of the legacy `domain/forecast.py:score_conditions` — the
0-100 go/no-go index with an ordered, plain-language explanation — and
`domain/species.py`'s wind-orientation/onshore-offshore-direction
helpers it depends on. Per docs/R1_RECONCILIATION_AUDIT.md, this is an
adapt, not a verbatim carry-over.

This module is the reconciliation point sprint 21 (forecast assembly)
explicitly deferred: it takes a single already-reconciled `wind_range`/
`wave_range`, not sprint 21's `ForecastConditions` with its two
still-separate NWS/NDBC readings. Callers (a future wiring step, not
this sprint's job — see docs/CANONICAL_ROADMAP.md's sprint ledger)
decide how to pick one source over the other; this module only knows
how to score a range once it has one. Scoring is therefore independent
of `app.domain.assembly`, matching the pattern of every sprint in this
recovery owning one self-contained, independently testable unit.

Ported components: wind speed, wave height, wind direction (onshore/
offshore by coastline orientation — `wind_orientation_for_region`/
`onshore_offshore_dirs` are legacy's "single authoritative" mapping,
carried over verbatim per its own docstring's warning not to
reimplement it elsewhere), water temperature comfort band (with a
small bonus for a live, non-fallback reading), dawn/dusk light-window
bonus, and solunar rating/illumination bonus. All thresholds, point
values, and verdict tiers are unchanged from the legacy function.

Deliberately not ported, each requiring an input this recovery hasn't
built yet:

- Tide state/range/turn-proximity bonuses — need tide predictions,
  which sprint 21 explicitly didn't fetch (sprint 34's job).
- Fishing-type-specific modifiers (kayak/fly/wade/jetty/bridge/
  charter/offshore) and angler comfort thresholds
  (`max_wind_kt`/`max_wave_ft`) — both need user preferences data,
  which doesn't exist yet (sprint 36, "Preferences").
- Water-quality (harmful-algal-bloom / dissolved-oxygen) signals from
  `services/datagov.py` — R1_RECONCILIATION_AUDIT.md flagged whether
  that service is future enrichment or scope creep as a still-open
  product question; porting it here without that answer would be
  exactly the kind of unsupported invention this recovery exists to
  stop doing.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import Enum

from pydantic import BaseModel

from app.domain.models import Observation
from app.providers.astronomy import SolunarTimes, SunTimes

_SCORE_BASELINE = 50.0

_WIND_LIGHT_KT = 8
_WIND_MODERATE_LOW_KT = 12
_WIND_MODERATE_HIGH_KT = 16
_WIND_STRONG_KT = 20
_WIND_VERY_STRONG_KT = 25

_WAVE_FLAT_FT = 1.5
_WAVE_MODERATE_FT = 3.0
_WAVE_ROUGH_FT = 5.0
_WAVE_HEAVY_FT = 7.0

_VERDICT_EXCELLENT = 80
_VERDICT_GOOD = 64
_VERDICT_FAIR = 48
# The lowest a score or an hour goes: even the worst day leaves some
# chance of a fish, so nothing reads 0.
SCORE_FLOOR = 5
_VERDICT_CHALLENGING = 32

_DAWN_DUSK_WINDOW = timedelta(hours=2)
_TIDE_TURN_WINDOW = timedelta(minutes=45)
_STRONG_CURRENT_KT = 2.0

_ONSHORE_DIRS_EAST = {"S", "SE", "E", "SSE", "ESE", "SSW", "ENE", "NE"}
_OFFSHORE_DIRS_EAST = {"N", "NW", "W", "NNW", "WNW", "NNE"}
_ONSHORE_DIRS_WEST = {"W", "NW", "SW", "WNW", "WSW", "NNW", "SSW"}
_OFFSHORE_DIRS_WEST = {"E", "NE", "SE", "ENE", "ESE", "NNE", "SSE"}
_ONSHORE_DIRS_GULF = {"S", "SSW", "SW", "SSE", "SE", "WSW", "ESE"}
_OFFSHORE_DIRS_GULF = {"N", "NNE", "NE", "NNW", "NW", "ENE", "WNW"}

# Hawaii (and any island/omnidirectional coast): onshore/offshore is
# ambiguous because the shore faces every direction, so no wind-direction
# bonus or penalty applies rather than guessing.
_DIRS_BY_ORIENTATION: dict[str, tuple[set[str], set[str]]] = {
    "east": (_ONSHORE_DIRS_EAST, _OFFSHORE_DIRS_EAST),
    "west": (_ONSHORE_DIRS_WEST, _OFFSHORE_DIRS_WEST),
    "gulf": (_ONSHORE_DIRS_GULF, _OFFSHORE_DIRS_GULF),
    "hawaii": (set(), set()),
    # Fjords, inlets and islands face every way: without a spot's own
    # facing there is no honest onshore/offshore call.
    "alaska": (set(), set()),
}

_SOLUNAR_RATING_BONUS = {"Excellent": 8, "Good": 4, "Fair": 0, "Poor": -6}

# NWS alerts that make the shore unsafe: the day is Poor whatever else
# it has going for it.
_DANGEROUS_ALERTS = (
    "gale warning",
    "storm warning",
    "hurricane",
    "tropical storm",
    "special marine warning",
    "storm surge",
    "tsunami",
)
# Alerts that cost points: (event substring, impact, description).
_HAZARD_ALERTS: tuple[tuple[str, float, str], ...] = (
    ("high surf warning", -14, "High Surf Warning in effect"),
    ("high surf advisory", -7, "High Surf Advisory in effect"),
    ("coastal flood warning", -6, "Coastal Flood Warning in effect"),
    ("wind advisory", -5, "Wind Advisory in effect"),
    ("small craft advisory", -4, "Small Craft Advisory in effect"),
    ("freeze warning", -4, "Freeze Warning in effect"),
    ("hard freeze", -4, "Freeze Warning in effect"),
    ("excessive heat", -4, "Heat warning in effect"),
    ("heat advisory", -2, "Heat Advisory in effect"),
    ("dense fog", -3, "Dense Fog Advisory in effect"),
    ("rip current", -2, "Rip currents: stay out of the water"),
    # Red tide near the spot (app.providers.habsos): fish kills and a
    # dead bite at medium and high counts.
    ("red tide (high)", -20, "High red tide counts nearby"),
    ("red tide (medium)", -12, "Medium red tide counts nearby"),
    ("red tide (low)", -6, "Low red tide counts nearby"),
    ("red tide (very low)", -2, "Very low red tide counts nearby"),
    # River runoff (app.domain.local_notices): murky, fresh water.
    ("river running very high", -6, "River running very high: murky, fresh water"),
    ("river running high", -3, "River running high: murky, fresher water"),
    ("beach hazards", -2, "Beach Hazards Statement in effect"),
)


# Past this the surf, a jetty or a kayak launch is no place to be.
_SURF_POOR_FT = 10.0
_WAVE_LIMITS_FT = (_WAVE_FLAT_FT, _WAVE_MODERATE_FT, _WAVE_ROUGH_FT, _WAVE_HEAVY_FT)


@dataclass(frozen=True)
class StyleProfile:
    """How one way of fishing weighs the day. Wind and wave points are by
    band: wind up to each of `wind_limits_kt`, then stronger; waves up to
    1.5, 3, 5 and 7 ft, then bigger."""

    label: str
    wind_limits_kt: tuple[float, float, float, float, float]
    wind_points: tuple[float, float, float, float, float, float]
    wave_points: tuple[float, float, float, float, float]
    wave_noun: str = "surf"
    offshore_points: float = 4
    onshore_points: float = -4
    rip_current: bool = True
    groundswell_points: float = -4
    alert_points: dict[str, float] = field(default_factory=dict)
    # Big (spring) tides move the most water: food for bridges, jetties
    # and piers, a hazard for a kayak. Small (neap) tides the reverse.
    big_tide_points: float = 2
    small_tide_points: float = -1
    # A strong tidal current (2 kt+ at the nearest current station): feeds
    # bridges and jetties, a hazard for a kayak.
    strong_current_points: float = 0
    # In or at the water's edge (or launching through it): big surf is a
    # safety limit, not just points to be made up by a good bite.
    surf_cap: bool = False
    # Afloat, short-period seas (period under twice the height in feet)
    # are steep and stacked up: a rougher ride than the height alone says.
    steep_seas_points: float = 0


# Ways of fishing from the shore: scored on the waves at the beach (the
# near-shore forecast), not the marine forecast's seas miles out.
SHORE_STYLES = frozenset({"surf", "wade", "pier", "bridge", "jetty", "dock"})

# Wave steepness (height / wavelength) from which seas count as steep.
STEEP_SEAS = 0.022

_SHORE_WIND = (8.0, 12.0, 16.0, 20.0, 25.0)
_SHORE_WIND_POINTS = (14.0, 8.0, 2.0, -8.0, -16.0, -26.0)
_SURF_POINTS = (10.0, 6.0, -4.0, -12.0, -22.0)
# Advisories that matter afloat but barely from shore.
_AFLOAT_ALERTS: dict[str, float] = {
    "small craft advisory": -12,
    "dense fog": -8,
    "wind advisory": -8,
}

STYLE_PROFILES: dict[str, StyleProfile] = {
    # From the beach: the original scoring, unchanged.
    "surf": StyleProfile(
        "surf", _SHORE_WIND, _SHORE_WIND_POINTS, _SURF_POINTS, surf_cap=True
    ),
    "wade": StyleProfile(
        "wading", _SHORE_WIND, _SHORE_WIND_POINTS, _SURF_POINTS, surf_cap=True
    ),
    # Above the waves: surf barely matters until it's big enough to close
    # the pier; no rip currents; small craft advisories don't apply.
    "pier": StyleProfile(
        "pier",
        _SHORE_WIND,
        _SHORE_WIND_POINTS,
        (8.0, 6.0, 0.0, -4.0, -12.0),
        onshore_points=-2,
        offshore_points=2,
        rip_current=False,
        groundswell_points=-1,
        big_tide_points=4,
        small_tide_points=-2,
        strong_current_points=1,
        alert_points={
            "small craft advisory": -1,
            "high surf advisory": -2,
            "high surf warning": -6,
        },
    ),
    "bridge": StyleProfile(
        "bridge",
        _SHORE_WIND,
        _SHORE_WIND_POINTS,
        (8.0, 6.0, 1.0, -2.0, -6.0),
        onshore_points=-2,
        offshore_points=2,
        rip_current=False,
        groundswell_points=0,
        big_tide_points=5,
        small_tide_points=-3,
        strong_current_points=3,
        alert_points={
            "small craft advisory": -1,
            "high surf advisory": 0,
            "high surf warning": -2,
        },
    ),
    # On the rocks: waves and swell washing over them are the danger.
    "jetty": StyleProfile(
        "jetty",
        _SHORE_WIND,
        _SHORE_WIND_POINTS,
        (8.0, 5.0, -6.0, -16.0, -30.0),
        onshore_points=-2,
        rip_current=False,
        surf_cap=True,
        groundswell_points=-8,
        big_tide_points=4,
        small_tide_points=-3,
        strong_current_points=2,
        alert_points={
            "small craft advisory": -1,
            "high surf advisory": -12,
            "high surf warning": -24,
        },
    ),
    # Afloat in a kayak: wind is everything; offshore wind blows you out.
    "kayak": StyleProfile(
        "kayak",
        (6.0, 10.0, 12.0, 15.0, 20.0),
        (14.0, 8.0, -2.0, -12.0, -22.0, -32.0),
        # Launching and landing: 3 ft of shorebreak is work, not a plus.
        (10.0, 2.0, -8.0, -18.0, -30.0),
        offshore_points=-6,
        onshore_points=-2,
        rip_current=False,
        surf_cap=True,
        big_tide_points=-3,
        small_tide_points=1,
        strong_current_points=-5,
        steep_seas_points=-6,
        alert_points={**_AFLOAT_ALERTS, "small craft advisory": -16},
    ),
    # A dock, seawall or bank on sheltered water (a sound, marsh, canal or
    # bay): the ocean's surf and swell barely reach it, and a bank angler
    # can usually find a lee, so wind costs less than on the beach and its
    # direction (the beach's onshore/offshore) can't be judged. Moving
    # water is the food, as for a pier.
    "dock": StyleProfile(
        "dock or bank",
        _SHORE_WIND,
        (14.0, 8.0, 4.0, -4.0, -10.0, -18.0),
        (6.0, 6.0, 4.0, 2.0, 0.0),
        wave_noun="waves",
        offshore_points=0,
        onshore_points=0,
        rip_current=False,
        groundswell_points=0,
        big_tide_points=3,
        small_tide_points=-2,
        strong_current_points=1,
        alert_points={
            "small craft advisory": -1,
            "high surf advisory": 0,
            "high surf warning": 0,
        },
    ),
    # Boats: seas, not surf; the beach's onshore/offshore logic doesn't apply.
    "inshore": StyleProfile(
        "inshore boat",
        (8.0, 12.0, 15.0, 20.0, 25.0),
        (14.0, 8.0, 0.0, -10.0, -18.0, -28.0),
        (10.0, 6.0, -6.0, -14.0, -24.0),
        wave_noun="seas",
        offshore_points=0,
        onshore_points=0,
        rip_current=False,
        groundswell_points=-2,
        steep_seas_points=-6,
        alert_points=_AFLOAT_ALERTS,
    ),
}


class ScoreVerdict(str, Enum):
    EXCELLENT = "Excellent"
    GOOD = "Good"
    FAIR = "Fair"
    CHALLENGING = "Challenging"
    POOR = "Poor"
    UNKNOWN = "Unknown"


class ScoreFactor(BaseModel):
    impact: float
    description: str


class ForecastScore(BaseModel):
    """`score`/`verdict` are `None`/`UNKNOWN` when neither wind nor wave
    data is available — there's nothing defensible to score.
    """

    score: int | None
    verdict: ScoreVerdict
    factors: list[ScoreFactor]
    summary: str
    # What the score would be without the thunderstorm cap, when the cap
    # lowered it: `personalize` lifts the cap for an angler whose usual
    # hours miss the storm hours.
    storm_cap_from: int | None = None


def wind_orientation_for_region(conditions_region: str) -> str:
    """The coastline orientation used for wind-direction scoring, from a
    location's `conditions_region` (sprint 19's `CuratedLocation`/
    `ResolvedLocation` field). Ported from the legacy
    `domain/forecast.py:_wind_orientation` — kept distinct from that
    module's separate `_derive_coast` (which folds the Gulf into
    `"east"` for species selection): a south-facing Gulf shore has
    different onshore/offshore winds than an east-facing Atlantic one,
    so the Gulf stays its own orientation here.
    """
    cr = conditions_region or ""
    if cr.startswith("pacific"):
        return "west"
    if cr.startswith("gulf"):
        return "gulf"
    if cr.startswith("hawaii"):
        return "hawaii"
    if cr.startswith("alaska"):
        return "alaska"
    return "east"


_COMPASS_16 = (
    "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
    "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
)  # fmt: skip


def compass_name(degrees: float) -> str:
    """The 16-point compass name for a bearing ("SW" for 225)."""
    return _COMPASS_16[round((degrees % 360) / 22.5) % 16]


def wind_orientation_for(location: object) -> str:
    """The orientation to score wind against: "facing:<deg>" when the spot
    knows which way its beach faces (Naples faces west, Malibu south),
    else its region's coast (`wind_orientation_for_region`)."""
    facing = getattr(location, "shore_facing_deg", None)
    if facing is not None:
        return f"facing:{int(facing) % 360}"
    return wind_orientation_for_region(str(getattr(location, "conditions_region", "")))


_FACING_NAMES = (
    "north", "north-northeast", "northeast", "east-northeast", "east",
    "east-southeast", "southeast", "south-southeast", "south",
    "south-southwest", "southwest", "west-southwest", "west",
    "west-northwest", "northwest", "north-northwest",
)  # fmt: skip


def facing_phrase(orientation: str) -> str:
    """ " on this south-facing shore" when the spot knows which way its
    shore faces (an island's south side, a west-facing Gulf beach), so
    "offshore" is clear; "" otherwise."""
    facing = facing_bearing(orientation)
    if facing is None:
        return ""
    return f" on this {_FACING_NAMES[round(facing / 22.5) % 16]}-facing shore"


def facing_bearing(orientation: str) -> int | None:
    if orientation.startswith("facing:"):
        return int(orientation.split(":", 1)[1])
    return None


def onshore_offshore_dirs(orientation: str) -> tuple[set[str], set[str]]:
    """Return `(onshore_dirs, offshore_dirs)` for a coastline
    orientation. "facing:<deg>": wind from within 67.5° of the way the
    beach faces is onshore, from within 67.5° of the opposite way
    offshore, the rest along the shore. Unknown values fall back to the
    east-facing (Atlantic) sets.
    """
    facing = facing_bearing(orientation)
    if facing is not None:
        onshore: set[str] = set()
        offshore: set[str] = set()
        for index, name in enumerate(_COMPASS_16):
            off_by = abs((index * 22.5 - facing + 180) % 360 - 180)
            if off_by <= 67.5:
                onshore.add(name)
            elif off_by >= 112.5:
                offshore.add(name)
        return onshore, offshore
    return _DIRS_BY_ORIENTATION.get(orientation, _DIRS_BY_ORIENTATION["east"])


def _wind_name(wind_kt: float) -> str:
    """Plain words for the top of the wind range (a gale is 34 kt+)."""
    for limit, name in (
        (8, "Light wind"),
        (12, "Moderate wind"),
        (16, "Breezy"),
        (20, "Strong wind"),
        (33, "Very strong wind"),
    ):
        if wind_kt <= limit:
            return name
    return "Gale-force wind"


def storm_level(short_forecast: str | None, precip_pct: int | None) -> str | None:
    """How sure a forecast is of thunderstorms: "likely" (the day's
    thunderstorm penalty and cap), "chance", "slight", or None (no thunder
    mentioned). NWS words it "Slight Chance Showers And Thunderstorms",
    "Chance ...", "... Likely" or just "Showers And Thunderstorms"; the
    chance of rain settles it when it's 60% or more."""
    text = (short_forecast or "").lower()
    if not any(word in text for word in ("thunder", "tstorm", "t-storm")):
        return None
    if precip_pct is not None and precip_pct >= 60:
        return "likely"
    if "slight chance" in text or "isolated" in text:
        return "slight"
    if "chance" in text or "scattered" in text:
        return "chance" if precip_pct is None or precip_pct >= 30 else "slight"
    return "likely"


def _decapitalize(label: str) -> str:
    """Lower-case a factor label's first letter for mid-sentence use, but
    leave names alone: "Wind Advisory in effect" (title case) and acronyms
    such as "NE" keep their capitals."""
    words = label.split()
    if not words:
        return label
    first = words[0]
    if len(first) > 1 and first.isupper():
        return label
    if len(words) > 1 and words[1][:1].isupper():
        return label
    return label[:1].lower() + label[1:]


def _sentence(parts: list[str]) -> str:
    """The top factors as one sentence: "Moderate surf (2–5 ft), onshore
    wind (NE) bringing murkier water, a dusk bite window and a good
    solunar period." Factor descriptions are written as capitalized
    labels; only the first keeps its capital here."""
    if not parts:
        return ""
    words = [parts[0], *(_decapitalize(p) for p in parts[1:])]
    body = words[0] if len(words) == 1 else f"{', '.join(words[:-1])} and {words[-1]}"
    return f"{body}."


def _summary(top: list[ScoreFactor]) -> str:
    """The day in two short sentences instead of one long list: what's
    going for it, then "But ..." what's against it -- or the other way
    round when the biggest factor is a minus ("Gale Warning in effect.
    On the plus side, ..."). Every one of *top* appears, the biggest
    first, so the summary still starts with the factor that moved the
    score most."""
    if not top:
        return ""
    helps = [f.description for f in top if f.impact >= 0]
    hurts = [f.description for f in top if f.impact < 0]
    first, second, joiner = (
        (helps, hurts, "But ")
        if top[0].impact >= 0
        else (hurts, helps, "On the plus side, ")
    )
    text = _sentence(first)
    if second:
        text += f" {joiner}{_decapitalize(_sentence(second))}"
    return text


def _top_label(values: tuple[float, float], unit: str, step: float) -> str:
    """ "up to 13 ft": the top of the range, which set the score's band --
    never "3-13 ft", which lumps a calm night and a gale into one number.
    A single reading stays itself ("16 kt")."""
    label = _range_label(values, unit, step)
    if "–" not in label:
        return label
    top = round(values[1] / step) * step
    return f"up to {top:g} {unit}"


def _range_label(
    values: tuple[float, float] | list[float], unit: str, step: float
) -> str:
    """ "10–13 kt", or "4 ft" when both ends round the same -- rounded to
    *step* rather than truncated (4.5 ft stays 4.5, never "4-4 ft")."""

    def fmt(value: float) -> str:
        rounded = round(value / step) * step
        return f"{rounded:g}"

    low, high = fmt(values[0]), fmt(values[1])
    if low == high:
        return f"{low} {unit}"
    # "Variable wind less than 10 kt": calm up to that, never "0–10 kt".
    return f"up to {high} {unit}" if float(low) == 0 else f"{low}–{high} {unit}"


def score_conditions(
    wind_range: tuple[float, float] | None,
    wave_range: tuple[float, float] | None,
    *,
    wind_direction: str | None = None,
    water_temperature: Observation | None = None,
    sun_times: SunTimes | None = None,
    now: datetime | None = None,
    solunar: SolunarTimes | None = None,
    coast: str = "east",
    pressure_trend: str | None = None,
    storms: bool = False,
    storm_chance: str | None = None,
    storm_hours: str | None = None,
    precip_pct: int | None = None,
    alerts: list[str] | None = None,
    water_temp_normal_f: float | None = None,
    sky: str | None = None,
    rip_current_risk: str | None = None,
    wind_gust_kt: float | None = None,
    swell: list[tuple[float, int]] | None = None,
    air_temp_f: float | None = None,
    waves_not_forecast: bool = False,
    water_temp_change_24h: float | None = None,
    fish_in_season: tuple[int, int] | None = None,
    style: str = "surf",
    tide_turns: list[datetime] | None = None,
    tide_strength: float | None = None,
    max_current_kt: float | None = None,
    near_shore: bool = False,
) -> ForecastScore:
    """Score fishability from the marine and astronomical signals given.

    Returns `ForecastScore(score=None, verdict=UNKNOWN, ...)` without a
    *wind_range*, or without a *wave_range* unless *waves_not_forecast*:
    the marine forecast came in but this water's zone forecasts wind
    alone (Charleston Harbor, San Francisco Bay), so the day is scored on
    everything else rather than "Unknown".

    Beyond wind, surf and the sun and moon, the day also reads the
    barometer's 3-hour *pressure_trend* ("falling", "rising rapidly"...),
    thunderstorms (*storms*: the day is at best Challenging), the chance
    of rain, NWS *alerts* by event name (a gale, storm or hurricane
    warning makes it Poor) and the water against this month's normal.

    *style* is how the angler fishes (a `STYLE_PROFILES` key: surf, wade,
    pier, bridge, jetty, dock, kayak, inshore); it sets the wind and
    wave bands, what wind direction means, and which hazards count. Unknown
    styles score as surf, the default.
    """
    if wind_range is None or (wave_range is None and not waves_not_forecast):
        return ForecastScore(
            score=None, verdict=ScoreVerdict.UNKNOWN, factors=[], summary=""
        )

    score = _SCORE_BASELINE
    wind_max = wind_range[1]
    factors: list[ScoreFactor] = []

    wind_lbl = _top_label(wind_range, "kt", step=1.0)

    profile = STYLE_PROFILES.get(style, STYLE_PROFILES["surf"])

    band = next(
        (i for i, limit in enumerate(profile.wind_limits_kt) if wind_max <= limit),
        len(profile.wind_limits_kt),
    )
    impact = profile.wind_points[band]
    score += impact
    # Named by the wind itself, whatever the style's points: a kayak's
    # 20-25 kt is very strong wind for it, not a gale (34 kt and up).
    factors.append(
        ScoreFactor(impact=impact, description=f"{_wind_name(wind_max)} ({wind_lbl})")
    )

    # Harbor and bay zones often forecast wind alone (Charleston Harbor,
    # San Francisco Bay): score the day on the wind rather than "Unknown".
    if wave_range is not None:
        wave_max = wave_range[1]
        wave_lbl = _top_label(wave_range, "ft", step=0.5) + (
            " near shore" if near_shore else ""
        )
        surf_names = (
            ("Flat", "Light", "Moderate", "Rough", "Heavy")
            if profile.wave_noun == "surf"
            else ("Calm", "Light", "Moderate", "Rough", "Heavy")
        )
        band = next(
            (i for i, limit in enumerate(_WAVE_LIMITS_FT) if wave_max <= limit),
            len(_WAVE_LIMITS_FT),
        )
        impact = profile.wave_points[band]
        score += impact
        factors.append(
            ScoreFactor(
                impact=impact,
                description=f"{surf_names[band]} {profile.wave_noun} ({wave_lbl})",
            )
        )

    if wind_direction:
        onshore_dirs, offshore_dirs = onshore_offshore_dirs(coast)
        # Offshore wind flattens and clears the water near shore, but only
        # up to a breeze: past that it's blowing casts back and lines off
        # the bottom, and the wind penalty above already says so. For a
        # kayak it's the dangerous wind at any speed: it blows you out.
        if wind_direction in offshore_dirs and profile.offshore_points < 0:
            # Grows with the wind: a light land breeze is a nudge, a
            # stiff one is a real risk of being blown out.
            danger = round(
                profile.offshore_points
                * (0.35 if wind_max <= 8 else 1.0 if wind_max <= 12 else 1.7)
            )
            score += danger
            factors.append(
                ScoreFactor(
                    impact=danger,
                    description=(
                        f"Offshore wind ({wind_direction}){facing_phrase(coast)}: "
                        "it blows you away from shore"
                    ),
                )
            )
        elif (
            wind_direction in offshore_dirs
            and profile.offshore_points > 0
            and wind_max <= _WIND_MODERATE_HIGH_KT
        ):
            score += profile.offshore_points
            factors.append(
                ScoreFactor(
                    impact=profile.offshore_points,
                    description=(
                        f"Clean offshore wind ({wind_direction}){facing_phrase(coast)}"
                    ),
                )
            )
        elif wind_direction in onshore_dirs and profile.onshore_points:
            score += profile.onshore_points
            factors.append(
                ScoreFactor(
                    impact=profile.onshore_points,
                    description=(
                        f"Onshore wind ({wind_direction}){facing_phrase(coast)}: "
                        "choppy paddling"
                        if style == "kayak"
                        else f"Onshore wind ({wind_direction}){facing_phrase(coast)}"
                        " bringing murkier water"
                    ),
                )
            )

    # A tide turning within 45 minutes of sunrise or sunset: the water
    # starts moving in low light, the classic bite. (Tides turn about every
    # six hours, so a wider window would catch one most days.)
    # Today (*now* given) counts only a dawn or dusk that's still ahead: a
    # turn at this morning's sunrise is no help at 9 PM.
    if sun_times and not sun_times.polar and tide_turns:
        for edge, name in ((sun_times.sunrise, "dawn"), (sun_times.sunset, "dusk")):
            if now is not None and edge + _TIDE_TURN_WINDOW < now:
                continue
            if any(abs(turn - edge) <= _TIDE_TURN_WINDOW for turn in tide_turns):
                score += 3
                factors.append(
                    ScoreFactor(
                        impact=3,
                        description=f"Tide turns near {name}: moving water in low light",
                    )
                )
                break

    if tide_strength is not None:
        if tide_strength >= 1.2 and profile.big_tide_points:
            score += profile.big_tide_points
            factors.append(
                ScoreFactor(
                    impact=profile.big_tide_points,
                    description=(
                        "Big tides: strong currents to paddle against"
                        if profile.big_tide_points < 0
                        else "Big tides: strong moving water"
                    ),
                )
            )
        elif tide_strength <= 0.7 and profile.small_tide_points:
            score += profile.small_tide_points
            factors.append(
                ScoreFactor(
                    impact=profile.small_tide_points,
                    description=(
                        "Small tides: easy currents"
                        if profile.small_tide_points > 0
                        else "Small tides: weak current"
                    ),
                )
            )

    if (
        max_current_kt is not None
        and max_current_kt >= _STRONG_CURRENT_KT
        and profile.strong_current_points
    ):
        score += profile.strong_current_points
        factors.append(
            ScoreFactor(
                impact=profile.strong_current_points,
                description=(
                    f"Strong tidal current (up to {max_current_kt:g} kt): hard paddling"
                    if profile.strong_current_points < 0
                    else f"Strong tidal current (up to {max_current_kt:g} kt) moving bait"
                ),
            )
        )

    # How good the season is right now: the fish that are in season and in
    # their best water today, as (working, picks) -- working picks score
    # Good or better, picks is everything in range. Relative to the season,
    # so a January day full of winter fish isn't marked down for being
    # cold. Without it (no guidance), the old fixed water-temperature bands.
    if fish_in_season is not None:
        working, picks = fish_in_season
        temp_label = (
            f" at {water_temperature.value:.0f}°F"
            if water_temperature is not None
            else ""
        )
        if working >= 3:
            score += 6
            factors.append(
                ScoreFactor(
                    impact=6,
                    description=f"Good season: {working} fish in their best water{temp_label}",
                )
            )
        elif working >= 1:
            score += 2
            factors.append(
                ScoreFactor(
                    impact=2,
                    description=f"{working} fish in their best water{temp_label}",
                )
            )
        elif picks >= 1:
            score -= 2
            factors.append(
                ScoreFactor(
                    impact=-2,
                    description=f"Slow season: few fish in their best water{temp_label}",
                )
            )
        else:
            score -= 6
            factors.append(
                ScoreFactor(
                    impact=-6, description=f"Almost nothing in season{temp_label}"
                )
            )
        if water_temperature is not None and not water_temperature.is_fallback:
            score += 1
    elif water_temperature is not None:
        temp_f = water_temperature.value
        if 58 <= temp_f <= 78:
            score += 6
            factors.append(
                ScoreFactor(impact=6, description=f"Ideal water temp ({temp_f:.0f}°F)")
            )
        elif 50 <= temp_f < 58 or 78 < temp_f <= 84:
            score += 2
            factors.append(
                ScoreFactor(impact=2, description=f"Fair water temp ({temp_f:.0f}°F)")
            )
        else:
            score -= 4
            factors.append(
                ScoreFactor(
                    impact=-4, description=f"Off-peak water temp ({temp_f:.0f}°F)"
                )
            )
        if not water_temperature.is_fallback:
            score += 1

    # Today's score covers the rest of today, so a dawn or dusk bite still
    # to come counts the same at noon as at 5 PM; one that's over doesn't.
    if now and sun_times and not sun_times.polar:
        for edge, name in ((sun_times.sunrise, "Dawn"), (sun_times.sunset, "Dusk")):
            if now > edge + _DAWN_DUSK_WINDOW:
                continue
            score += 4
            factors.append(
                ScoreFactor(
                    impact=4,
                    description=(
                        f"{name} bite window"
                        if now >= edge - _DAWN_DUSK_WINDOW
                        else f"{name} bite window still to come"
                    ),
                )
            )

    if solunar:
        score += _SOLUNAR_RATING_BONUS.get(solunar.rating.value, 0)
        if solunar.rating.value == "Excellent":
            factors.append(
                ScoreFactor(impact=8, description="Major feeding window (solunar)")
            )
        elif solunar.rating.value == "Good":
            factors.append(ScoreFactor(impact=4, description="Good solunar period"))
        elif solunar.rating.value == "Poor":
            factors.append(ScoreFactor(impact=-6, description="Weak solunar period"))

        illum = solunar.illumination_pct
        if 40 <= illum <= 85:
            score += 2
        elif illum < 10 or illum > 95:
            score += 1

    if pressure_trend:
        # The pre-front bite is before the weather turns: once the wind is
        # strong or storms are here, falling pressure is just the storm.
        if (
            pressure_trend.startswith("falling")
            and wind_max <= _WIND_STRONG_KT
            and not storms
        ):
            score += 4
            factors.append(
                ScoreFactor(
                    impact=4,
                    description="Falling pressure: fish often feed ahead of a front",
                )
            )
        elif pressure_trend == "rising rapidly":
            score -= 6
            factors.append(
                ScoreFactor(
                    impact=-6,
                    description="Pressure rising fast behind a front: the bite often slows",
                )
            )
        elif pressure_trend.startswith("rising"):
            score -= 2
            factors.append(
                ScoreFactor(impact=-2, description="Rising pressure after a front")
            )

    if water_temperature is not None and water_temp_normal_f is not None:
        below = water_temp_normal_f - water_temperature.value
        if below >= 5:
            score -= 5
            factors.append(
                ScoreFactor(
                    impact=-5,
                    description=f"Water {below:.0f}°F colder than normal: a cold snap slows the bite",
                )
            )

    # Gusts well above the forecast range: hard casting, a bowed line.
    if wind_gust_kt is not None and wind_gust_kt >= 25 and wind_gust_kt > wind_max + 5:
        score -= 4
        factors.append(
            ScoreFactor(impact=-4, description=f"Gusts to {wind_gust_kt:.0f} kt")
        )

    # Long-period groundswell (12 s+) of any size breaks hard on the beach:
    # heavy shorebreak that rolls sinkers and tangles lines.
    big_groundswell = [
        (height, period)
        for height, period in swell or []
        if period >= 12 and height >= 3
    ]
    if big_groundswell and profile.groundswell_points:
        height, period = max(big_groundswell)
        score += profile.groundswell_points
        factors.append(
            ScoreFactor(
                impact=profile.groundswell_points,
                description=(
                    f"{height:g} ft groundswell at {period} s: big, powerful swell"
                    if profile.wave_noun == "seas"
                    else f"{height:g} ft groundswell at {period} s: heavy shorebreak"
                ),
            )
        )

    # Short, steep seas: 4 ft at 5 s pounds a boat where 4 ft at 10 s
    # rolls under it. Steepness is height over deep-water wavelength
    # (5.12 x period squared, in feet); from about 1 in 45 it's close-set
    # chop. Afloat only (the beach's surf is scored above).
    steep = [
        (height, period)
        for height, period in swell or []
        if height >= 2 and period > 0 and height / (5.12 * period**2) >= STEEP_SEAS
    ]
    if steep and profile.steep_seas_points:
        height, period = max(steep)
        score += profile.steep_seas_points
        factors.append(
            ScoreFactor(
                impact=profile.steep_seas_points,
                description=(
                    f"Steep seas ({height:g} ft at {period} s): "
                    "close together, a rougher ride than the height says"
                ),
            )
        )

    # Rip currents are a danger in the water: surf and wading only.
    risk = (rip_current_risk or "").lower() if profile.rip_current else ""
    if risk.startswith("high"):
        score -= 4
        factors.append(
            ScoreFactor(
                impact=-4, description="High rip current risk: stay out of the water"
            )
        )
    elif risk.startswith("moderate"):
        score -= 1
        factors.append(ScoreFactor(impact=-1, description="Moderate rip current risk"))

    if air_temp_f is not None and air_temp_f <= 32:
        score -= 3
        factors.append(
            ScoreFactor(
                impact=-3,
                description=f"Freezing air ({air_temp_f:.0f}°F): iced guides, cold hands",
            )
        )

    # Cloud cover: fish feed more boldly without bright sun on the water.
    if sky == "cloudy":
        score += 3
        factors.append(
            ScoreFactor(
                impact=3,
                description="Overcast: fish often feed more boldly out of the glare",
            )
        )
    elif sky == "snow":
        score -= 6
        factors.append(
            ScoreFactor(impact=-6, description="Snow or ice in the forecast")
        )

    # A quick drop (upwelling, a front stirring the water) often slows fish
    # for a day or two; cool water warming up often wakes them. In hot
    # summer water a cool-down is relief, not a shock, so it doesn't count.
    if water_temp_change_24h is not None:
        if water_temp_change_24h <= -3 and (
            water_temperature is None or water_temperature.value < 78
        ):
            score -= 5
            factors.append(
                ScoreFactor(
                    impact=-5,
                    description=f"Water dropped {-water_temp_change_24h:g}°F since yesterday: fish often slow down",
                )
            )
        elif (
            water_temp_change_24h >= 2
            and water_temperature is not None
            and water_temperature.value < 70
        ):
            score += 3
            factors.append(
                ScoreFactor(
                    impact=3,
                    description=f"Water warmed {water_temp_change_24h:g}°F since yesterday: fish often turn on",
                )
            )

    if precip_pct is not None and precip_pct >= 60 and not storms:
        score -= 3
        factors.append(
            ScoreFactor(impact=-3, description=f"Rain likely ({precip_pct}%)")
        )
    # *storm_hours* ("7 PM-11 PM") names when, from the hourly forecast.
    when = f" {storm_hours}" if storm_hours else ""
    if storms:
        score -= 15
        factors.append(
            ScoreFactor(
                impact=-15,
                description=(
                    f"Thunderstorms likely{when}"
                    if when
                    else "Thunderstorms in the forecast"
                ),
            )
        )
    elif storm_chance == "chance":
        score -= 6
        factors.append(
            ScoreFactor(impact=-6, description=f"A chance of thunderstorms{when}")
        )
    elif storm_chance == "slight":
        score -= 2
        factors.append(
            ScoreFactor(
                impact=-2, description=f"A slight chance of thunderstorms{when}"
            )
        )

    dangerous: str | None = None
    for event in alerts or []:
        low = event.lower()
        if any(name in low for name in _DANGEROUS_ALERTS):
            dangerous = dangerous or event
            continue
        if "rip current" in low and (
            not profile.rip_current
            or any("rip current" in f.description.lower() for f in factors)
        ):
            continue  # not in the water, or the surf zone risk already counts
        if "beach hazards" in low and not profile.rip_current:
            continue  # a swimmer's warning: surf and wading only
        for name, impact, description in _HAZARD_ALERTS:
            impact = profile.alert_points.get(name, impact)
            if (
                impact
                and name in low
                and not any(f.description == description for f in factors)
            ):
                score += impact
                factors.append(ScoreFactor(impact=impact, description=description))
    if dangerous:
        factors.append(ScoreFactor(impact=-50, description=f"{dangerous} in effect"))

    score = max(float(SCORE_FLOOR), min(100.0, score))
    # Safety caps: a dangerous alert makes the day Poor; thunderstorms
    # keep it out of Fair or better, whatever the fish are doing.
    if dangerous:
        score = min(score, _VERDICT_CHALLENGING - 1)
    uncapped = score
    if storms and not dangerous:
        score = min(score, _VERDICT_FAIR - 1)
    # Big surf: 9-14 ft seas at Brookings were rating Good for surf
    # fishing because calm wind and a strong bite made up the points.
    if profile.surf_cap and wave_range is not None:
        if wave_range[1] > _SURF_POOR_FT:
            score = min(score, _VERDICT_CHALLENGING - 1)
            uncapped = min(uncapped, _VERDICT_CHALLENGING - 1)
        elif wave_range[1] > _WAVE_HEAVY_FT:
            score = min(score, _VERDICT_FAIR - 1)
            uncapped = min(uncapped, _VERDICT_FAIR - 1)
    storm_cap_from = round(uncapped) if round(uncapped) > round(score) else None
    if score >= _VERDICT_EXCELLENT:
        verdict = ScoreVerdict.EXCELLENT
    elif score >= _VERDICT_GOOD:
        verdict = ScoreVerdict.GOOD
    elif score >= _VERDICT_FAIR:
        verdict = ScoreVerdict.FAIR
    elif score >= _VERDICT_CHALLENGING:
        verdict = ScoreVerdict.CHALLENGING
    else:
        verdict = ScoreVerdict.POOR

    factors.sort(key=lambda f: -abs(f.impact))
    summary = _summary(factors[:4])

    return ForecastScore(
        score=round(score),
        verdict=verdict,
        factors=factors,
        summary=summary,
        storm_cap_from=storm_cap_from,
    )
