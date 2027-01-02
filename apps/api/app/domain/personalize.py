"""Personalize a forecast envelope with the signed-in user's fishing profile
(restored from the original app, where the profile shaped the dashboard).

The cached envelope is shared by everyone, so personalization is an
overlay applied per request on a copy -- it never changes the cache.

- Comfort limits (`wind_threshold_kt`, `surf_threshold_ft`, plus
  `rain_limit_pct` and `min_air_temp_f` for the day's rain chance and
  high): a day over any limit gets a `over_comfort_limit` warning and its verdict drops
  one level, as the original did ("the rating downgrades and flags any day
  that exceeds your limits"). The score itself is left as computed, and the
  reason is added to the summary so the downgrade is never silent.
- Target groups (`target_groups`): picks in a group the user fishes for get
  `_TARGET_BONUS` points and a "matches what you fish for" reason, and
  "What's biting" is re-ranked -- the original's target filter, softened to
  a boost so a slow day for your fish still shows what *is* biting.
  "Pack for today" is rebuilt from the re-ranked picks.
- Gear (`uses_lures`, `uses_live_bait`, `uses_cut_bait`): "Pack for today"
  drops lure rows for someone who never uses lures, and bait rows for
  someone who uses neither live nor cut bait. A lure or fly angler (see
  `lure_only`) also sees fish the catalogue says are caught on bait moved
  down "What's biting", marked `bait_mostly` with a reason.
- Favorite fish (`favorite_species`, the Fish guide's "My fish"): any of
  them biting here today (scored as usual, from any list) lead "What's
  biting", boosted `_FAVORITE_BONUS` points with a "One of your fish" reason.
- Experience: beginners get a "Start simple" row in "Pack for today".
- Usual times + tide preference (`fishing_times`, `tide_preference`):
  `hourly_outlook.your_window` -- the best stretch of the day inside the
  user's usual hours, on their preferred tide when the day has one.
"""

from __future__ import annotations

import re
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from typing import Any

from app.domain.guidance import (
    GOOD_SCORE,
    MAX_PICKS,
    PRIME_SCORE,
    GuidanceTier,
    SpeciesPick,
    apply_residency,
    build_fishing_guidance,
    build_pack_for_today,
    load_catalogue,
    rate_picks_for_day,
    takes_fly,
    with_time_of_day,
)
from app.domain.models import ForecastEnvelope, Warning, WarningSeverity
from app.domain.outlook import (
    FOG_WINDOW_NOTE,
    STORM_WINDOW_NOTE,
    THUNDER_PCT,
    fog_spans,
    over_spans,
    window_overlaps,
)
from app.domain.preferences import PreferencesOut
from app.domain.scoring import (
    _VERDICT_CHALLENGING,
    _VERDICT_EXCELLENT,
    _VERDICT_FAIR,
    _VERDICT_GOOD,
    SCORE_FLOOR,
    SHORE_STYLES,
    STYLE_PROFILES,
)
from app.infra.timezones import safe_zone

_TARGET_BONUS = 10
_FAVORITE_BONUS = 15

_TARGET_LABELS = {
    "bottom": "bottom fish",
    "pelagic": "fast-moving fish",
    "structure": "structure fish",
    "gamefish": "big gamefish",
    "inshore_slam": "the inshore slam",
    "salmon": "salmon and steelhead",
    "flatfish": "flatfish",
    "rockfish": "rockfish and lingcod",
}

# Local hours each usual-time answer covers when the day's sunrise and
# sunset aren't known (polar days, old cached outlooks).
TIME_HOURS: dict[str, set[int]] = {
    "dawn": {5, 6, 7},
    "morning": {8, 9, 10, 11},
    "afternoon": {12, 13, 14, 15, 16},
    "evening": {17, 18, 19, 20},
    "night": {21, 22, 23, 0, 1, 2, 3, 4},
}


@lru_cache(maxsize=1)
def _boat_only_ids() -> frozenset[str]:
    """Fish only caught from a boat: the catalogue's boat fish and anything
    that lives only in federal waters offshore."""
    return frozenset(
        s["id"]
        for s in load_catalogue()
        if s.get("access") == "boat" or s.get("federal_waters_only")
    )


_BOAT_KINDS = {"inshore"}


# A boat fish's rig that says it's offshore fishing: deep-drop gear, an
# electric reel, an offshore trolling spread, offshore banks or a party boat.
_OFFSHORE_RIG_RE = re.compile(
    r"deep[- ]?drop|electric reel|party boat|deep[- ]?water|\boffshore\b",
    re.IGNORECASE,
)
# "at 150-400 ft": the depths the rig names, shallow end and deep end.
_RIG_DEPTH_RE = re.compile(
    r"\b(\d{2,4})\s*(?:-|to|–)\s*(\d{2,4})\s*ft\b", re.IGNORECASE
)
_SINKER_OZ_RE = re.compile(r"(\d+)\s*(?:-\s*(\d+))?\s*oz", re.IGNORECASE)
# A fish is offshore fishing, not an inshore boat's, when its rig starts
# this deep (ft), reaches this deep, or needs this much lead to get down.
OFFSHORE_DEPTH_FT = 150
OFFSHORE_DEEP_END_FT = 400
OFFSHORE_SINKER_OZ = 20
# Blue-water fish whose rig text doesn't say so: trolled or chased well
# off the beach, a different trip from an inshore boat's.
_OFFSHORE_EXTRA = frozenset(
    {
        "pacific-bluefin-tuna",
        "cusk",
        "blackfin-tuna",
        "mahi-mahi-dolphinfish",
        "wahoo",
        "black-marlin",
        "striped-marlin",
        "pacific-sailfish",
        "shortbill-spearfish",
        "longbill-spearfish",
        "oceanic-bonito",
        "rainbow-runner",
        "humboldt-squid",
    }
)


def _is_offshore_fish(species: dict[str, Any]) -> bool:
    if species.get("federal_waters_only") or species["id"] in _OFFSHORE_EXTRA:
        return True
    if species.get("access") != "boat":
        return False
    rig = str(species.get("rig") or "")
    if _OFFSHORE_RIG_RE.search(rig):
        return True
    depth = _RIG_DEPTH_RE.search(rig)
    if depth is not None and (
        int(depth.group(1)) >= OFFSHORE_DEPTH_FT
        or int(depth.group(2)) >= OFFSHORE_DEEP_END_FT
    ):
        return True
    ounces = [
        int(high or low)
        for low, high in _SINKER_OZ_RE.findall(str(species.get("sinker") or ""))
    ]
    return bool(ounces) and max(ounces) >= OFFSHORE_SINKER_OZ


@lru_cache(maxsize=1)
def _federal_only_ids() -> frozenset[str]:
    """Offshore fish: federal-waters fish (tunas, billfish, tilefish) and
    boat fish fished deep or far out (deep-drop rockfish and snappers,
    offshore trolling): out of reach of an inshore boat."""
    return frozenset(s["id"] for s in load_catalogue() if _is_offshore_fish(s))


def unreachable_ids(fishing_kinds: set[str]) -> frozenset[str]:
    """Fish this angler can't get to the way they fish: boat-only fish
    without a boat, and federal-waters fish (miles offshore) for everyone:
    the app is for inshore fishing."""
    if fishing_kinds & _BOAT_KINDS:
        return _federal_only_ids()
    return _boat_only_ids()


def without_boat_release(
    recommendations: dict[str, Any], fishing_kinds: set[str] | None = None
) -> dict[str, Any]:
    """*recommendations* minus fish in "Catch and release only right now"
    the angler can't reach: from shore (signed-out visitors included), no
    boat-only fish; from an inshore boat, no federal-waters fish."""
    release = recommendations.get("release_species") or []
    out_of_reach = unreachable_ids(fishing_kinds or set())
    reachable = [pick for pick in release if pick.get("id") not in out_of_reach]
    if len(reachable) == len(release):
        return recommendations
    return {**recommendations, "release_species": reachable}


_SHORTLISTS = (("species", "more_species"), ("boat_species", "more_boat_species"))


def _with_shortlist(recommendations: dict[str, Any]) -> dict[str, Any]:
    """Each list run on through its shortlist (and no shortlist left)."""
    out = dict(recommendations)
    for top, more in _SHORTLISTS:
        extra = out.pop(more, None) or []
        if extra:
            seen = {pick["id"] for pick in out.get(top) or []}
            out[top] = [
                *(out.get(top) or []),
                *(pick for pick in extra if pick["id"] not in seen),
            ]
    return out


def cut_to_top(recommendations: dict[str, Any]) -> dict[str, Any]:
    """Each list cut back to the top MAX_PICKS (release list included: fish
    the shortlist moved there come after the ones already on it)."""
    out = dict(recommendations)
    if out.get("release_species"):
        # Fish people are reporting here first: they're the ones named.
        out["release_species"] = sorted(
            out["release_species"],
            key=lambda pick: bool(pick.get("seen_nearby")),
            reverse=True,
        )
    for key in ("species", "boat_species", "release_species"):
        if len(out.get(key) or []) > MAX_PICKS:
            out[key] = out[key][:MAX_PICKS]
    for _, more in _SHORTLISTS:
        out.pop(more, None)
    return out


def without_offshore_notices(conditions: dict[str, Any]) -> dict[str, Any]:
    """*conditions* minus federal notices for highly migratory species
    (tunas, billfish, pelagic sharks: quota transfers, permit categories),
    which are for offshore boats, not this app. Reef-fish and other notices
    stay."""
    notices = conditions.get("fishery_notices") or []
    kept = [
        notice
        for notice in notices
        if "highly migratory" not in str(notice.get("fishery", "")).lower()
    ]
    if len(kept) == len(notices):
        return conditions
    return {**conditions, "fishery_notices": kept}


_TAG_RANK = {"low": 0, "med": 1, "high": 2, "prime": 3}

_VERDICT_ORDER = ["Poor", "Challenging", "Fair", "Good", "Excellent"]


def _downgrade(verdict: str) -> str:
    if verdict not in _VERDICT_ORDER:
        return verdict
    return _VERDICT_ORDER[max(0, _VERDICT_ORDER.index(verdict) - 1)]


def main_style(prefs: PreferencesOut) -> str | None:
    """The way this angler mainly fishes: the first of their fishing types
    (Preferences' "Mainly fish from" moves it to the front)."""
    for kind in prefs.fishing_types or []:
        return str(getattr(kind, "value", kind))
    return None


def _score_for_style(
    conditions: dict[str, Any], prefs: PreferencesOut
) -> dict[str, Any]:
    """*conditions* with the day scored for the angler's main fishing style
    (`score.style`), and `style_hint` when another style they fish has a
    better day ("Rough for surf, but a good pier day"). Envelopes cached
    before per-style scores existed are returned unchanged."""
    by_style: dict[str, Any] = conditions.get("score_by_style") or {}
    style = main_style(prefs)
    if not style or style not in by_style:
        return conditions
    out = dict(conditions)
    out["score"] = {**by_style[style], "style": STYLE_PROFILES[style].label}
    # Every outlook day rated for this style too ("Today" is the headline
    # itself, which assembly copies in).
    days = list(out.get("days") or [])
    for index, day in enumerate(days):
        styled = (day.get("score_by_style") or {}).get(style)
        if index == 0:
            styled = {
                "score": out["score"].get("score"),
                "verdict": out["score"].get("verdict"),
            }
        if styled:
            days[index] = {
                **day,
                "score": styled.get("score"),
                "verdict": styled.get("verdict"),
            }
        # The day's "Go..." window for this style too.
        windows = day.get("best_window_by_style") or {}
        if style in windows:
            days[index] = {**days[index], "best_window": windows[style]}
    if days:
        out["days"] = days

    def rank(verdict: str | None) -> int:
        return _VERDICT_ORDER.index(verdict) if verdict in _VERDICT_ORDER else -1

    mine = rank(out["score"].get("verdict"))
    others = [
        (rank(by_style[kind].get("verdict")), kind)
        for kind in (str(getattr(k, "value", k)) for k in prefs.fishing_types or [])
        if kind != style and kind in by_style
    ]
    best = max(others, default=None)
    # Only worth saying when the other day is actually decent.
    if best and best[0] > mine and best[0] >= _VERDICT_ORDER.index("Fair"):
        out["style_hint"] = {
            "style": STYLE_PROFILES[best[1]].label,
            "verdict": by_style[best[1]].get("verdict"),
            "score": by_style[best[1]].get("score"),
        }
    return out


def hours_for_style(hourly: dict[str, Any], style: str | None) -> dict[str, Any]:
    """*hourly* (the day's hourly outlook) with each hour's level, tag,
    peak and reasons as *style* sees them (`styles`), so the timeline and
    "your window" follow the way the angler fishes. Unchanged for surf,
    no style, or an outlook cached before per-style hours."""
    by_style = (hourly.get("styles") or {}).get(style or "")
    out = dict(hourly)
    # Only one way of fishing is shown: the rest stay in the cache.
    out.pop("styles", None)
    if (
        not by_style
        or style == "surf"
        or len(by_style) != len(hourly.get("hours") or [])
    ):
        return out
    out["hours"] = [
        {
            **hour,
            "level": mine["level"],
            "tag": mine["tag"],
            "peak": mine["peak"],
            "reasons": mine["reasons"],
        }
        for hour, mine in zip(hourly["hours"], by_style, strict=True)
    ]
    out["style"] = STYLE_PROFILES[style].label if style in STYLE_PROFILES else style
    return out


# How wind changes the day for each way of fishing that feels it more
# than the style's own scoring does, by the top of the wind range (kt):
# (up to, points, why). Bait on the bottom, floats, jigging, trolling and
# catching bait don't get any: the style's wind points already cover them.
_METHOD_WIND: dict[str, list[tuple[float, float, str]]] = {
    # A fly line is the weight being cast: wind knocks it down sooner
    # than a lure.
    "fly": [
        (10, 0, ""),
        (15, -6, "breezy for fly casting"),
        (20, -12, "hard fly casting"),
        (999, -20, "too windy for most fly casting"),
    ],
    "casting": [
        (15, 0, ""),
        (20, -5, "harder casting light lures"),
        (999, -10, "hard casting and line control with lures"),
    ],
    # A drift needs some wind (or current) to move the boat, and too much
    # sweeps it over the fish too fast.
    "drifting": [
        (3, -4, "too little wind to drift"),
        (18, 0, ""),
        (999, -6, "a fast drift"),
    ],
}


def method_wind(
    conditions: dict[str, Any] | None, prefs: PreferencesOut
) -> tuple[float, str] | None:
    """Points and plain words for how the day's wind suits the way this
    angler fishes, beyond what their fishing style's score already counts:
    a fly angler in 18 kt. With several ways of fishing, the one the wind
    suits best counts (someone who fly fishes and bottom fishes can
    switch), so any way that isn't listed in `_METHOD_WIND` means none.
    None when nothing changes or there's no wind forecast."""
    methods = [str(getattr(m, "value", m)) for m in prefs.fishing_methods or []]
    wind = (conditions or {}).get("wind_range_kt")
    if not methods or not wind:
        return None
    top = float(wind[1])
    best: tuple[float, str] | None = None
    for method in methods:
        bands = _METHOD_WIND.get(method)
        if bands is None:
            return None
        for limit, points, why in bands:
            if top <= limit:
                if best is None or points > best[0]:
                    best = (points, why)
                break
    if best is None or best[0] == 0:
        return None
    return best


def casting_wind_limit(prefs: PreferencesOut) -> float | None:
    """The most wind (kt) the way this angler fishes takes without
    losing points (`_METHOD_WIND`'s first band) when every way they fish
    is casting a fly or a lure; None otherwise (bait, trolling or a drift
    in the mix: the wind doesn't pick their hours)."""
    methods = [str(getattr(m, "value", m)) for m in prefs.fishing_methods or []]
    if not methods or any(m not in ("fly", "casting") for m in methods):
        return None
    return max(_METHOD_WIND[m][0][0] for m in methods)


def _apply_fog_limit(
    conditions: dict[str, Any], prefs: PreferencesOut, tz_name: str
) -> dict[str, Any]:
    """Each day's foggy stretches against the angler's own visibility limit
    (`min_visibility_nm`), hour by hour from the day's forecast, and its
    best window's fog note to match. Never the whole day: fog that burns
    off by 9 leaves the rest of it alone, and the rating is untouched."""
    limit = prefs.min_visibility_nm
    days = conditions.get("days")
    if not limit or not days:
        return conditions
    out_days: list[dict[str, Any]] = []
    for day in days:
        by_hour = {
            int(hour): float(nm)
            for hour, nm in (day.get("visibility_nm_by_hour") or {}).items()
        }
        if not by_hour:
            out_days.append(day)
            continue
        day_date = date.fromisoformat(str(day["date"]))
        spans = fog_spans(by_hour, day_date, tz_name, limit)
        window = day.get("best_window")
        if window:
            reasons = [r for r in window.get("reasons", []) if r != FOG_WINDOW_NOTE]
            start = datetime.fromisoformat(str(window["start"]))
            end = datetime.fromisoformat(str(window["end"]))
            if window_overlaps(start, end, spans):
                reasons.append(FOG_WINDOW_NOTE)
            window = {**window, "reasons": reasons}
        out_days.append(
            {
                **day,
                "fog": [span.model_dump(mode="json") for span in spans],
                "fog_limit_nm": limit,
                **({"best_window": window} if window else {}),
            }
        )
    return {**conditions, "days": out_days}


def _apply_hourly_limits(
    conditions: dict[str, Any], prefs: PreferencesOut, tz_name: str
) -> dict[str, Any]:
    """Each day's gusts against the angler's wind limit and waves against
    their surf limit, hour by hour from the grid forecast: the stretches
    over it are named, never the whole day, and the rating is untouched."""
    wind_limit = prefs.wind_threshold_kt
    surf_limit = prefs.surf_threshold_ft
    rain_limit = prefs.rain_limit_pct
    days = conditions.get("days")
    if not days or (not wind_limit and not surf_limit and not rain_limit):
        return conditions
    out_days: list[dict[str, Any]] = []
    for day in days:
        if not day.get("date"):
            out_days.append(day)
            continue
        day_date = date.fromisoformat(str(day["date"]))
        update: dict[str, Any] = {}
        gusts = {
            int(h): float(v) for h, v in (day.get("gust_kt_by_hour") or {}).items()
        }
        if wind_limit and gusts:
            spans = over_spans(gusts, day_date, tz_name, wind_limit)
            update["gusts"] = [span.model_dump(mode="json") for span in spans]
            update["gust_limit_kt"] = wind_limit
        waves = {
            int(h): float(v) for h, v in (day.get("wave_ft_by_hour") or {}).items()
        }
        if surf_limit and waves:
            spans = over_spans(waves, day_date, tz_name, surf_limit)
            update["surf_over"] = [span.model_dump(mode="json") for span in spans]
            update["surf_limit_ft"] = surf_limit
        rain = {
            int(h): float(v) for h, v in (day.get("rain_pct_by_hour") or {}).items()
        }
        if rain_limit and rain:
            spans = over_spans(rain, day_date, tz_name, rain_limit)
            update["rain_over"] = [span.model_dump(mode="json") for span in spans]
            update["rain_limit_pct"] = rain_limit
        out_days.append({**day, **update})
    return {**conditions, "days": out_days}


def _verdict_for(score: float) -> str:
    for threshold, name in (
        (_VERDICT_EXCELLENT, "Excellent"),
        (_VERDICT_GOOD, "Good"),
        (_VERDICT_FAIR, "Fair"),
        (_VERDICT_CHALLENGING, "Challenging"),
    ):
        if score >= threshold:
            return name
    return "Poor"


def _as_datetime(value: Any) -> datetime:
    return value if isinstance(value, datetime) else datetime.fromisoformat(str(value))


# Thunderstorms likely, but only outside the angler's usual hours: no cap,
# and the line counts for this much instead of the full storm penalty.
_STORMS_ELSEWHERE_IMPACT = -6


def _apply_storm_hours(
    conditions: dict[str, Any], usual: set[int], today: date, tz_name: str
) -> dict[str, Any]:
    """*conditions* with today's thunderstorm cap lifted when the storm
    hours (the hourly forecast's, as the Week tab names them) all miss the
    angler's usual hours. Storms likely at 8 PM shouldn't cap the day of
    someone who fishes dawn and morning. Without usual hours or hourly
    storm data, the cap stays."""
    score = dict(conditions.get("score") or {})
    lifted_from = score.get("storm_cap_from")
    if not usual or lifted_from is None or score.get("score") is None:
        return conditions
    day = next(
        (d for d in conditions.get("days") or [] if d.get("date") == today.isoformat()),
        None,
    )
    spans = (day or {}).get("storms") or []
    if not spans:
        return conditions
    zone = safe_zone(tz_name)
    stormy: set[int] = set()
    for span in spans:
        moment = _as_datetime(span["start"]).astimezone(zone)
        end = _as_datetime(span["end"]).astimezone(zone)
        while moment < end:
            stormy.add(moment.hour)
            moment += timedelta(hours=1)
    if not stormy or stormy & usual:
        return conditions
    factors = []
    gained = 0
    for factor in score.get("factors") or []:
        description = str(factor.get("description") or "")
        if description.startswith("Thunderstorms"):
            gained = _STORMS_ELSEWHERE_IMPACT - int(factor.get("impact") or 0)
            factor = {
                **factor,
                "impact": _STORMS_ELSEWHERE_IMPACT,
                "description": f"{description}, outside your usual hours",
            }
        factors.append(factor)
    new = max(SCORE_FLOOR, min(100, lifted_from + gained))
    score.update(
        score=new,
        verdict=_verdict_for(new),
        factors=sorted(factors, key=lambda f: -abs(f["impact"])),
        storm_cap_from=None,
    )
    return {**conditions, "score": score}


# Rough enough to make a new angler's day harder (casting, holding bottom,
# reading the water), when they haven't set their own limit for it.
_BEGINNER_WIND_KT = 20.0
_BEGINNER_SHORE_WAVES_FT = 5.0
_BEGINNER_SEAS_FT = 4.0
_BEGINNER_IMPACT = -5


def _apply_beginner(
    conditions: dict[str, Any], prefs: PreferencesOut
) -> dict[str, Any]:
    """*conditions* with today's score marked down a little for an angler
    who's just starting out when it's rough (wind from 20 kt, near-shore
    waves from 5 ft, or seas from 4 ft on a boat or kayak), with the
    reason. Skipped for whatever they've set a comfort limit on: their
    own limit already speaks for them."""
    if str(getattr(prefs.experience, "value", prefs.experience)) != "beginner":
        return conditions
    score = dict(conditions.get("score") or {})
    if score.get("score") is None or score.get("verdict") not in _VERDICT_ORDER:
        return conditions
    rough: list[str] = []
    wind = conditions.get("wind_range_kt")
    if not prefs.wind_threshold_kt and wind and float(wind[1]) >= _BEGINNER_WIND_KT:
        rough.append(f"wind up to {float(wind[1]):g} kt")
    shore = str(score.get("style") or "surf") in SHORE_STYLES
    waves = (
        conditions.get("shore_wave_range_ft") if shore else None
    ) or conditions.get("wave_range_ft")
    limit = _BEGINNER_SHORE_WAVES_FT if shore else _BEGINNER_SEAS_FT
    if not prefs.surf_threshold_ft and waves and float(waves[1]) >= limit:
        rough.append(
            f"{'waves near shore' if shore else 'seas'} up to {float(waves[1]):g} ft"
        )
    if not rough:
        return conditions
    new = max(SCORE_FLOOR, min(100, score["score"] + _BEGINNER_IMPACT))
    factor = {
        "impact": _BEGINNER_IMPACT,
        "description": f"Harder going for a newer angler ({' and '.join(rough)})",
    }
    score["factors"] = sorted(
        [*(score.get("factors") or []), factor], key=lambda f: -abs(f["impact"])
    )
    score["score"] = round(new)
    lowered = _verdict_for(new)
    if _VERDICT_ORDER.index(lowered) < _VERDICT_ORDER.index(score["verdict"]):
        score["verdict"] = lowered
    return {**conditions, "score": score}


def _apply_method_wind(
    conditions: dict[str, Any], prefs: PreferencesOut
) -> dict[str, Any]:
    """*conditions* with today's score, and each outlook day's, moved by
    `method_wind`, and the reason added to today's factors."""
    out = dict(conditions)
    found = method_wind(out, prefs)
    score = dict(out.get("score") or {})
    if (
        found
        and score.get("score") is not None
        and score.get("verdict") in _VERDICT_ORDER
    ):
        points, why = found
        wind = out["wind_range_kt"]
        new = max(SCORE_FLOOR, min(100, score["score"] + points))
        factor = {
            "impact": points,
            "description": f"Wind up to {wind[1]:g} kt: {why}",
        }
        score["factors"] = sorted(
            [*(score.get("factors") or []), factor], key=lambda f: -abs(f["impact"])
        )
        score["score"] = round(new)
        # Never raises a verdict a cap (storms, big surf) held down.
        lowered = _verdict_for(new)
        if _VERDICT_ORDER.index(lowered) < _VERDICT_ORDER.index(score["verdict"]):
            score["verdict"] = lowered
        out["score"] = score
    days = list(out.get("days") or [])
    for index, day in enumerate(days):
        if index == 0:
            if found and out.get("score"):
                days[0] = {
                    **day,
                    "score": out["score"].get("score"),
                    "verdict": out["score"].get("verdict"),
                    "method_wind": found[1],
                }
            continue
        day_found = method_wind(day, prefs)
        if (
            day_found
            and day.get("score") is not None
            and day.get("verdict") in _VERDICT_ORDER
        ):
            new = max(SCORE_FLOOR, min(100, day["score"] + day_found[0]))
            lowered = _verdict_for(new)
            days[index] = {
                **day,
                "score": round(new),
                "verdict": lowered
                if _VERDICT_ORDER.index(lowered) < _VERDICT_ORDER.index(day["verdict"])
                else day["verdict"],
                "method_wind": day_found[1],
            }
    if days:
        out["days"] = days
    return out


_SEASON_PREFIXES = (
    "Good season:",
    "Slow season:",
    "Almost nothing in season",
)


def _is_season_factor(description: str) -> bool:
    return description.startswith(_SEASON_PREFIXES) or bool(
        re.match(r"\d+ fish in their best water", description)
    )


def _target_season(
    recommendations: dict[str, Any] | None,
    targets: set[str],
    fishing: set[str],
    releases: bool = False,
) -> tuple[int, int, int] | None:
    """(in their best water, in season) among the fish the angler fishes
    for, out of every fish in season here (`season_fish`, not just the top
    picks); boat fish only for an inshore boat, and never ones it can't
    reach. A catch-and-release angler counts fish closed to keeping too;
    for anyone else those are the third number (closed to keeping). None
    when there's nothing to count."""
    if not recommendations or not targets or "season_fish" not in recommendations:
        return None
    far = unreachable_ids(fishing) if fishing else frozenset()
    mine = [
        p
        for p in recommendations.get("season_fish") or []
        if set(p.get("targets") or []) & targets
        and p["id"] not in far
        and (not p.get("boat") or "inshore" in fishing)
    ]
    open_ = [p for p in mine if releases or not p.get("release_only")]
    closed = len(mine) - len(open_)
    return sum(1 for p in open_ if p["score"] >= GOOD_SCORE), len(open_), closed


def _season_factor(working: int, picks: int, closed: int, temp: str) -> tuple[int, str]:
    if working >= 3:
        return (
            6,
            f"Good season for what you fish for: {working} in their best water{temp}",
        )
    if working >= 1:
        return 2, f"{working} of what you fish for in their best water{temp}"
    if picks >= 1:
        return -2, f"Slow season for what you fish for: few in their best water{temp}"
    if closed:
        return (
            -6,
            "What you fish for is closed to keeping here now (catch and release only)",
        )
    return -6, "Little of what you fish for is in season here now"


def _apply_target_season(
    conditions: dict[str, Any],
    recommendations: dict[str, Any] | None,
    prefs: PreferencesOut,
) -> dict[str, Any]:
    """The score's season line counts the fish in the angler's target
    groups, not every fish at the spot: "Good season: 6 fish" means little
    to a flounder angler when none of the six are flounder."""
    targets = {str(getattr(g, "value", g)) for g in prefs.target_groups or []}
    fishing = {str(getattr(k, "value", k)) for k in prefs.fishing_types or []}
    keep = str(getattr(prefs.keep_fish, "value", prefs.keep_fish or ""))
    counted = _target_season(
        recommendations, targets, fishing, releases=keep == "release"
    )
    score = dict(conditions.get("score") or {})
    factors = list(score.get("factors") or [])
    old = next(
        (f for f in factors if _is_season_factor(str(f.get("description") or ""))),
        None,
    )
    if counted is None or old is None or score.get("score") is None:
        return conditions
    water = conditions.get("water_temperature") or {}
    temp = f" at {water['value']:.0f}°F" if water.get("value") is not None else ""
    impact, description = _season_factor(*counted, temp)
    delta = impact - int(old["impact"])
    out = dict(conditions)
    score["factors"] = sorted(
        [
            {"impact": impact, "description": description} if f is old else f
            for f in factors
        ],
        key=lambda f: -abs(f["impact"]),
    )
    if delta:
        score["score"] = round(max(SCORE_FLOOR, min(100, score["score"] + delta)))
        # Like the other personal adjustments: lowers a verdict, never
        # lifts one a cap (storms, big surf) held down.
        if score.get("verdict") in _VERDICT_ORDER:
            lowered = _verdict_for(score["score"])
            if _VERDICT_ORDER.index(lowered) < _VERDICT_ORDER.index(score["verdict"]):
                score["verdict"] = lowered
        days = list(out.get("days") or [])
        for index, day in enumerate(days):
            if index == 0 or day.get("score") is None:
                continue
            new = round(max(SCORE_FLOOR, min(100, day["score"] + delta)))
            verdict = day.get("verdict")
            if verdict in _VERDICT_ORDER:
                lowered = _verdict_for(new)
                if _VERDICT_ORDER.index(lowered) < _VERDICT_ORDER.index(verdict):
                    verdict = lowered
            days[index] = {**day, "score": new, "verdict": verdict}
        if days:
            days[0] = {
                **days[0],
                "score": score["score"],
                "verdict": score.get("verdict"),
            }
            out["days"] = days
    out["score"] = score
    return out


def comfort_breaches(
    conditions: dict[str, Any] | None,
    prefs: PreferencesOut,
    usual_hours: set[int] | None = None,
) -> list[str]:
    """Plain-language reasons the day exceeds the user's limits (by the high
    end of the forecast range, the conservative reading). *conditions* is
    the day's conditions or one outlook day; rain chance and the day's
    high come from the day itself (`precip_pct`, `high_f`), or for today's
    conditions from its first outlook day. With *usual_hours* (the local
    hours they usually fish) and an hour-by-hour forecast for the day,
    rain and cold are judged on those hours: rain due overnight doesn't
    mark a morning trip, and a mild afternoon doesn't hide a cold dawn."""
    if not conditions:
        return []
    reasons: list[str] = []
    day = conditions
    if "high_f" not in day and conditions.get("days"):
        day = conditions["days"][0]
    wind = conditions.get("wind_range_kt")
    if (
        prefs.wind_threshold_kt is not None
        and wind
        and wind[1] > prefs.wind_threshold_kt
    ):
        reasons.append(
            f"wind up to {wind[1]:g} kt (your limit {prefs.wind_threshold_kt:g} kt)"
        )
    # From shore the limit is the waves at the beach; afloat, the seas.
    shore = (main_style(prefs) or "surf") in SHORE_STYLES
    waves = (shore and conditions.get("shore_wave_range_ft")) or conditions.get(
        "wave_range_ft"
    )
    if (
        prefs.surf_threshold_ft is not None
        and waves
        and waves[1] > prefs.surf_threshold_ft
    ):
        noun = (
            "waves near shore"
            if shore and conditions.get("shore_wave_range_ft")
            else "surf"
            if shore
            else "seas"
        )
        reasons.append(
            f"{noun} up to {waves[1]:g} ft (your limit {prefs.surf_threshold_ft:g} ft)"
        )
    rain_hours = _in_usual_hours(day.get("rain_pct_by_hour"), usual_hours)
    rain = max(rain_hours) if rain_hours else day.get("precip_pct")
    if (
        prefs.rain_limit_pct is not None
        and rain is not None
        and rain > prefs.rain_limit_pct
    ):
        where = " in your usual hours" if rain_hours else ""
        reasons.append(
            f"{rain:.0f}% chance of rain{where} (your limit {prefs.rain_limit_pct}%)"
        )
    temp_hours = _in_usual_hours(day.get("temp_f_by_hour"), usual_hours)
    warmest = max(temp_hours) if temp_hours else day.get("high_f")
    if (
        prefs.min_air_temp_f is not None
        and warmest is not None
        and warmest < prefs.min_air_temp_f
    ):
        reasons.append(
            (
                f"{warmest:.0f}°F at most in your usual hours"
                if temp_hours
                else f"a high of {warmest:.0f}°F"
            )
            + f" (your limit {prefs.min_air_temp_f:.0f}°F)"
        )
    return reasons


def _in_usual_hours(
    by_hour: dict[Any, Any] | None, usual_hours: set[int] | None
) -> list[float]:
    """The day's hourly values in the hours they usually fish; empty when
    either is missing, so the day's own figure is used instead."""
    if not by_hour or not usual_hours:
        return []
    return [float(v) for h, v in by_hour.items() if int(h) in usual_hours]


def usual_hours_for(prefs: PreferencesOut, outlook: dict[str, Any] | None) -> set[int]:
    """The local hours their usual times cover (empty without any)."""
    if not prefs.fishing_times:
        return set()
    by_time = time_hours(outlook or {})
    hours: set[int] = set()
    for time in prefs.fishing_times:
        hours |= by_time.get(str(getattr(time, "value", time)), set())
    return hours


def _tier(score: float) -> str:
    if score >= PRIME_SCORE:
        return GuidanceTier.PRIME.value
    if score >= GOOD_SCORE:
        return GuidanceTier.GOOD.value
    return GuidanceTier.FAIR.value


_BAIT_METHODS = frozenset({"bottom", "float", "drifting"})
# The catalogue's own wording for a fish that's caught on bait, not lures:
# "Not a lure target", "Rarely taken on lures", "Primarily caught on bait",
# "N/A" (crabs and bait fish) and the like, always at the start of the text.
_BAIT_MOSTLY = re.compile(
    r"^\s*(?:not\s+a\s+(?:primary\s+)?(?:lure\s+)?target|not\s+(?:typically|usually|"
    r"commonly|often)\s+(?:targeted\s+with\s+lures|lure[- ]caught)|rarely|seldom|"
    r"primarily\s+(?:caught\s+on\s+)?bait|n/a\b)",
    re.IGNORECASE,
)
_BAIT_MOSTLY_PENALTY = 15


def lure_only(prefs: PreferencesOut) -> bool:
    """They fish lures or flies, not bait: both bait answers are "no", or
    every way they fish is a lure way and neither bait answer is "yes"."""
    live, cut = prefs.uses_live_bait, prefs.uses_cut_bait
    if live == "no" and cut == "no":
        return True
    methods = {str(getattr(m, "value", m)) for m in prefs.fishing_methods or []}
    return bool(methods) and not methods & _BAIT_METHODS and "yes" not in (live, cut)


def fly_only(prefs: PreferencesOut) -> bool:
    """Fly fishing is the only way they fish."""
    methods = {str(getattr(m, "value", m)) for m in prefs.fishing_methods or []}
    return methods == {"fly"}


_FLY_BONUS = 10


def _rerank_for_fly(species: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """For someone who only fly fishes: fish commonly taken on a fly move
    up and say so. The rest stay listed, lower: most fish take a fly now
    and then."""
    out: list[dict[str, Any]] = []
    for pick in species:
        if takes_fly(str(pick.get("id")), pick.get("lures"), pick.get("rig")):
            score = min(100, pick["score"] + _FLY_BONUS)
            pick = {
                **pick,
                "score": score,
                "tier": _tier(score),
                "reasons": [*pick.get("reasons", []), "Often taken on a fly"],
            }
        out.append(pick)
    return sorted(out, key=lambda pick: pick["score"], reverse=True)


def bait_mostly(lures: str | None) -> bool:
    """The fish's own lure notes say it's caught on bait, not lures."""
    return bool(lures and _BAIT_MOSTLY.match(lures))


def _rerank_for_lures(species: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """For a lure or fly angler: fish the catalogue says are caught on bait
    drop `_BAIT_MOSTLY_PENALTY` points, say why, and are marked
    `bait_mostly`. They stay listed: the angler may still want to know."""
    out: list[dict[str, Any]] = []
    for pick in species:
        if bait_mostly(pick.get("lures")):
            score = max(0, pick["score"] - _BAIT_MOSTLY_PENALTY)
            pick = {
                **pick,
                "score": score,
                "tier": _tier(score),
                "reasons": [
                    *pick.get("reasons", []),
                    "Mostly caught on bait, not lures",
                ],
                "bait_mostly": True,
            }
        out.append(pick)
    return sorted(out, key=lambda pick: pick["score"], reverse=True)


_EATING_BONUS = {"keep": 8, "sometimes": 4}
_RELEASE_TIP = {
    "kind": "tip",
    "label": "Releasing",
    "value": (
        "A circle hook, wet hands and a quick photo help a released fish swim "
        "off strong. Fish pulled up from deep water may need a descending "
        "device: some places require one, so check the rules where you fish."
    ),
}


def _rerank_for_eating(
    species: list[dict[str, Any]], keep: str
) -> list[dict[str, Any]]:
    """For someone who keeps fish to eat: fish commonly kept to eat move up,
    marked `good_eating`. Only the open-season ones say "season open here";
    whether a given fish is big enough, and how many, is still the rules'."""
    bonus = _EATING_BONUS.get(keep, 0)
    if not bonus:
        return species
    out: list[dict[str, Any]] = []
    for pick in species:
        if pick.get("table_fare") == "good":
            score = pick["score"] + bonus
            status = (pick.get("regulation") or {}).get("season_status")
            reason = "Commonly kept to eat" + (
                " (season open here this month)" if status == "open" else ""
            )
            pick = {
                **pick,
                "score": score,
                "tier": _tier(score),
                "reasons": [*pick.get("reasons", []), reason],
                "good_eating": True,
            }
        out.append(pick)
    return sorted(out, key=lambda pick: pick["score"], reverse=True)


_TACKLE_RANK = {"light": 0, "medium": 1, "heavy": 2}
_TACKLE_PENALTY = 12
# About the heaviest sinker each class of rod casts comfortably, in ounces.
# Rods are rated for a range, so this is a rough guide, not a limit.
_TACKLE_CAST_OZ = {"light": 1.0, "medium": 4.0}
_TACKLE_NAMES = {"light": "light", "medium": "medium", "heavy": "heavy"}


def _rerank_for_tackle(
    species: list[dict[str, Any]], tackle: str
) -> list[dict[str, Any]]:
    """Fish usually fished with heavier rod and line than the angler brings
    move down, tagged `heavy_for_tackle`. They stay in the list: fish vary
    in size, and a small one can come on lighter gear."""
    mine = _TACKLE_RANK.get(tackle)
    if mine is None:
        return species
    out: list[dict[str, Any]] = []
    for pick in species:
        needs = pick.get("tackle")
        if needs in _TACKLE_RANK and _TACKLE_RANK[needs] > mine:
            score = pick["score"] - _TACKLE_PENALTY
            pick = {
                **pick,
                "score": score,
                "tier": _tier(score),
                "reasons": [
                    *pick.get("reasons", []),
                    (
                        f"Usually fished with {_TACKLE_NAMES[needs]} rod and line,"
                        f" heavier than your {_TACKLE_NAMES[tackle]} gear"
                    ),
                ],
                "heavy_for_tackle": True,
            }
        out.append(pick)
    return sorted(out, key=lambda pick: pick["score"], reverse=True)


_NUM = r"\d+/\d+|\d+(?:\.\d+)?"


def _number(text: str) -> float:
    if "/" in text:
        top, bottom = text.split("/")
        return int(top) / int(bottom)
    return float(text)


def _max_ounces(text: str) -> float | None:
    """The heaviest weight a sinker line names, in ounces ("2-4 oz pyramid"
    is 4, "1/2 oz" is 0.5, "1 lb" is 16). None when it names no weight."""
    found: list[float] = []
    lowered = text.lower()
    for unit, scale in (("oz", 1.0), ("(?:lb|pound)", 16.0)):
        pattern = rf"({_NUM})(?:\s*(?:-|\u2013|to)\s*({_NUM}))?\s*{unit}"
        for low, high in re.findall(pattern, lowered):
            found.append(scale * _number(high or low))
    return max(found) if found else None


def _tackle_weight_note(pack: dict[str, Any], tackle: str) -> dict[str, Any]:
    """Say on the Weight row when the day's sinker is more than their rod
    usually casts comfortably."""
    limit = _TACKLE_CAST_OZ.get(tackle)
    if limit is None:
        return pack
    rows = []
    for row in pack.get("rows", []):
        if row.get("kind") == "weight":
            ounces = _max_ounces(str(row.get("value", "")))
            if ounces is not None and ounces > limit:
                row = {
                    **row,
                    "value": f"{row['value']} (more than most {tackle} rods cast"
                    f" well; check your rod's rating)",
                }
        rows.append(row)
    return {**pack, "rows": rows}


def _rerank_for_targets(
    species: list[dict[str, Any]], targets: list[str]
) -> list[dict[str, Any]]:
    """Boost picks in the user's target groups, then re-sort (stable)."""
    out: list[dict[str, Any]] = []
    for pick in species:
        matched = [group for group in pick.get("targets", []) if group in targets]
        if matched:
            label = _TARGET_LABELS.get(matched[0], matched[0])
            pick = {
                **pick,
                "score": pick["score"] + _TARGET_BONUS,
                "tier": _tier(pick["score"] + _TARGET_BONUS),
                "reasons": [
                    *pick.get("reasons", []),
                    f"Matches what you fish for ({label})",
                ],
                "matches_profile": True,
            }
        out.append(pick)
    return sorted(out, key=lambda pick: pick["score"], reverse=True)


def _local_date(iso: str | datetime, tz_name: str) -> date:
    moment = datetime.fromisoformat(iso) if isinstance(iso, str) else iso
    return moment.astimezone(safe_zone(tz_name)).date()


def _local_hour(iso: str | datetime, tz_name: str) -> int:
    moment = iso if isinstance(iso, datetime) else datetime.fromisoformat(str(iso))
    return moment.astimezone(safe_zone(tz_name)).hour


def _tide_state_by_hour(
    hours: list[dict[str, Any]], tides: dict[str, Any] | None, tz_name: str
) -> dict[int, set[str]]:
    """Hour -> tide states ("incoming"/"outgoing", plus "high"/"low" within
    an hour of that event), from the day's high/low predictions."""
    predictions = sorted(
        (datetime.fromisoformat(str(p["time"])), p["kind"])
        for p in (tides or {}).get("predictions", [])
    )
    states: dict[int, set[str]] = {}
    for hour in hours:
        moment = datetime.fromisoformat(str(hour["time"]))
        found: set[str] = set()
        upcoming = next((kind for when, kind in predictions if when > moment), None)
        if upcoming == "high":
            found.add("incoming")
        elif upcoming == "low":
            found.add("outgoing")
        for when, kind in predictions:
            if abs((when - moment).total_seconds()) <= 3600:
                found.add(kind)
        states[hour["hour"]] = found
    return states


def _hour_start(hour: dict[str, Any]) -> datetime:
    value = hour["time"]
    moment = value if isinstance(value, datetime) else datetime.fromisoformat(value)
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def time_hours(outlook: dict[str, Any]) -> dict[str, set[int]]:
    """Local hours each usual-time answer covers on this day. Dawn and
    evening follow the day's own sunrise and sunset (from the outlook's
    `sun_event` hours): dawn is the hour before sunrise through about two
    hours after, evening the last two hours of light through the hour
    after sunset. A fixed 5-7 AM "dawn" is still dark in a December
    sunrise at 7 and over by a June one at 5:30. Morning, afternoon and
    night fill the hours between. Falls back to `TIME_HOURS` without both
    events (polar days, older outlooks)."""
    hours = outlook.get("hours") or []
    rise = next((h["hour"] for h in hours if h.get("sun_event") == "sunrise"), None)
    sets = next((h["hour"] for h in hours if h.get("sun_event") == "sunset"), None)
    if rise is None or sets is None or not 2 <= rise < sets - 4 <= 22:
        return TIME_HOURS
    dawn = {rise - 1, rise, rise + 1}
    evening = {sets - 2, sets - 1, sets, (sets + 1) % 24}
    morning = set(range(rise + 2, 12)) - evening
    afternoon = set(range(12, sets - 2)) - dawn
    night = set(range(24)) - dawn - evening - morning - afternoon
    return {
        "dawn": dawn,
        "morning": morning,
        "afternoon": afternoon,
        "evening": evening,
        "night": night,
    }


# Sight fishing: hours with the sun high enough to see into the water (a
# rough local-time band; glare and depth vary), a sky at most about half
# covered, and wind light enough not to ripple the surface much.
_SIGHT_FIRST_HOUR = 9
_SIGHT_LAST_HOUR = 15
_SIGHT_SKY_PCT = 50.0
_SIGHT_WIND_KT = 12.0


def your_window(
    outlook: dict[str, Any] | None,
    tides: dict[str, Any] | None,
    prefs: PreferencesOut,
    tz_name: str,
    now: datetime | None = None,
) -> dict[str, Any] | None:
    """The best stretch inside the user's usual hours: the longest run of
    the best activity tier available there (the same rule as the shared
    "best window"), restricted to their preferred tide when any such hour
    exists. `None` without usual times or hourly data."""
    if not outlook or not prefs.fishing_times:
        return None
    allowed: set[int] = set()
    by_time = time_hours(outlook)
    for time in prefs.fishing_times:
        allowed |= by_time.get(
            str(time.value if hasattr(time, "value") else time), set()
        )
    hours = [h for h in outlook.get("hours", []) if h["hour"] in allowed]
    if now is not None:
        # Only hours that haven't ended: in the evening, a dawn window
        # from this morning is no use.
        hours = [h for h in hours if _hour_start(h) + timedelta(hours=1) > now]
    if not hours:
        return None
    tide_note: str | None = None
    if prefs.tide_preference:
        wanted = str(prefs.tide_preference.value)
        states = _tide_state_by_hour(outlook.get("hours", []), tides, tz_name)
        if wanted == "moving":
            # Running either way, away from the slack around a high or low.
            on_tide = [
                h
                for h in hours
                if states.get(h["hour"], set()) & {"incoming", "outgoing"}
                and not states.get(h["hour"], set()) & {"high", "low"}
            ]
            note = "moving water"
        else:
            on_tide = [h for h in hours if wanted in states.get(h["hour"], set())]
            note = f"{wanted} tide"
        if on_tide:
            hours, tide_note = on_tide, note
    # Out of the hours the forecast gives fog thicker than their limit,
    # when some of their hours are clear enough. Hour by hour.
    fog_note: str | None = None
    vis_limit = prefs.min_visibility_nm
    if vis_limit:
        clear = [
            h
            for h in hours
            if h.get("visibility_nm") is None or h["visibility_nm"] >= vis_limit
        ]
        if clear and len(clear) < len(hours):
            hours = clear
            fog_note = f"Out of the forecast fog (visibility under {vis_limit:g} nm)"
    # Out of the hours with a forecast chance of thunder, for everyone,
    # when some of their hours are clear of it. Hour by hour.
    storm_note: str | None = None
    calm_sky = [
        h
        for h in hours
        if h.get("thunder_pct") is None or h["thunder_pct"] < THUNDER_PCT
    ]
    if calm_sky and len(calm_sky) < len(hours):
        hours = calm_sky
        storm_note = "Out of the hours with a chance of thunderstorms"
    # Out of the hours whose gusts top their wind limit, or whose waves
    # top their surf limit, when some of their hours are under them.
    limit_notes: list[str] = []
    for key, limit, note in (
        ("gust_kt", prefs.wind_threshold_kt, "gusts under your {:g} kt limit"),
        (
            "wave_ft",
            prefs.surf_threshold_ft,
            "near-shore waves under your {:g} ft limit",
        ),
        ("rain_pct", prefs.rain_limit_pct, "rain chance under your {:g}% limit"),
    ):
        if not limit:
            continue
        under = [h for h in hours if h.get(key) is None or h[key] <= limit]
        if under and len(under) < len(hours):
            hours = under
            limit_notes.append(note.format(limit))
    # A sight fisher's window looks for light to see fish by: the sun well
    # up, a mostly clear sky and light wind, when some of their hours are.
    sight_note: str | None = None
    if prefs.sight_fishing:
        bright = [
            h
            for h in hours
            if _SIGHT_FIRST_HOUR <= h["hour"] <= _SIGHT_LAST_HOUR
            and h.get("sky_cover_pct") is not None
            and h["sky_cover_pct"] <= _SIGHT_SKY_PCT
            and (h.get("wind_kt") is None or h["wind_kt"] <= _SIGHT_WIND_KT)
        ]
        if bright and len(bright) < len(hours):
            hours = bright
            sight_note = "Sun up, mostly clear sky and light wind for spotting fish"
    # A fly or lure caster's window stays out of the windy hours, when
    # some of their hours are light enough.
    wind_note: str | None = None
    limit = casting_wind_limit(prefs)
    if limit is not None:
        calm = [
            h for h in hours if h.get("wind_kt") is not None and h["wind_kt"] <= limit
        ]
        if calm and len(calm) < len(hours):
            hours = calm
            wind_note = f"wind {limit:g} kt or less for casting"
    best_rank = max(_TAG_RANK.get(h["tag"], 0) for h in hours)
    best_run: list[dict[str, Any]] = []
    run: list[dict[str, Any]] = []
    for hour in sorted(hours, key=lambda h: h["hour"]):
        contiguous = run and hour["hour"] == run[-1]["hour"] + 1
        if _TAG_RANK.get(hour["tag"], 0) == best_rank:
            run = [*run, hour] if contiguous else [hour]
            if len(run) > len(best_run):
                best_run = run
        else:
            run = []
    if not best_run:
        return None
    reasons = list(dict.fromkeys(r for h in best_run for r in h.get("reasons", [])))
    if tide_note:
        reasons.append(f"{tide_note} (your preference)")
    if wind_note:
        reasons.append(wind_note)
    reasons.extend(limit_notes)
    if sight_note:
        reasons.append(sight_note)
    if storm_note:
        reasons.append(storm_note)
    elif any(
        h.get("thunder_pct") is not None and h["thunder_pct"] >= THUNDER_PCT
        for h in best_run
    ):
        reasons.append(STORM_WINDOW_NOTE)
    if fog_note:
        reasons.append(fog_note)
    elif vis_limit and any(
        h.get("visibility_nm") is not None and h["visibility_nm"] < vis_limit
        for h in best_run
    ):
        # Every hour they fish is foggy: the window still shows, and says so.
        reasons.append(FOG_WINDOW_NOTE)
    return {
        "start": best_run[0]["time"],
        "end": best_run[-1]["time"],
        "tag": best_run[0]["tag"],
        "reasons": reasons,
    }


def _beginner_tip(picks: list[SpeciesPick]) -> dict[str, str] | None:
    if not picks:
        return None
    first = picks[0]
    bait = first.bait.replace(";", ",").split(",")[0].strip()
    return {
        "kind": "tip",
        "label": "Start simple",
        "value": (
            f"{first.rig} with {bait.lower()} for {first.name.lower()}. Cast it out, "
            "let it settle on the bottom, keep your line just snug, and give "
            "each spot 15 minutes before moving."
        ),
    }


def _filter_pack(pack: dict[str, Any], prefs: PreferencesOut) -> dict[str, Any]:
    rows = pack.get("rows", [])
    if prefs.uses_lures == "no":
        rows = [row for row in rows if row.get("kind") not in ("lure", "color")]
    if prefs.uses_live_bait == "no" and prefs.uses_cut_bait == "no":
        rows = [row for row in rows if row.get("kind") != "bait"]
    return {**pack, "rows": rows}


def _favorite_picks(
    recommendations: dict[str, Any],
    conditions: dict[str, Any] | None,
    favorite_ids: list[str],
    today: date | None = None,
    home_state: str | None = None,
    permits: frozenset[str] | None = None,
) -> list[dict[str, Any]]:
    """The user's starred fish ("My fish") that are biting here today,
    scored exactly as "What's biting" scores everything (any list: shore,
    boat or tidal), boosted and labelled, best first. A favorite that is out
    of range or out of season simply isn't included."""
    basis = recommendations.get("basis") or {}
    if not basis.get("region"):
        return []
    cond = conditions or {}
    # The spot's own state (older envelopes: whatever state today's picks
    # carry, from any list -- the shore list can be empty).
    state = basis.get("state") or next(
        (
            pick["regulation"]["state"]
            for key in ("species", "boat_species", "release_species")
            for pick in recommendations.get(key) or []
            if pick.get("regulation")
        ),
        None,
    )
    every = build_fishing_guidance(
        region=str(basis["region"]),
        zone=str(basis.get("season_zone") or ""),
        reg_areas=frozenset(basis.get("reg_areas") or []),
        water_temp_f=float(basis.get("water_temp_f", 65.0)),
        water_temp_is_fallback=bool(basis.get("water_temp_is_fallback", True)),
        month=int(basis.get("month", 1)),
        wave_range_ft=_pair(cond.get("wave_range_ft")),
        shore_wave_range_ft=_pair(cond.get("shore_wave_range_ft")),
        wind_range_kt=_pair(cond.get("wind_range_kt")),
        wind_direction=cond.get("wind_direction"),
        state=state,
        today=today,
        max_picks=10_000,
        resident=None if home_state is None or state is None else home_state == state,
        permits=permits,
    )
    # Freshwater and brackish river fish (`tidal_species`) never join a
    # saltwater spot's picks, even starred.
    # Release-only fish stay release-only, starred or not: they're marked
    # `release_only` so the caller files them under "Catch and release".
    scored = {
        pick.id: (pick, release)
        for pool, release in (
            (every.species, False),
            (every.boat_species, False),
            (every.release_species, True),
        )
        for pick in pool
    }
    picks = []
    for species_id in favorite_ids:
        found = scored.get(species_id)
        if found is None:
            continue
        pick, release = found
        boosted = pick.score + _FAVORITE_BONUS
        picks.append(
            {
                **pick.model_dump(mode="json"),
                "score": boosted,
                "tier": _tier(boosted),
                "reasons": [*pick.reasons, "One of your fish"],
                "matches_profile": True,
                "release_only": release,
            }
        )
    return sorted(picks, key=lambda pick: pick["score"], reverse=True)


def _rebuilt_pack(
    recommendations: dict[str, Any],
    conditions: dict[str, Any] | None,
    envelope: ForecastEnvelope,
    now: datetime | None = None,
    fly_only: bool = False,
) -> dict[str, Any] | None:
    """ "Pack for today" rebuilt for the (re-ranked / merged) picks, for the
    hour it's served at (*now*), not the hour the forecast was built."""
    if not recommendations.get("species"):
        return None
    basis = recommendations.get("basis") or {}
    rebuilt = build_pack_for_today(
        [SpeciesPick.model_validate(pick) for pick in recommendations["species"]],
        water_temp_f=float(basis.get("water_temp_f", 65.0)),
        wind_range_kt=_pair((conditions or {}).get("wind_range_kt")),
        # The pack is for shore picks: the surf at the beach where there's
        # a near-shore forecast, not the seas miles out.
        wave_range_ft=_pair(
            (conditions or {}).get("shore_wave_range_ft")
            or (conditions or {}).get("wave_range_ft")
        ),
        hour=_local_hour(now or datetime.now(UTC), envelope.location.timezone),
        fly_only=fly_only,
    )
    return rebuilt.model_dump(mode="json") if rebuilt else None


def legal_today(
    envelope: ForecastEnvelope,
    now: datetime | None = None,
    *,
    shore_only: bool = False,
    keep_shortlist: bool = False,
) -> ForecastEnvelope:
    """*envelope* with every pick re-checked against the rules on the spot's
    own date today. A cached forecast can outlive the day it was built
    (built at 11 PM, served after midnight) or a rules change; nothing is
    ever shown from yesterday's seasons. *shore_only* (no profile) also
    drops boat-only fish from the release list and offshore-only federal
    notices.

    The picks come back as the top MAX_PICKS, unless *keep_shortlist*: then
    each list runs on through its shortlist (`more_species`), every fish of
    it checked the same way, for `personalize` to re-rank and cut."""
    if envelope.hourly_outlook and "styles" in envelope.hourly_outlook:
        envelope = envelope.model_copy(
            update={"hourly_outlook": hours_for_style(envelope.hourly_outlook, None)}
        )
    if shore_only and envelope.conditions:
        kept = without_offshore_notices(envelope.conditions)
        if kept is not envelope.conditions:
            envelope = envelope.model_copy(update={"conditions": kept})
    basis = (envelope.recommendations or {}).get("basis") or {}
    if not envelope.recommendations or not basis.get("region"):
        return envelope  # nothing to check against: no spot basis
    today = _local_date(now or datetime.now(UTC), envelope.location.timezone)
    before = dict(envelope.recommendations)
    moment = now or datetime.now(UTC)
    before = with_time_of_day(
        _with_shortlist(before), _local_hour(moment, envelope.location.timezone)
    )
    checked = apply_residency(before, home_state=None, today=today, force=True)
    if not keep_shortlist:
        checked = cut_to_top(checked)
    # For the hour it's served at, like the picks above.
    checked["pack"] = (
        _rebuilt_pack(checked, envelope.conditions, envelope, moment)
        if checked.get("species")
        else None
    )
    if shore_only:
        checked = without_boat_release(checked)
    return envelope.model_copy(update={"recommendations": checked})


def personalize(
    envelope: ForecastEnvelope,
    prefs: PreferencesOut,
    now: datetime | None = None,
    home_state: str | None = None,
    permits: frozenset[str] | None = None,
) -> ForecastEnvelope:
    """A personalized copy of *envelope*; the input is never mutated.

    *home_state* is the state of the angler's home spot (their saved
    default): they're taken to live there, so they get resident limits in
    that state and nonresident limits everywhere else."""
    # Every way of fishing's hours, before `legal_today` trims them to one.
    all_hours = envelope.hourly_outlook
    envelope = legal_today(envelope, now, keep_shortlist=True)
    conditions = dict(envelope.conditions) if envelope.conditions else None
    recommendations = (
        dict(envelope.recommendations) if envelope.recommendations else None
    )
    local_today = _local_date(now or datetime.now(UTC), envelope.location.timezone)
    if recommendations and (home_state or permits is not None):
        before = recommendations
        recommendations = apply_residency(
            recommendations, home_state=home_state, today=local_today, permits=permits
        )
        if recommendations is not before and recommendations.get("species"):
            recommendations["pack"] = _rebuilt_pack(
                recommendations, conditions, envelope, now
            )
    warnings = list(envelope.warnings)

    if conditions is not None:
        conditions = _score_for_style(conditions, prefs)
        conditions = _apply_storm_hours(
            conditions,
            usual_hours_for(prefs, all_hours),
            local_today,
            envelope.location.timezone,
        )
        conditions = _apply_method_wind(conditions, prefs)
        conditions = _apply_beginner(conditions, prefs)
        conditions = _apply_target_season(conditions, envelope.recommendations, prefs)
        conditions = _apply_fog_limit(conditions, prefs, envelope.location.timezone)
        conditions = _apply_hourly_limits(conditions, prefs, envelope.location.timezone)

    usual = usual_hours_for(prefs, all_hours)
    breaches = comfort_breaches(conditions, prefs, usual)
    if breaches and conditions is not None:
        score = dict(conditions.get("score") or {})
        if score.get("verdict"):
            original = score["verdict"]
            score["verdict"] = _downgrade(original)
            note = "Over your comfort limits: " + "; ".join(breaches) + "."
            score["summary"] = f"{note} {score.get('summary') or ''}".strip()
            score["personalized_from"] = original
            conditions["score"] = score
        conditions["comfort"] = {"over_limit": True, "reasons": breaches}
        # Wind and surf limits hold whatever the style: the other style's
        # day drops a level too, and is only worth mentioning if it's
        # still Fair or better.
        hint = conditions.get("style_hint")
        if hint:
            lowered = _downgrade(hint["verdict"])
            if _VERDICT_ORDER.index(lowered) >= _VERDICT_ORDER.index("Fair") and (
                _VERDICT_ORDER.index(lowered)
                > _VERDICT_ORDER.index(conditions["score"]["verdict"])
            ):
                # The number is the style's own; with the label lowered by
                # your limits it would contradict it, so it's left out.
                conditions["style_hint"] = {**hint, "verdict": lowered, "score": None}
            else:
                conditions.pop("style_hint")
        warnings.append(
            Warning(
                code="over_comfort_limit",
                message="Over your comfort limits today: " + "; ".join(breaches) + ".",
                severity=WarningSeverity.ADVISORY,
            )
        )

    # The outlook's "Today" is the headline: same final verdict, limits and
    # all. Every later day over the limits by its own forecast drops a
    # level too, and says why.
    if conditions is not None and conditions.get("days") and conditions.get("score"):
        days = list(conditions["days"])
        days[0] = {**days[0], "verdict": conditions["score"].get("verdict")}
        if breaches:
            days[0]["comfort_reasons"] = breaches
        for index, day in enumerate(days[1:], start=1):
            over = comfort_breaches(day, prefs, usual)
            if over and day.get("verdict"):
                days[index] = {
                    **day,
                    "verdict": _downgrade(day["verdict"]),
                    "personalized_from": day["verdict"],
                    "comfort_reasons": over,
                }
        conditions["days"] = days

    # Anglers who only fish from a boat or kayak follow boat seasons:
    # California's rockfish are open from shore but closed from a boat part
    # of the year, so a shore pick that's closed from a boat is release-only
    # for them.
    fishing_kinds = {
        str(getattr(kind, "value", kind)) for kind in prefs.fishing_types or []
    }
    shore_only_kinds = {"surf", "pier", "jetty", "bridge", "dock", "wade"}
    if recommendations and fishing_kinds and not fishing_kinds & shore_only_kinds:
        keep: list[dict[str, Any]] = []
        closed: list[dict[str, Any]] = []
        for pick in recommendations.get("species") or []:
            boat = (pick.get("regulation") or {}).get("boat_season_status")
            (closed if boat == "closed" else keep).append(pick)
        if closed:
            recommendations["species"] = keep
            recommendations["release_species"] = sorted(
                [*(recommendations.get("release_species") or []), *closed],
                key=lambda pick: pick["score"],
                reverse=True,
            )

    # "Catch and release only right now" is for fish the angler could
    # actually hook. Unless the profile says they fish from a boat (the
    # picks follow the same rule), deep offshore fish like tilefish and red
    # porgy are left out.
    if recommendations:
        recommendations = without_boat_release(recommendations, fishing_kinds)
    if conditions is not None:
        conditions = without_offshore_notices(conditions)

    # Boat-only fish join the picks for anglers who fish from a boat
    # (app.domain.guidance keeps them in their own list). The "tidal" list
    # is freshwater and brackish river fish (bass, catfish, gar...): they
    # never join a saltwater spot's picks.
    fishing = {str(getattr(kind, "value", kind)) for kind in prefs.fishing_types or []}
    extra_pools = [
        pool for pool, kinds in (("boat_species", {"inshore"}),) if fishing & kinds
    ]
    if recommendations and extra_pools:
        # Take turns between the lists (shore 1, boat 1, shore 2, boat 2...)
        # rather than pure score order: shore fish earn condition bonuses
        # the legacy data never gave offshore fish, so a straight sort would
        # bury them. Someone who doesn't fish from shore at all gets their
        # own kind first (offshore-only anglers: boat fish lead).
        shore_kinds = {
            "surf",
            "pier",
            "jetty",
            "bridge",
            "dock",
            "wade",
            "kayak",
            "inshore",
        }
        shore = [list(recommendations.get("species") or [])]
        # An inshore boat doesn't run out to federal waters.
        far = unreachable_ids(fishing)
        extras = [
            [p for p in recommendations.get(pool) or [] if p["id"] not in far]
            for pool in extra_pools
        ]
        pools = shore + extras if fishing & shore_kinds else extras + shore
        # Best tier first (a Fair creek fish never above a Prime shore one),
        # taking turns between the lists within a tier.
        tier_order = {"prime": 0, "good": 1, "fair": 2}
        ranked = [
            (tier_order.get(_tier(pick["score"]), 3), rank, which, pick)
            for which, pool in enumerate(pools)
            for rank, pick in enumerate(pool)
        ]
        ranked.sort(key=lambda item: item[:3])
        merged = [pick for *_, pick in ranked]
        recommendations["species"] = merged
        if not prefs.target_groups:
            recommendations["pack"] = _rebuilt_pack(
                recommendations, conditions, envelope, now
            )

    if recommendations and prefs.target_groups and recommendations.get("species"):
        targets = [str(getattr(group, "value", group)) for group in prefs.target_groups]
        recommendations["species"] = _rerank_for_targets(
            recommendations["species"], targets
        )
        recommendations["pack"] = _rebuilt_pack(
            recommendations, conditions, envelope, now
        )

    keep_choice = str(getattr(prefs.keep_fish, "value", prefs.keep_fish or ""))
    if recommendations and keep_choice in _EATING_BONUS:
        for key in ("species", "boat_species"):
            if recommendations.get(key):
                recommendations[key] = _rerank_for_eating(
                    recommendations[key], keep_choice
                )

    tackle = str(getattr(prefs.tackle, "value", prefs.tackle or ""))
    if recommendations and tackle in _TACKLE_RANK:
        for key in ("species", "boat_species"):
            if recommendations.get(key):
                recommendations[key] = _rerank_for_tackle(recommendations[key], tackle)

    if recommendations and lure_only(prefs):
        for key in ("species", "boat_species"):
            if recommendations.get(key):
                recommendations[key] = _rerank_for_lures(recommendations[key])

    fly_angler = fly_only(prefs)
    if recommendations and fly_angler:
        for key in ("species", "boat_species"):
            if recommendations.get(key):
                recommendations[key] = _rerank_for_fly(recommendations[key])

    if recommendations and prefs.favorite_species:
        favorites = _favorite_picks(
            recommendations,
            conditions,
            prefs.favorite_species,
            # The spot's own date: regulation closures are by local day.
            today=local_today,
            home_state=home_state,
            permits=permits,
        )
        # Only fish they can reach the way they fish; one that's closed
        # (or closed from the boat they fish from) leads "Catch and release
        # only", never "What's biting".
        # (No fishing types set: nothing to go on, so nothing is ruled out.)
        out_of_reach = unreachable_ids(fishing_kinds) if fishing_kinds else frozenset()
        boat_rules = bool(fishing_kinds) and not fishing_kinds & shore_only_kinds
        keepers: list[dict[str, Any]] = []
        released: list[dict[str, Any]] = []
        for pick in favorites:
            release = pick.pop("release_only")
            if pick["id"] in out_of_reach:
                continue
            boat_closed = (pick.get("regulation") or {}).get(
                "boat_season_status"
            ) == "closed"
            (released if release or (boat_rules and boat_closed) else keepers).append(
                pick
            )
        chosen = {pick["id"] for pick in keepers + released}
        if released:
            rest = [
                pick
                for pick in recommendations.get("release_species") or []
                if pick["id"] not in chosen
            ]
            recommendations["release_species"] = released + rest
        if keepers:
            rest = [
                pick
                for pick in recommendations.get("species") or []
                if pick["id"] not in chosen
            ]
            recommendations["species"] = (keepers + rest)[:MAX_PICKS]
            recommendations["pack"] = _rebuilt_pack(
                recommendations, conditions, envelope, now
            )

    # Re-ranked for the profile from the whole shortlist; now the top few.
    if recommendations:
        recommendations = cut_to_top(recommendations)

    # The picks follow the day's (possibly now lowered) verdict; re-ranked
    # or merged picks come straight from guidance and need it too.
    if recommendations and conditions is not None:
        day_verdict = (conditions.get("score") or {}).get("verdict")
        for key in ("species", "boat_species", "tidal_species"):
            if recommendations.get(key):
                recommendations[key] = rate_picks_for_day(
                    recommendations[key], day_verdict
                )

    # The tackle list is for the fish the angler ends up seeing: every
    # re-rank, merge and cut above has happened, so it never names a fish
    # that isn't in their list (or lead and bait hooks for a fly rod).
    if recommendations and recommendations.get("species"):
        recommendations["pack"] = _rebuilt_pack(
            recommendations, conditions, envelope, now, fly_only=fly_angler
        )

    if recommendations and recommendations.get("pack"):
        pack = _filter_pack(recommendations["pack"], prefs)
        if str(getattr(prefs.experience, "value", prefs.experience)) == "beginner":
            tip = _beginner_tip(
                [
                    SpeciesPick.model_validate(pick)
                    for pick in recommendations.get("species", [])
                ]
            )
            if tip:
                pack = {**pack, "rows": [tip, *pack["rows"]]}
        if keep_choice == "release":
            pack = {**pack, "rows": [*pack["rows"], _RELEASE_TIP]}
        if tackle in _TACKLE_CAST_OZ:
            pack = _tackle_weight_note(pack, tackle)
        recommendations["pack"] = pack

    hourly = hours_for_style(all_hours, main_style(prefs)) if all_hours else None
    window = your_window(
        hourly,
        envelope.tides,
        prefs,
        envelope.location.timezone,
        now=now or datetime.now(UTC),
    )
    if hourly is not None and window is not None:
        hourly["your_window"] = window

    return envelope.model_copy(
        update={
            "conditions": conditions,
            "recommendations": recommendations,
            "warnings": warnings,
            "hourly_outlook": hourly,
        }
    )


def _pair(values: Any) -> tuple[float, float] | None:
    return (float(values[0]), float(values[1])) if values else None
