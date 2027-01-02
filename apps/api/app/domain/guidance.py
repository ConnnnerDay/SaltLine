"""Fishing guidance (sprint 35): "limited supported suggestions; every
recommendation explains why".

Designs `app.domain.models.ForecastEnvelope.recommendations`, the last of
the four opaque payloads sprint 11 reserved (21/22/34/35).

**Scope.** `app/data/guidance_species.json` holds every fish in the legacy
dataset once (~580; variants like "Bluefish (small)" merged, protected and
encounter-only species left out), each in the `conditions_region`s it
lives in, with bait/rig/tackle copied verbatim by
`scripts/generate_guidance_catalogue.py`. Each carries an `access` tag:
`shore` fish are picks for everyone; `boat` (offshore/charter) and
`tidal` (brackish/freshwater-edge) fish are ranked into their own lists,
which app.domain.personalize merges in for anglers who fish that way;
`incidental` fish (bait fish, nuisance fish, non-targets) and `protected`
fish (possession prohibited) are never picked, nor is any fish in its
`closed_months`. Real-world fixes to the legacy data live in
`scripts/guidance_corrections.py`.

**Scoring** ports the two condition-independent parts of the legacy
`domain/species.py:_score_species`, unchanged:

- temperature fit, 0-50: full 50 inside the species' ideal range,
  falling linearly to 0 at its survivable min/max; outside min/max the
  species is excluded outright (legacy's -100 "presence penalty");
- seasonal fit, 0-30: +30 in a peak month, +15 in a good month, else 0;

- conditions, -5..+15: legacy's `_conditions_modifier` (onshore/offshore
  wind, wind speed, surf height, time of day), driven by each species'
  condition tags, which the generator copies from legacy's species sets
  (added after the product owner asked for the original features back);

and keeps legacy's `SPECIES_SCORE_THRESHOLD` of 30 as the cut-off. Every
conditions adjustment adds its own reason. Rough surf also produces one
explicit tackle note. Not ported: legacy's seasonal explanation
overrides. The cold/warm explanation split keeps legacy's 65°F boundary
(`_get_explanation`).

**Honesty.** Every pick carries plain-language `reasons` built from the
same numbers it was scored on. When the water temperature is the
monthly climatological fallback rather than a live reading, `basis`
says so and each temperature reason names it -- the ranking is then a
seasonal expectation, not a live read.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from datetime import UTC, date, datetime
from enum import Enum
from functools import lru_cache
from pathlib import Path
from typing import Any

from pydantic import BaseModel

from app.domain.scoring import onshore_offshore_dirs
from app.infra.timezones import safe_zone

_DATA_DIR = Path(__file__).resolve().parent.parent / "data"
_CATALOGUE_PATH = _DATA_DIR / "guidance_species.json"
_REGIONAL_SEASONS_PATH = _DATA_DIR / "regional_seasons.json"
_RUNS_PATH = _DATA_DIR / "runs.json"
_SEASON_ZONES_PATH = _DATA_DIR / "season_zones.json"
_REGULATIONS_PATH = _DATA_DIR / "guidance_regulations.json"
_REGULATIONS_STALE_MONTHS = 6
"""Legacy regulations.py's `_STALE_MONTHS`: older snapshots get flagged."""

SCORE_THRESHOLD = 30.0
"""Legacy `SPECIES_SCORE_THRESHOLD`: picks scoring below this are dropped."""

MAX_PICKS = 6
# How far down the list a profile can reach (see FishingGuidance.more_species).
SHORTLIST = 20

_TEMP_POINTS = 50.0
_PEAK_POINTS = 30.0
_GOOD_POINTS = 15.0
# Out of season (neither a peak nor a good month where the angler is):
# the right water alone doesn't make it a pick over a fish that's running.
_OFF_SEASON_POINTS = -10.0
_COLD_BOUNDARY_F = 65.0
_ROUGH_SURF_FT = 4.0

DISCLAIMER = (
    "Informational only — verify with official sources. Size, bag and season "
    "limits change often; check your state's current regulations before "
    "keeping fish."
)

_MONTH_NAMES = (
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
)


class GuidanceTier(str, Enum):
    PRIME = "prime"
    GOOD = "good"
    FAIR = "fair"


class RegulationVariant(BaseModel):
    label: str
    min_size: str | None = None
    bag_limit: str | None = None
    season: str | None = None


class PermitCheck(BaseModel):
    """A permit, tag, stamp or license this rule involves: one it requires
    (`kind` "needed") or one that allows more (`kind` "unlocks", with what
    it allows in `text`)."""

    id: str
    name: str
    issuer: str
    url: str
    kind: str
    """"needed" or "unlocks"."""
    text: str | None = None
    held: bool | None = None
    """Whether the angler has it on file and unexpired; None when we don't
    know (signed out)."""


class Regulation(BaseModel):
    """Recreational limits for one species in one state, from the legacy
    snapshot (provisional -- always shown with its age and official link)."""

    state: str
    min_size: str | None = None
    bag_limit: str | None = None
    season: str | None = None
    notes: str | None = None
    source_url: str | None = None
    as_of: str
    """Snapshot month, "YYYY-MM"."""
    possibly_outdated: bool
    season_status: str | None = None
    """This month, read from `season`: "open", "closed", "release_only",
    "prohibited", "no_fishing" (closed to fishing for it, not just keeping
    it) or "check" (it varies; verify); None when unknown."""
    season_note: str | None = None
    boat_season_status: str | None = None
    """From a boat (kayaks included), when it differs by how you fish:
    "open" or "closed"; None when one season fits everyone."""
    """Plain words for a status that matters: "No harvest: release it",
    "Closed now: opens in July"."""
    verified: bool = False
    """Checked against the state agency's official page on `checked`
    (`app/data/regulations_verified/`); False for the older snapshot."""
    checked: str | None = None
    """When it was checked, "YYYY-MM-DD"."""
    gear: list[str] = []
    """Required gear and methods: circle hooks, barbless hooks, permits,
    what's prohibited."""
    area: str | None = None
    """The part of the state these limits are for, when they vary
    ("Indian River Lagoon region")."""
    variants: list[RegulationVariant] = []
    """Every area's limits, when they vary and no single area applies (the
    Fish guide, which isn't about one spot)."""
    residency: str | None = None
    """"resident" or "nonresident" when these are the limits for that kind
    of angler (their home spot's state decides); None when one rule fits
    everyone or we don't know where they live."""
    measure: str | None = None
    """How the size limit is measured: "TL" (total length), "FL" (fork
    length), "LJFL", "CFL", "CW" (crab width), "CL" (carapace length) --
    from the rule itself, else the state agency's own default."""
    measure_how: str | None = None
    """The agency's own words for measuring, when it gives them ("tail in
    its natural position, not pinched")."""
    permits: list[PermitCheck] = []
    """Permits this rule requires and permits that allow more, each marked
    held or not for a signed-in angler."""


def _in_period(today: date, start: str, end: str) -> bool:
    """Whether *today* is within the "MM-DD" period *start*..*end*
    inclusive; a period may wrap the new year ("12-01".."03-31")."""
    key = (today.month, today.day)
    lo = tuple(int(part) for part in start.split("-"))
    hi = tuple(int(part) for part in end.split("-"))
    return lo <= key <= hi if lo <= hi else key >= lo or key <= hi


def _gear_here(
    rules: list[str | dict[str, Any]], areas: frozenset[str], today: date
) -> list[str]:
    """The gear rules that apply at the spot today. A rule can be for one
    body of water (`areas`: Boca Grande Pass, the Saco River above the
    Route 9 bridge) or part of the year (`periods`: South Carolina's winter
    gigging ban); it's left out elsewhere and at other times. Without a spot
    (*areas* empty) a place's rule stays: its text names the place."""
    out: list[str] = []
    for rule in rules:
        if isinstance(rule, str):
            out.append(rule)
            continue
        periods = rule.get("periods")
        if periods and not any(_in_period(today, s, e) for s, e in periods):
            continue
        if rule.get("areas") and areas and not set(rule["areas"]) & areas:
            continue
        out.append(str(rule["text"]))
    return out


class SpeciesPick(BaseModel):
    id: str
    name: str
    score: int
    """Legacy points: temperature 0-50 + season 0-30 + conditions -5..+15."""
    tier: GuidanceTier
    reasons: list[str]
    explanation: str
    bait: str
    rig: str
    hook_size: str
    sinker: str
    lures: str
    regulation: Regulation | None = None
    seen_nearby: int = 0
    """iNaturalist reports of it near the spot lately (`seen_nearby.py`).
    A fish people are reporting whose keep rules today can't be confirmed
    is listed to release, not dropped."""
    table_fare: str | None = None
    """How often anglers keep it to eat: "good" (commonly kept), "fair"
    (some keep it), "rarely", "no" (not eaten) or "bait". Whether it can
    be kept here, and how many, is the regulation's to say."""
    eating_note: str | None = None
    """A risk worth checking before eating it (ciguatera in some tropical
    waters, mercury advice, puffer toxins), worded for where it applies."""
    tackle: str | None = None
    """The rod and line it's usually fished with: "light", "medium" or
    "heavy". Sized for the fish and the water it lives in, not a rule."""
    targets: list[str] = []
    """The original profile's target groups this species belongs to
    (bottom, pelagic, structure, gamefish, inshore_slam, salmon, flatfish,
    rockfish)."""
    tackle_notes: list[str] = []
    """How the rig, hook and lure advice was changed to follow this
    spot's gear rules ("Wire leaders are illegal from shore here: use
    heavy fluorocarbon")."""
    max_hooks: int | None = None
    """The most hooks allowed on a line for this fish here, from the
    spot's gear rules (Florida: one hook with natural bait for redfish,
    trout, flounder and more; Alaska: two), or `None` when there's no
    limit."""
    max_hooks_bait_only: bool = False
    """The limit is only with natural bait (Florida's): lures and an
    unbaited sabiki aren't held to it."""


_WIRE_BAN = re.compile(r"no wire or metal (?:lines or )?leaders", re.IGNORECASE)
_CIRCLE_RULE = re.compile(r"circle hooks?", re.IGNORECASE)
_BARBLESS_RULE = re.compile(r"barbless", re.IGNORECASE)
_TREBLE_BAN = re.compile(
    r"treble hooks? (?:are )?prohibited|no treble|treble hook or any other multiple hook",
    re.IGNORECASE,
)
_WIRE = re.compile(
    r"\b(?:wire|steel|metal)(?: or heavy fluorocarbon)? leader\b", re.IGNORECASE
)
_NON_CIRCLE = re.compile(
    r"\b(?:J-?hook|octopus hook|kahle hook|treble)\b", re.IGNORECASE
)


_WORD_NUMBER = {"one": 1, "two": 2, "three": 3, "four": 4}
_MULTIPLE_WITH_BAIT = re.compile(
    r"no (?:snagging, spearing, or )?multiple hooks with (?:live or dead )?natural bait",
    re.IGNORECASE,
)
_HOOK_COUNT = re.compile(
    r"(?:no more than|with no more than|one line,? no more than|up to) (one|two|three|four|\d) "
    r"(?:single-point,? )?(?:single-shank )?(?:barbless )?(?:circle )?hooks?\b(?! per lure)",
    re.IGNORECASE,
)
_ONE_HOOK = re.compile(r"\bone single-point barbless hook\b", re.IGNORECASE)
# A rule that only applies in a case the advice doesn't know about:
# Oregon's "Once a salmon is aboard: no more than 2 barbless hooks".
_ONLY_IF = re.compile(r"^once an? [\w ]+ (?:is|are) aboard\b", re.IGNORECASE)


def hook_limit(gear: list[str]) -> tuple[int | None, bool]:
    """The fewest hooks a line may carry under *gear* (a spot's gear rules
    for one fish), and whether that limit is only with natural bait:
    Florida's "no multiple hooks with live or dead natural bait" is one
    hook with bait; Alaska's "one line with no more than two hooks" is
    two; a "no more than two treble hooks per lure" rule is about lures,
    not lines, and is ignored. (None, False) when there's no limit."""
    best: tuple[int, bool] | None = None
    for rule in gear:
        if _ONLY_IF.search(rule):
            continue
        found: list[tuple[int, bool]] = []
        if _MULTIPLE_WITH_BAIT.search(rule):
            found.append((1, True))
        if _ONE_HOOK.search(rule):
            found.append((1, False))
        for match in _HOOK_COUNT.finditer(rule):
            if re.search(r"treble", match.group(0), re.IGNORECASE):
                continue
            word = match.group(1).lower()
            count = int(word) if word.isdigit() else _WORD_NUMBER[word]
            found.append((count, False))
        for count, bait_only in found:
            # A limit for every line beats a bait-only one of the same size.
            if (
                best is None
                or count < best[0]
                or (count == best[0] and best[1] and not bait_only)
            ):
                best = (count, bait_only)
    return best if best else (None, False)


_LURE_OPTION = re.compile(
    r"\b(?:jig|dart|swimbait|lure|spoon|fly|plug|iron|spinning)\b", re.IGNORECASE
)
_MANY_HOOKS = re.compile(
    r"sabiki|multi-hook|multiple (?:hook|dropper)|(?<!on )deep-drop (?:bottom )?rig|chicken rig|shrimp fly rigs?|\d-\d small dropper",
    re.IGNORECASE,
)
_TWO_HOOKS = re.compile(
    r"hi-?lo|two-hook|2-hook|double[- ]dropper|two (?:small )?dropper loops|2 dropper loops|pompano rig|"
    r"spreader|stinger|trailing treble|tandem",
    re.IGNORECASE,
)


def _hooks_in(option: str) -> int:
    """How many hooks a rig option carries, roughly: a sabiki 6, a hi-lo
    or pompano rig 2, a fish finder 1."""
    if _MANY_HOOKS.search(option):
        return 6
    if _TWO_HOOKS.search(option):
        return 2
    return 1


def _fewer_hooks(option: str, limit: int) -> str:
    """*option* rigged with no more than *limit* hooks."""
    if re.search(
        r"sabiki|multi-hook|multiple (?:hook|dropper)|(?<!on )deep-drop (?:bottom )?rig|shrimp fly rigs?|small dropper",
        option,
        re.IGNORECASE,
    ):
        hooks = "one hook" if limit == 1 else f"{limit} hooks"
        return f"{option} (cut down to {hooks})"
    if limit >= 2:
        return option
    if re.search(r"pompano rig", option, re.IGNORECASE):
        return "Fish finder rig with a float bead above the hook"
    if re.search(r"stinger|trailing treble", option, re.IGNORECASE):
        return re.sub(
            r"\s*(?:with|and) (?:a )?(?:trailing treble|stinger)(?: hook)?",
            "",
            re.sub(r"stinger rig", "rig", option, flags=re.IGNORECASE),
            flags=re.IGNORECASE,
        )
    return "Fish finder rig or a single dropper loop (one hook)"


_RIG_WORD = re.compile(
    r"\b(?:rigs?|jigs?|hooks?|droppers?|sabiki|floats?|bobbers?|fly|flies|spoons?|lures?|"
    r"leaders?|nets?|free-lined|plugs?|swimbaits?|darts?)\b",
    re.IGNORECASE,
)


# A rig choice in its own right (a leader is part of one, not a choice).
_RIG_CHOICE = re.compile(
    r"\b(?:rigs?|jigs?|droppers?|sabiki|floats?|bobbers?|fly|flies|spoons?|lures?|"
    r"nets?|free-lined|plugs?|swimbaits?|darts?)\b",
    re.IGNORECASE,
)
# Washington exempts forage fish jigs (a sabiki is one) from its hook rules.
_SABIKI_EXEMPT = {"WA"}


def _rig_options(rig: str) -> list[tuple[str, str]]:
    """*rig* as (separator, option) pairs: split at ";", and at "or" only
    between two rigs ("Hi-lo rig or jig", not "from pier or boat")."""
    parts: list[tuple[str, str]] = []
    for index, clause in enumerate(rig.split(";")):
        pieces = re.split(r"\s+or\s+", clause.strip())
        if len(pieces) > 1 and not all(_RIG_WORD.search(piece) for piece in pieces):
            pieces = [clause.strip()]
        for number, piece in enumerate(pieces):
            if piece:
                parts.append(("; " if index and not number else " or ", piece))
    return parts


def _fit_hooks(
    rig: str, limit: int, bait_only: bool, sabiki_ok: bool = False
) -> tuple[str, bool]:
    """*rig* with its options that carry more than *limit* hooks dropped
    when another rig is left, or rigged down to fit; descriptions ("drift
    over sandy bottom") stay. And whether anything changed."""
    parts = _rig_options(rig)

    def over(option: str) -> bool:
        # A bait-only limit leaves lures and an unbaited sabiki alone.
        if sabiki_ok and re.search(r"sabiki", option, re.IGNORECASE):
            return False
        if bait_only and (
            _LURE_OPTION.search(option) or re.search(r"sabiki", option, re.IGNORECASE)
        ):
            return False
        return _hooks_in(option) > limit

    if not any(over(option) for _, option in parts):
        return rig, False
    # Another rig that fits, for bait when the dropped one was for bait.
    fits = [
        option for _, option in parts if not over(option) and _RIG_CHOICE.search(option)
    ]
    dropped = [option for _, option in parts if over(option)]
    is_lure = lambda option: bool(_LURE_OPTION.search(option))
    drop = bool(fits) and (
        any(not is_lure(option) for option in fits)
        or all(is_lure(option) for option in dropped)
    )
    kept: list[tuple[str, str]] = []
    for separator, option in parts:
        if over(option):
            if drop:
                continue
            option = _fewer_hooks(option, limit)
        if option not in (text for _, text in kept):
            kept.append((separator, option))
    text = "".join(
        (separator if index else "") + option
        for index, (separator, option) in enumerate(kept)
    )
    return text[0].upper() + text[1:], True


def fit_tackle(
    species: dict[str, Any], regulation: Regulation | None
) -> dict[str, Any]:
    """*species*' bait, rig, hook and lure advice, changed where the spot's
    gear rules forbid it (a wire leader where metal leaders are illegal, a
    J-hook with bait where circle hooks are required, barbs where hooks
    must be barbless), with a note saying what changed and why."""
    rig = str(species["rig"])
    hook = str(species["hook_size"])
    lures = str(species["lures"])
    notes: list[str] = []
    # Not rules for a case the advice can't know (a salmon aboard).
    rules = (
        [rule for rule in regulation.gear if not _ONLY_IF.search(rule)]
        if regulation
        else []
    )
    gear = " ".join(rules)
    where = f"in {regulation.state}" if regulation else "here"
    if _WIRE_BAN.search(gear) and _WIRE.search(rig):
        rig = _WIRE.sub("heavy fluorocarbon or mono leader", rig)
        notes.append(
            f"Wire and metal leaders are illegal from shore and near shore {where}: "
            "use heavy fluorocarbon or mono, and hooks no wider than 1.5 in (gap)."
        )
    if _CIRCLE_RULE.search(gear) and re.search(
        r"bait|circle hook", gear, re.IGNORECASE
    ):
        stainless = re.search(r"non-stainless|corrodible", gear, re.IGNORECASE)
        kind = (
            "non-offset, non-stainless circle hook"
            if stainless
            else "non-offset circle hook"
        )
        if _NON_CIRCLE.search(hook) and not re.search(r"circle", hook, re.IGNORECASE):
            hook = _NON_CIRCLE.sub(kind, hook, count=1)
            hook = re.sub(r"\s+with stinger", "", hook)
            notes.append(
                f"Circle hooks are required with bait for this fish {where}: no J-hooks or trebles on bait."
            )
        elif (
            re.search(r"circle", hook, re.IGNORECASE)
            and stainless
            and "stainless" not in hook
        ):
            hook = re.sub(r"circle hook", kind, hook, count=1, flags=re.IGNORECASE)
            notes.append(
                f"Use non-stainless circle hooks {where}, so a lost hook rusts out."
            )
        if re.search(r"treble|stinger", rig, re.IGNORECASE):
            notes.append(
                "Stinger and treble rigs are for lures only here; don't fish them with natural bait."
            )
    if _TREBLE_BAN.search(gear) and re.search(
        r"treble", f"{rig} {hook}", re.IGNORECASE
    ):
        notes.append(f"Treble hooks are prohibited with bait for this fish {where}.")
    limit, bait_only = hook_limit(rules)
    if limit is not None:
        rig, changed = _fit_hooks(
            rig,
            limit,
            bait_only,
            sabiki_ok=bool(regulation and regulation.state in _SABIKI_EXEMPT),
        )
        if changed:
            hooks = "one hook" if limit == 1 else f"{limit} hooks"
            if bait_only:
                notes.append(
                    f"Only {hooks} on a line with natural bait for this fish {where}: no hi-lo, pompano or other multi-hook bait rigs."
                )
            else:
                notes.append(
                    f"No more than {hooks} on a line {where}: cut multi-hook rigs like a sabiki down to fit."
                )
    if _BARBLESS_RULE.search(gear) and "barbless" not in hook.lower():
        hook = f"{hook}, barbless (or pinch the barbs flat)"
        notes.append(
            f"Barbless hooks are required {where}: pinch down barbs or buy barbless."
        )
    return {
        "bait": species["bait"],
        "rig": rig,
        "hook_size": hook,
        "lures": lures,
        "tackle_notes": notes,
        "max_hooks": limit,
        "max_hooks_bait_only": bait_only,
    }


class GuidanceBasis(BaseModel):
    water_temp_f: float
    water_temp_is_fallback: bool
    month: int
    region: str
    season_zone: str = ""
    """The local fishing area whose seasons were used ("" = the region's)."""
    reg_areas: list[str] = []
    """The state's regulation areas the spot is in
    (`app.domain.regulation_areas`), whose limits the picks carry."""
    state: str | None = None
    """Whose rules apply (two-letter state); None when unknown."""


class CalendarLevel(str, Enum):
    PEAK = "peak"
    GOOD = "good"
    NONE = ""


class CalendarRow(BaseModel):
    id: str
    name: str
    months: list[CalendarLevel]
    """12 entries, January first."""
    legal: list[str | None] = []
    """12 entries, January first: the spot's season status for keeping one
    mid-month ("open", "closed", "release_only", "check"; None without a
    rule). Empty when the state isn't known."""


class PackRow(BaseModel):
    kind: str
    """lure | color | bait | rig | hook | weight"""
    label: str
    value: str


class PackForToday(BaseModel):
    """The original "Pack for Today" card: one short tackle list for the
    day's working species, adjusted for conditions."""

    headline: str
    rows: list[PackRow]


class SeasonFish(BaseModel):
    """One fish that's in season and legal to keep here today, for counting
    the season (every one, not only the top picks)."""

    id: str
    score: float
    targets: list[str] = []
    boat: bool = False
    # Closed to keeping today (catch and release only): still a day's
    # fishing for someone who lets them go.
    release_only: bool = False


class FishingGuidance(BaseModel):
    basis: GuidanceBasis
    species: list[SpeciesPick]
    tackle_note: str | None = None
    pack: PackForToday | None = None
    more_species: list[SpeciesPick] = []
    """The next shore picks after `species`, up to SHORTLIST in all: a
    profile can lift one of these into the top few (a flounder angler's
    flounder ranked seventh). Never shown as they are; see
    app.domain.personalize."""
    more_boat_species: list[SpeciesPick] = []
    """The same for `boat_species`."""
    boat_species: list[SpeciesPick] = []
    """Top boat-only picks (offshore/charter fish), merged into `species`
    by app.domain.personalize for anglers who fish from a boat."""
    tidal_species: list[SpeciesPick] = []
    """Top brackish/freshwater-edge picks (tidal creeks and rivers), merged
    in for kayak, wade, bridge and inshore-boat anglers."""
    release_species: list[SpeciesPick] = []
    """Fish biting here that this state closes to harvest right now (a
    closed season, or catch-and-release only): never mixed into the picks
    above, shown on their own as catch-and-release targets."""
    legal_now: dict[str, str | None] = {}
    """Today's season for keeping each fish that lives here (every kind:
    shore, boat, river), by id: "open", "closed", "release_only",
    "prohibited", "check", or None without a rule. Empty when the state
    isn't known. Anything that names a fish (runs, calendars) checks it."""
    calendar: list[CalendarRow] = []
    """Every catalogue species offered in the region, month by month --
    the legacy "Species Calendar" (`build_species_calendar`)."""
    season_fish: list[SeasonFish] = []
    """Every shore and boat fish in season and open to keep here today
    (the picks above are only the top few), so the score's season line
    can count them all, or only the groups an angler fishes for."""
    disclaimer: str = DISCLAIMER


@lru_cache(maxsize=1)
def load_regulations() -> dict[str, Any]:
    return dict(json.loads(_REGULATIONS_PATH.read_text()))


def _months_between(as_of: str, today: date) -> int | None:
    try:
        year, month = (int(part) for part in as_of.split("-")[:2])
    except ValueError:
        return None
    return (today.year - year) * 12 + (today.month - month)


_MONTHS = {
    name: index
    for index, name in enumerate(
        (
            "jan",
            "feb",
            "mar",
            "apr",
            "may",
            "jun",
            "jul",
            "aug",
            "sep",
            "oct",
            "nov",
            "dec",
        ),
        start=1,
    )
}
_MONTH_NAMES = (
    "January", "February", "March", "April", "May", "June", "July",
    "August", "September", "October", "November", "December",
)  # fmt: skip
_MONTH = (
    r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
    r"(?:\s+\d{1,2})?(?:,\s*20\d\d)?"
)
_RANGE = re.compile(_MONTH + r"\s*(?:–|-|—|through|to)\s*" + _MONTH, re.IGNORECASE)
_DAYS_IN_MONTH = re.compile(
    r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})"
    r"\s*(?:–|-|—)\s*(\d{1,2})\b",
    re.IGNORECASE,
)
# Dates that describe when the fish is around or typically allowed, not
# the legal season: never read as a closure.
_NOT_A_SEASON = re.compile(
    r"peak|rare|stray|occasional|typically|when open|run\b|runs\b"
    r"|(?<!rest of the )years?\b|in most",
    re.IGNORECASE,
)


def _months_in(text: str) -> set[int]:
    """Every month covered by the "Apr 1 – Jun 30", "Dec–Jan" ranges in
    *text* (ranges can wrap the new year)."""
    months: set[int] = set()
    # Days within one month ("Sept 1-30", "Oct 9-11").
    for match in _DAYS_IN_MONTH.finditer(text):
        months.add(_MONTHS[match.group(1).lower()])
    for match in _RANGE.finditer(text):
        start, end = _MONTHS[match.group(1).lower()], _MONTHS[match.group(2).lower()]
        month = start
        while True:
            months.add(month)
            if month == end:
                break
            month = month % 12 + 1
    return months


_CHECK = "Season varies: check the official rules before keeping"
_FEDERAL_CLOSED = (
    "Closed in federal waters now; state waters stay open: check before keeping"
)


def season_status(
    season: str | None,
    month: int,
    *,
    resident: bool | None = None,
    year: int | None = None,
) -> tuple[str | None, str | None]:
    """(status, note) for *month* from a snapshot season line: no harvest,
    catch-and-release only, closed or open by its dates, or "check" when it
    varies. Descriptive dates ("peak Apr–Sep", "rare stray Jun–Sep") are
    never read as a closure."""
    if not season:
        return None, None
    text = season.strip()
    low = text.lower()
    # "2026: open Sept 1-30 only", "Unlawful ... in 2026": one year's rule
    # says nothing about the next.
    # Not a proclamation's number ("FF-45-2026"), a start ("since 2026",
    # "effective 2022") or a side note's year.
    dated = re.sub(
        r"\b[A-Z]{1,3}-\d+-20\d\d\b",
        "",
        # A bare "(2026)" is the season's own year, not a side note.
        _without_asides(re.sub(r"\((20\d\d)\)", r"\1", text)),
    )
    years = [
        int(y)
        for y in re.findall(
            r"(?<!since )(?<!effective )(?<!from )\b(20\d\d)\b", dated, re.IGNORECASE
        )
    ]
    if year is not None and years and max(years) < year:
        return "check", f"The {max(years)} season is over: check this year's dates"
    special = _special_season(text, low, month, resident)
    if special is not None:
        return special
    if re.search(
        r"prohibit|closed to retention|closed year-round|no harvest|no take", low
    ) and not re.search(r"many areas|some areas", low):
        return "prohibited", "No harvest: release it"
    if re.search(r"catch[- ]and[- ]release only|c&r only", low):
        return "release_only", "Catch-and-release only"
    if low.startswith(("varies", "set annually")):
        return "check", _CHECK
    # Dates after "closed" are the closure, never the open season ("Mar 1
    # through May 31 CLOSED" puts them before it).
    closed_part = re.search(r"\bclosed\b.*", text, re.IGNORECASE)
    if closed_part:
        closed = _months_in(closed_part.group(0)) or _months_in(text)
        if month in closed:
            if "federal" in closed_part.group(0).lower() and "state waters" in low:
                # Federal waters closed, state waters open: not closed to
                # someone fishing from shore.
                return "check", _FEDERAL_CLOSED
            where = " in federal waters" if "federal" in low else ""
            return "closed", f"Closed season now{where}: check before keeping"
        if closed:
            return "open", None
    if low.startswith(("open year-round", "year-round")):
        return "open", None
    if not closed_part and not _NOT_A_SEASON.search(low):
        open_months = _months_in(text)
        if open_months:
            if month in _part_months(text):
                return "check", "Open only part of this month: check the dates"
            if month in open_months:
                return "open", None
            following = [(month + step - 1) % 12 + 1 for step in range(1, 13)]
            opens = _MONTH_NAMES[next(m for m in following if m in open_months) - 1]
            if re.search(r"varies|vary", low):
                return (
                    "check",
                    f"Likely closed now (opens in {opens}): check the official rules",
                )
            return "closed", f"Closed season now: opens in {opens}"
    if re.search(
        r"season|varies|vary|check|set annually|quota|closure|closed|restricted", low
    ):
        return "check", _CHECK
    # The state's own catch-all line ("Not on ...'s list; federal rules can
    # apply in federal waters") is no season at all.
    if re.search(r"\brules\b|federal|permit|proclamation", low) and not low.startswith(
        "not on"
    ):
        if "federal" in low:
            return (
                "check",
                "Federal rules apply: check the current season before keeping",
            )
        return "check", _CHECK
    return None, None


def _part_months(text: str) -> set[int]:
    """Months a "Sept 1-14" window covers only part of."""
    return {
        _MONTHS[match.group(1).lower()]
        for match in _DAYS_IN_MONTH.finditer(text)
        if int(match.group(2)) > 1 or int(match.group(3)) < 28
    }


def _opens_in(open_months: set[int], month: int) -> str:
    following = [(month + step - 1) % 12 + 1 for step in range(1, 13)]
    return _MONTH_NAMES[next(m for m in following if m in open_months) - 1]


def _without_asides(text: str) -> str:
    return re.sub(r"\([^)]*\)", "", text)


_POSSESSION_BAN = re.compile(
    r"illegal to possess|unlawful to (?:possess|keep)|zero possession"
    r"|no possession allowed|may not (?:be kept|keep)|no retention"
    r"|^no\b.*\bmay be kept|^release\b",
    re.IGNORECASE,
)
_PART_OF_AREA = re.compile(
    r"\b(?:north|south|east|west) of\b|\briver only\b|^\w+ river only"
    r"|shallower than|deeper than",
    re.IGNORECASE,
)


def _special_season(
    text: str, low: str, month: int, resident: bool | None = None
) -> tuple[str | None, str | None] | None:
    """Season lines whose answer depends on more than the month: bans worded
    as "unlawful to possess", seasons that differ by gear, boat or shore,
    residency or part of the water. Each says which part is closed instead
    of a blanket open or closed; None when the line is none of these."""
    bare = _without_asides(text)
    # "Open year-round in state waters (Atlantic federal waters closed Mar
    # 27 - Dec 31)", "Open year-round (west-side Kodiak closed May 1 - June
    # 30)": the closure is for part of the water only.
    partial = re.match(r"open year-round[^(]*\(([^)]*\bclosed\b[^)]*)\)", low)
    if partial and _months_in(partial.group(1)):
        if month not in _months_in(partial.group(1)):
            return "open", None
        if "federal" in partial.group(1):
            return "check", _FEDERAL_CLOSED
        return "check", "Closed in part of this water now: check where before keeping"
    # "No closed season in state waters (out to 3 miles); federal waters
    # closed Jan 1 - Apr 30" / "... federal waters open May 1 - June 30 only".
    if re.match(r"no closed season in state waters", low):
        federal = low.partition("federal waters")[2]
        months = _months_in(federal)
        if not federal or not months:
            return (
                "check",
                "Open in state waters; federal waters have their own season: check before keeping",
            )
        federal_closed = month in months if "closed" in federal else month not in months
        if federal_closed:
            return "check", _FEDERAL_CLOSED
        return "open", None
    if re.search(r"unlawful to (?:fish for|intentionally capture)", low):
        return "no_fishing", "Closed to fishing for it: don't target it"
    if _POSSESSION_BAN.search(bare) and not _months_in(bare):
        return "prohibited", "No harvest: release it"
    # "Unlawful to possess Jan 1 - 31 north of the bridge and March 1 - 15
    # south of it": a closure by date, maybe only in part of the state.
    ban = re.match(r"(?:unlawful|illegal) to possess\b(.*)", low)
    if ban and _months_in(ban.group(1)):
        if month not in _months_in(ban.group(1)):
            return "open", None
        if _PART_OF_AREA.search(ban.group(1)):
            return (
                "check",
                "Closed in part of this state now: check where before keeping",
            )
        return "closed", "Closed season now: check before keeping"
    # "Open except March 1 - 31 (no possession)".
    exception = re.match(r"open (?:year-round )?except\b(.*)", low)
    if exception and _months_in(exception.group(1)):
        closed = _months_in(exception.group(1))
        if month in closed:
            opens = _opens_in(set(range(1, 13)) - closed, month)
            return "closed", f"Closed season now: opens in {opens}"
        return "open", None
    # Gear: "Pots: March 1 - Nov 30; other gear year-round" and "Open Jan 1 -
    # Aug 31 (year-round with baited pots)".
    pots = re.match(r"pots?:([^;]*);\s*other gear year-round", low)
    if pots and _months_in(pots.group(1)):
        if month in _months_in(pots.group(1)):
            return "open", None
        return (
            "check",
            "Closed to pots now; other gear stays open: check before keeping",
        )
    gear = re.search(r"\((year-round (?:with|for) [^)]*)\)", text, re.IGNORECASE)
    if gear and _months_in(bare):
        if month in _months_in(bare):
            return "open", None
        opens = _opens_in(_months_in(bare), month)
        return (
            "check",
            f"Closed to hook and line now (opens in {opens}); open {gear.group(1)}",
        )
    # Shore and boat: "Shore anglers and divers: open year-round. Boat
    # anglers: March 1 - Dec 31".
    boat = re.search(r"boat anglers?:(.*)", low)
    if boat and "open year-round" in low[: boat.start()] and _months_in(boat.group(1)):
        boat_months = _months_in(boat.group(1))
        if month in boat_months:
            return "open", None
        opens = _opens_in(boat_months, month)
        return "check", f"Open from shore; closed from a boat now (opens in {opens})"
    # Residency: "Residents: open year-round. Nonresidents: July 1 - Aug 25 only".
    visitors = re.search(r"nonresidents?:(.*)", low)
    if visitors and re.match(r"residents?: open year-round", low):
        visitor_months = _months_in(visitors.group(1))
        if visitor_months and month not in visitor_months:
            opens = _opens_in(visitor_months, month)
            # Known residency: the rule for them, not both.
            if resident is True:
                return "open", None
            if resident is False:
                return "closed", f"Closed to nonresidents now: opens in {opens}"
            return (
                "check",
                f"Open to residents; closed to nonresidents now (opens in {opens})",
            )
        if visitor_months:
            return "open", None
    # "From 6 p.m. on the Friday before the first Wednesday in October to the
    # first Wednesday after March 15": whole months between are open, the
    # edge months open or close partway through.
    span = re.match(r"from\b(.*?)\bto\b(.*)", low)
    if span:
        starts = re.findall(
            r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)", span.group(1)
        )
        ends = re.findall(
            r"\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)", span.group(2)
        )
        if starts and ends:
            first, last = _MONTHS[starts[-1]], _MONTHS[ends[-1]]
            if month in (first, last):
                return (
                    "check",
                    "Opens or closes partway through this month: check the dates",
                )
            inside = _months_in(f"{_MONTH_NAMES[first - 1]}-{_MONTH_NAMES[last - 1]}")
            if month in inside:
                return "open", None
            return "closed", f"Closed season now: opens in {_MONTH_NAMES[first - 1]}"
    if re.search(r"may be kept only alive", low):
        return (
            "check",
            "Marine-life rules: may be kept only alive, with limits: check before keeping",
        )
    if re.match(r"open in (?:\w+ )?state waters", low):
        return (
            "check",
            "Open in state waters; federal waters have their own season: check before keeping",
        )
    if _PART_OF_AREA.search(low) and re.search(r"\bonly\b", low):
        return "check", "Open only in part of this water: check where before keeping"
    if re.match(r"open with the\b", low):
        return "check", _CHECK
    return None


_VERIFIED_DIR = _DATA_DIR / "regulations_verified"


@lru_cache(maxsize=1)
def load_verified_regulations() -> dict[str, dict[str, Any]]:
    """app/data/regulations_verified/<STATE>.json: limits, seasons and gear
    rules checked against each state agency's official pages, by state."""
    states: dict[str, dict[str, Any]] = {}
    for path in sorted(_VERIFIED_DIR.glob("*.json")):
        data = json.loads(path.read_text())
        states[data["state"]] = data
    return states


_PERMITS_PATH = _DATA_DIR / "permits.json"


@lru_cache(maxsize=1)
def load_permit_catalog() -> dict[str, dict[str, Any]]:
    """app/data/permits.json by id: every permit, tag, stamp and license
    an angler can add to their profile."""
    data = json.loads(_PERMITS_PATH.read_text())
    return {permit["id"]: permit for permit in data["permits"]}


def _permit_checks(
    state_code: str,
    texts: list[str],
    unlocks: dict[str, str],
    held: frozenset[str] | None,
) -> list[PermitCheck]:
    """The permits a rule's *texts* (gear, season, bag) require in
    *state_code*, then the ones its `with_permit` *unlocks* name."""
    catalog = load_permit_catalog()
    joined = " ".join(texts)
    checks: list[PermitCheck] = []
    for permit in catalog.values():
        if permit["id"] in unlocks:
            continue
        if "US" not in permit["states"] and state_code not in permit["states"]:
            continue
        if any(re.search(p, joined, re.IGNORECASE) for p in permit["patterns"]):
            checks.append(_check(permit, "needed", None, held))
    for permit_id, text in unlocks.items():
        if permit_id in catalog:
            checks.append(_check(catalog[permit_id], "unlocks", text, held))
    return checks


def _check(
    permit: dict[str, Any], kind: str, text: str | None, held: frozenset[str] | None
) -> PermitCheck:
    return PermitCheck(
        id=permit["id"],
        name=permit["name"],
        issuer=permit["issuer"],
        url=permit["url"],
        kind=kind,
        text=text,
        held=None if held is None else permit["id"] in held,
    )


def _verified_entry(state: dict[str, Any], species_id: str) -> dict[str, Any] | None:
    entry = state["species"].get(species_id)
    seen = {species_id}
    while entry is not None and "same_as" in entry:
        target = entry["same_as"]
        if target in seen:
            raise ValueError(f"same_as loop at {species_id}")
        seen.add(target)
        entry = state["species"].get(target)
    return entry


_SHELLFISH_WORDS = (
    "crab",
    "squid",
    "lobster",
    "shrimp",
    "prawn",
    "clam",
    "oyster",
    "scallop",
    "octopus",
    "mussel",
)


# Freshwater fish that turn up in brackish water: states manage them under
# their freshwater rules, so a saltwater catch-all says nothing about them.
_FRESHWATER_IDS = frozenset(
    {
        "largemouth-bass",
        "bluegill",
        "redear-sunfish-shellcracker",
        "warmouth",
        "yellow-perch",
        "channel-catfish",
        "blue-catfish",
        "flathead-catfish",
        "alligator-gar",
        "longnose-gar",
        "spotted-gar",
        "shortnose-gar",
        "florida-gar",
        "bowfin",
        "freshwater-drum",
        "gizzard-shad",
        "tilapia-invasive-florida",
        "dolly-varden",
        "arctic-char-sea-run",
        "white-perch",
    }
)


@lru_cache(maxsize=1)
def _state_regions() -> dict[str, frozenset[str]]:
    """The conditions regions each state's curated spots fall in."""
    from app.providers.locations import load_curated_locations

    # Coastal states with no curated spot yet ("my location" points there).
    regions: dict[str, set[str]] = {"NH": {"atlantic_north"}, "CT": {"atlantic_north"}}
    for location in load_curated_locations():
        regions.setdefault(location.state, set()).add(location.conditions_region)
    return {state: frozenset(found) for state, found in regions.items()}


@lru_cache(maxsize=1)
def _home_regions() -> dict[str, frozenset[str]]:
    return {s["id"]: frozenset(s["regions"]) for s in load_catalogue()}


def _lives_off(species_id: str, state: str) -> bool:
    """Whether the fish is found off *state* at all: a state's catch-all
    rule says nothing about a fish from another coast."""
    return bool(
        _home_regions().get(species_id, frozenset())
        & _state_regions().get(state, frozenset())
    )


def _is_shellfish(species_id: str) -> bool:
    """Crabs, squid and other invertebrates: a state's finfish catch-all
    doesn't cover them."""
    return any(word in species_id for word in _SHELLFISH_WORDS)


def _with_changes_in_effect(entry: dict[str, Any], today: date) -> dict[str, Any]:
    """Apply an entry's scheduled rule changes that have taken effect.

    `changes` lists {"from": "YYYY-MM-DD", ...fields}, oldest first: a new
    limit announced ahead of time switches over on its own date."""
    changes = entry.get("changes")
    if not changes:
        return entry
    merged = {k: v for k, v in entry.items() if k != "changes"}
    for change in changes:
        if today >= date.fromisoformat(change["from"]):
            merged.update({k: v for k, v in change.items() if k != "from"})
    return merged


_MEASURE_WORDS = (
    ("LJFL", re.compile(r"lower jaw fork|\bLJFL\b", re.IGNORECASE)),
    ("CFL", re.compile(r"curved fork|\bCFL\b", re.IGNORECASE)),
    ("FL", re.compile(r"fork length|\bFL\b", re.IGNORECASE)),
    (
        "CW",
        re.compile(
            r"carapace width|across the (?:shell|back)|spike to spike|\bCW\b",
            re.IGNORECASE,
        ),
    ),
    ("CL", re.compile(r"carapace length|eye socket|\bCL\b", re.IGNORECASE)),
    ("TL", re.compile(r"total length|\bTL\b", re.IGNORECASE)),
)


def _measure_of(fields: dict[str, Any], state: dict[str, Any]) -> str | None:
    """How *fields*' size limit is measured: the entry's own `measure`, the
    kind named in its text, else the state's default (`measure`, from the
    agency's own definition). None when the rule has no length."""
    text = str(fields.get("min_size") or "")
    if not re.search(r"\d", text):
        return None
    if fields.get("measure"):
        return str(fields["measure"])
    for measure, pattern in _MEASURE_WORDS:
        if pattern.search(text):
            return measure
    if re.search(r"\blb\b|pound", text):
        return None
    return state.get("measure")


def _period_status(fields: dict[str, Any], today: date) -> tuple[str, str | None]:
    """open/closed from exact dates: `closed_periods`, or `open_periods`
    (closed outside them). A season set for one `year` says nothing about
    another: "check" then."""
    year = fields.get("year")
    if year is not None and today.year != year:
        return "check", f"The {year} season is over: check this year's dates"
    opens = fields.get("open_periods")
    if opens is not None:
        if any(_in_period(today, start, end) for start, end in opens):
            return "open", None
        return "closed", "Closed season now: catch and release only"
    if any(_in_period(today, s, e) for s, e in fields.get("closed_periods") or []):
        return "closed", "Closed season now: catch and release only"
    return "open", None


_RESTRICTED = frozenset({"closed", "release_only", "prohibited", "no_fishing"})
_GROUPS_PATH = _DATA_DIR / "species_groups.json"


@lru_cache(maxsize=1)
def _species_groups() -> dict[str, tuple[str, tuple[str, ...]]]:
    """Fish id -> (group word, every member), from species_groups.json."""
    data = json.loads(_GROUPS_PATH.read_text())["groups"]
    out: dict[str, tuple[str, tuple[str, ...]]] = {}
    for group in data.values():
        members = tuple(group["members"])
        for member in members:
            out[member] = (group["word"], members)
    return out


def _group_of(species_id: str) -> tuple[str, tuple[str, ...]] | None:
    return _species_groups().get(species_id)


def _covers_group(entry: dict[str, Any] | None, word: str) -> bool:
    """Whether a rule says it's for the whole group: "all flounder
    species", "applies to all flounder", "one rule for ... flounder"."""
    if not entry:
        return False
    text = " ".join(
        str(entry.get(key) or "") for key in ("notes", "season", "bag_limit")
    )
    return bool(
        re.search(
            rf"\ball (?:\w+ )?{word}s?(?: species)?\b|\ball species of {word}"
            rf"|applies to all\b[^.]*\b{word}|one rule for\b[^.]*\b{word}",
            text,
            re.IGNORECASE,
        )
    )


def _verified_regulation(
    state_code: str,
    species_id: str,
    today: date,
    areas: frozenset[str],
    catch_all: bool = True,
    resident: bool | None = None,
    permits: frozenset[str] | None = None,
) -> Regulation | None:
    state = load_verified_regulations().get(state_code)
    if state is None:
        return None
    covers = state.get("covers")
    if covers and areas and not set(covers["areas"]) & areas:
        # The checked rules are for another part of the state (Maryland's
        # ocean side, not its Chesapeake Bay): not these.
        return None
    entry = _verified_entry(state, species_id)
    group_note: str | None = None
    group = _group_of(species_id)
    if entry is None and group is not None:
        word, members = group
        siblings = [
            m
            for m in members
            if m != species_id and _verified_entry(state, m) is not None
        ]
        # A rule written for the whole group ("all flounder species",
        # "one rule for Gulf, southern, summer and fringed flounder") covers
        # this fish too.
        cover = next(
            (m for m in siblings if _covers_group(_verified_entry(state, m), word)),
            None,
        )
        if cover is not None:
            entry = _verified_entry(state, cover)
        elif catch_all:
            # Otherwise a group the state restricts today (closed, release
            # only, banned) is never "not listed, no limit" for its other
            # members: they're "check".
            restricted = [
                m
                for m in siblings
                if (
                    rule := _verified_regulation(
                        state_code, m, today, areas, False, resident, None
                    )
                )
                is not None
                and rule.season_status in _RESTRICTED
            ]
            if restricted:
                group_note = (
                    f"{state_code} restricts {word} now and doesn't name this one "
                    "separately: check the official rules before keeping it"
                )
    if (
        entry is None
        and catch_all
        and state.get("unlisted")
        and not _is_shellfish(species_id)
        and species_id not in _FRESHWATER_IDS
        and _lives_off(species_id, state_code)
    ):
        # The agency's own catch-all for fish it doesn't list by name
        # (Florida's "2 fish or 100 lb", Texas's "no limit", Washington's
        # "unclassified marine fish: closed").
        entry = state["unlisted"]
    if entry is None:
        return None
    entry = _with_changes_in_effect(entry, today)
    variants = entry.get("variants") or []
    matched = next((v for v in variants if set(v["areas"]) & areas), None)
    fields = {k: v for k, v in entry.items() if k not in ("variants", "elsewhere")}
    if matched is not None:
        fields.update({k: v for k, v in matched.items() if k not in ("areas", "label")})
    # Residents and nonresidents: when we know which the angler is (their
    # home spot's state), their own limits replace the text that gives both.
    kind = None if resident is None else ("resident" if resident else "nonresident")
    residency = kind
    if residency and isinstance(fields.get(residency), dict):
        fields.update(fields[residency])
    else:
        residency = None
    fields.pop("resident", None)
    fields.pop("nonresident", None)
    unlocks: dict[str, str] = dict(fields.pop("with_permit", None) or {})

    gear = _gear_here(fields.get("gear") or [], areas, today)
    for group in state.get("gear_groups", {}).get(fields.get("gear_group", ""), []):
        who = group.get("who")
        if (
            who
            and resident is not None
            and who != ("resident" if resident else "nonresident")
        ):
            continue
        if who and resident is not None:
            residency = residency or str(who)
        prefix = (
            f"{'Residents' if who == 'resident' else 'Nonresidents'}: "
            if who and resident is None
            else ""
        )
        lines = _gear_here(group["gear"], areas, today)
        if not group["areas"] or set(group["areas"]) & areas:
            gear.extend(prefix + g for g in lines)
        elif not areas:  # no spot: every area's rule, said for where
            gear.extend(
                f"{group.get('label', 'Some areas')}: {prefix}{g}" for g in lines
            )

    status: str | None
    note: str | None
    if fields.get("prohibited"):
        status, note = "prohibited", "No harvest: release it"
    elif fields.get("release_only"):
        status, note = "release_only", "Catch-and-release only"
    elif variants and matched is None and not (areas and entry.get("elsewhere")):
        # `elsewhere`: the base fields are the rule outside the listed
        # areas (Washington's shiner perch, closed only in Hood Canal).
        status, note = "check", "Varies by area in this state: see each area below"
    elif (
        fields.get("open_periods") is not None
        or fields.get("closed_periods")
        or fields.get("year")
    ):
        status, note = _period_status(fields, today)
    else:
        status, note = season_status(
            fields.get("season"), today.month, resident=resident, year=today.year
        )
    if group_note is not None and status not in _RESTRICTED:
        status, note = "check", group_note
    # Some closures ban fishing for the fish, not just keeping it: then it's
    # not catch-and-release either (Washington's closed seasons; Maine's
    # Kennebec striped bass in winter).
    if status in ("closed", "release_only") and (
        (status == "closed" and state.get("closed_means_no_fishing"))
        or any(
            _in_period(today, start, end)
            for start, end in fields.get("no_fishing_periods") or []
        )
    ):
        status, note = "no_fishing", "Closed to fishing for it now: don't target it"
    # California's groundfish: open year-round from shore, piers and jetties
    # but closed from a boat part of the year (and nearshore species longer).
    boat_periods = fields.get("boat_open_periods")
    if species_id in state.get("nearshore_species", ()) and fields.get(
        "boat_open_periods_nearshore"
    ):
        boat_periods = fields["boat_open_periods_nearshore"]
    boat_status: str | None = None
    if boat_periods is not None and status == "open":
        if any(_in_period(today, start, end) for start, end in boat_periods):
            boat_status = "open"
        else:
            boat_status = "closed"
            note = "Open from shore, piers and jetties; closed from a boat now"
    return Regulation(
        state=state_code,
        min_size=fields.get("min_size"),
        bag_limit=fields.get("bag_limit"),
        season=fields.get("season"),
        notes=fields.get("notes"),
        source_url=fields.get("source_url") or state.get("source_url"),
        as_of=state["checked"][:7],
        # Rules change: a check this old is due another.
        possibly_outdated=(_months_between(state["checked"][:7], today) or 0)
        > _REGULATIONS_STALE_MONTHS,
        season_status=status,
        season_note=note,
        boat_season_status=boat_status,
        verified=True,
        checked=state["checked"],
        permits=_permit_checks(
            state_code,
            [
                *gear,
                str(fields.get("season") or ""),
                str(fields.get("bag_limit") or ""),
            ],
            unlocks,
            permits,
        ),
        residency=residency
        or (
            kind
            if matched is None
            and any(isinstance(v.get(kind or ""), dict) for v in variants)
            else None
        ),
        measure=(measure := _measure_of(fields, state)),
        measure_how=(state.get("measure_how") or {}).get(measure or "")
        if fields.get("min_size")
        else None,
        gear=gear,
        area=matched["label"] if matched else (covers or {}).get("label"),
        variants=(
            [
                RegulationVariant(
                    label=v["label"],
                    min_size=v.get("min_size", entry.get("min_size")),
                    bag_limit=v.get("bag_limit", entry.get("bag_limit")),
                    season=v.get("season", entry.get("season")),
                )
                for v in (
                    # Each area's limits for this angler, when known.
                    {**v, **(v.get(kind) or {})}
                    for v in variants
                )
            ]
            if matched is None
            else []
        ),
    )


_PACIFIC_STATES = frozenset({"CA", "OR", "WA", "AK", "HI"})


@lru_cache(maxsize=1)
def _federal_only_ids() -> frozenset[str]:
    return frozenset(s["id"] for s in load_catalogue() if s.get("federal_waters_only"))


def _federal_waters_check(
    regulation: Regulation, species_id: str, state: str
) -> Regulation:
    """A fish that only lives offshore in federal waters (deep groupers and
    tilefish, wreckfish, tunas, billfish, pelagic sharks) follows the federal
    season there, not the state's "no closed season in state waters": until
    a federal season is on record, it's "check", never open."""
    if (
        species_id in _federal_only_ids()
        and state not in _PACIFIC_STATES
        and regulation.season_status == "open"
    ):
        return regulation.model_copy(
            update={
                "season_status": "check",
                "season_note": "Lives in federal waters: NOAA Fisheries' federal "
                "season applies, so check it before you go",
            }
        )
    return regulation


def regulation_for(
    species_id: str,
    state: str,
    today: date,
    areas: frozenset[str] = frozenset(),
    catch_all: bool = True,
    resident: bool | None = None,
    permits: frozenset[str] | None = None,
) -> Regulation | None:
    """*species_id*'s limits in *state* (in its regulation *areas*, when
    the state splits them; `app.domain.regulation_areas`): the verified
    rules when the state's official pages have been checked for this fish,
    else the older snapshot, else `None` (never a guess borrowed from
    another state)."""
    verified = _verified_regulation(
        state, species_id, today, areas, catch_all, resident, permits
    )
    if verified is not None:
        return _federal_waters_check(verified, species_id, state)
    data = load_regulations()
    entry = data["states"].get(state, {}).get(species_id)
    if entry is None:
        return None
    age = _months_between(data["as_of"], today)

    def text(field: str) -> str | None:
        # A few legacy entries hold a bare number ("bag_limit": 10).
        value = entry.get(field)
        return None if value is None else str(value)

    status, note = season_status(text("season"), today.month, year=today.year)
    # Exact closure dates (`closed_periods`, "MM-DD" pairs from
    # scripts/guidance_corrections.py) beat the month-level reading of the
    # season text: "Closed Oct 15 - Nov 30" is open on Oct 10.
    periods = entry.get("closed_periods")
    if periods:
        if any(_in_period(today, start, end) for start, end in periods):
            status, note = "closed", "Closed season now: catch and release only"
        elif status == "closed":
            status, note = "open", None
    legacy = Regulation(
        state=state,
        season_status=status,
        season_note=note,
        min_size=text("min_size"),
        bag_limit=text("bag_limit"),
        season=text("season"),
        notes=text("notes"),
        source_url=data["state_sources"].get(state),
        as_of=data["as_of"],
        possibly_outdated=age is None or age > _REGULATIONS_STALE_MONTHS,
    )
    return _federal_waters_check(legacy, species_id, state)


@lru_cache(maxsize=1)
def load_catalogue() -> tuple[dict[str, Any], ...]:
    data = json.loads(_CATALOGUE_PATH.read_text())
    seasons = _regional_seasons()
    return tuple(
        _with_areas(species, seasons.get(species["id"], {}))
        for species in data["species"]
    )


def _with_areas(
    species: dict[str, Any], seasons: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    """*species* with its regional seasons. A local area that adds the fish
    to a region the catalogue doesn't list (striped bass in San Francisco
    Bay) lists that region too, with the area's months for it, so the Fish
    guide's region view finds it. `home_regions` keeps the catalogue's own
    list: elsewhere in that region the fish still isn't found."""
    zones = load_season_zones()
    regions = list(species["regions"])
    by_region = dict(seasons)
    for area, months in seasons.items():
        parent = zones.get(area, {}).get("region")
        if not parent or months.get("absent") or parent in species["regions"]:
            continue
        if parent not in regions:
            regions.append(parent)
        by_region.setdefault(parent, months)
    return {
        **species,
        "regions": regions,
        "home_regions": species["regions"],
        "season_by_region": by_region,
    }


@lru_cache(maxsize=1)
def _regional_seasons() -> dict[str, dict[str, dict[str, Any]]]:
    """app/data/regional_seasons.json: per-region or per-area peak/good
    months for fish whose timing differs by coast (the catalogue has one
    set, written for the Carolinas). An area's entry can instead be
    `{"absent": true}`: the fish isn't found there although its broad
    region has it (snook in Jacksonville, tarpon in Maine)."""
    data = json.loads(_REGIONAL_SEASONS_PATH.read_text())
    return {
        species_id: {
            area: (
                {"absent": True}
                if months.get("absent")
                else {"peak_months": months["peak"], "good_months": months["good"]}
            )
            for area, months in areas.items()
        }
        for species_id, areas in data["seasons"].items()
    }


@lru_cache(maxsize=1)
def load_season_zones() -> dict[str, dict[str, str]]:
    """app/data/season_zones.json: the local fishing areas (a spot's
    `season_zone`), each with its label and parent `conditions_region`."""
    zones: dict[str, dict[str, str]] = json.loads(_SEASON_ZONES_PATH.read_text())[
        "zones"
    ]
    return zones


def lives_in(species: dict[str, Any], region: str, zone: str = "") -> bool:
    """Whether *species* is found at a spot in *region* / local *zone*. The
    area's own entry decides when there is one: absent, or present with
    its own months (a fish the broad region misses, like pompano at
    Myrtle Beach); otherwise the catalogue's regions do."""
    area = species.get("season_by_region", {}).get(zone) if zone else None
    if area is not None:
        return not area.get("absent", False)
    return region in species.get("home_regions", species["regions"])


def for_region(species: dict[str, Any], region: str, zone: str = "") -> dict[str, Any]:
    """*species* with its peak/good months for local *zone*, else for
    *region*, where they differ from the catalogue's."""
    seasons = species.get("season_by_region", {})
    for key in (zone, region):
        override = seasons.get(key) if key else None
        if override and not override.get("absent"):
            return {**species, **override}
    return species


def _temperature_points(species: dict[str, Any], water_temp: float) -> float | None:
    """Legacy temperature fit; `None` when outside the survivable range."""
    if water_temp < species["temp_min"] or water_temp > species["temp_max"]:
        return None
    low, high = species["temp_ideal_low"], species["temp_ideal_high"]
    if low <= water_temp <= high:
        return _TEMP_POINTS
    if water_temp < low:
        span = low - species["temp_min"]
        return _TEMP_POINTS * (1 - (low - water_temp) / span) if span > 0 else 25.0
    span = species["temp_max"] - high
    return _TEMP_POINTS * (1 - (water_temp - high) / span) if span > 0 else 25.0


def _season_points(species: dict[str, Any], month: int) -> float:
    if month in species["peak_months"]:
        return _PEAK_POINTS
    if month in species["good_months"]:
        return _GOOD_POINTS
    return _OFF_SEASON_POINTS


def _conditions_modifier(
    tags: list[str],
    *,
    coast: str | None,
    wind_direction: str | None,
    wind_range_kt: tuple[float, float] | None,
    wave_range_ft: tuple[float, float] | None,
    hour: int | None,
) -> tuple[float, list[str]]:
    """Port of legacy `_conditions_modifier` (-5..+15 points) over the
    catalogue's condition tags (copied from legacy's species sets), plus
    a plain-language reason for every adjustment it makes."""
    points = 0.0
    reasons: list[str] = []

    if wind_direction and coast:
        onshore, offshore = onshore_offshore_dirs(coast)
        is_onshore, is_offshore = wind_direction in onshore, wind_direction in offshore
        if "onshore_wind" in tags:
            if is_onshore:
                points += 5
                reasons.append(
                    f"Onshore {wind_direction} wind pushes bait toward the beach"
                )
            elif is_offshore:
                points -= 3
                reasons.append(f"Offshore {wind_direction} wind works against it")
        elif "calm_water" in tags:
            # Only a light-to-moderate offshore breeze keeps it clear; a
            # strong one is just wind (scored below).
            strong = wind_range_kt is not None and wind_range_kt[1] > 16
            if is_offshore and not strong:
                points += 5
                reasons.append(f"Offshore {wind_direction} wind keeps the water clear")
            elif is_onshore:
                points -= 3
                reasons.append(
                    f"Onshore {wind_direction} wind muddies the water it likes"
                )

    # The day's top end decides too: "5 to 30 kt" is a near-gale by
    # afternoon, not a moderate 17 kt.
    if wind_range_kt is not None:
        wind_avg = sum(wind_range_kt) / 2
        wind_high = wind_range_kt[1]
        if "rough_surf" in tags:
            if 10 <= wind_avg <= 18 and wind_high <= 22:
                points += 3
                reasons.append("Moderate wind stirs up bait")
            elif wind_high < 7:
                points -= 2
                reasons.append("Too calm to stir up bait")
        elif "calm_water" in tags:
            if wind_high <= 10:
                points += 3
                reasons.append("Light wind suits it")
            elif wind_avg > 15 or wind_high > 20:
                points -= 2
                reasons.append("Windier than it likes")

    if wave_range_ft is not None:
        wave_avg = sum(wave_range_ft) / 2
        wave_high = wave_range_ft[1]
        if "rough_surf" in tags:
            if 2 <= wave_avg <= 5 and wave_high <= 6:
                points += 4
                reasons.append("Surf is concentrating bait in the troughs")
            elif wave_high < 1:
                points -= 1
                reasons.append("Flat surf")
        elif "calm_water" in tags:
            if wave_high <= 2:
                points += 4
                reasons.append("Calm surf suits it")
            elif wave_avg > 4 or wave_high > 6:
                points -= 2
                reasons.append("Rougher surf than it likes")

    if hour is not None:
        hour_points, hour_reasons = _hour_modifier(tags, hour)
        points += hour_points
        reasons.extend(hour_reasons)

    return points, reasons


def _hour_modifier(tags: list[str], hour: int) -> tuple[float, list[str]]:
    """Points for the time of day: low-light feeders at dawn and dusk,
    bright-light ones at midday."""
    low_light = hour < 7 or hour > 18
    midday = 10 <= hour <= 15
    if "low_light" in tags:
        if low_light:
            return 3.0, ["Low light is its prime feeding time"]
        if midday:
            return -1.0, ["Bites slower in midday sun"]
    elif "daytime" in tags:
        if midday:
            return 3.0, ["Most active in bright midday light"]
        if low_light:
            return -1.0, ["Less active in low light"]
    return 0.0, []


# Lists of picks the time of day re-ranks (see `with_time_of_day`).
_TIMED_LISTS = (
    "species",
    "more_species",
    "boat_species",
    "more_boat_species",
    "tidal_species",
    "release_species",
)


def with_time_of_day(recommendations: dict[str, Any], hour: int) -> dict[str, Any]:
    """*recommendations* (JSON-shaped) with the time of day applied at
    *hour*, local to the spot, re-sorted. Done when the forecast is served,
    never when it's built: a forecast is cached for hours, and one built at
    2 PM mustn't still say "Bites slower in midday sun" at dusk."""
    catalogue = {species["id"]: species for species in load_catalogue()}
    out = dict(recommendations)
    for key in _TIMED_LISTS:
        picks = out.get(key)
        if not picks:
            continue
        timed: list[dict[str, Any]] = []
        for pick in picks:
            tags = (catalogue.get(pick.get("id", "")) or {}).get("conditions", [])
            points, reasons = _hour_modifier(tags, hour)
            if reasons:
                score = max(0, min(100, round(pick["score"] + points)))
                pick = {
                    **pick,
                    "score": score,
                    "tier": _tier(score).value,
                    "reasons": [*pick.get("reasons", []), *reasons],
                }
            timed.append(pick)
        out[key] = sorted(timed, key=lambda pick: pick["score"], reverse=True)
    return out


# In season at the ideal water temperature already scores 80 (50 + 30), so
# "prime" needs today's conditions on top of that; with the old 65 cutoff
# nearly every in-season fish was "prime" and the label meant nothing.
PRIME_SCORE = 88.0
GOOD_SCORE = 70.0


def _tier(score: float) -> GuidanceTier:
    if score >= PRIME_SCORE:
        return GuidanceTier.PRIME
    if score >= GOOD_SCORE:
        return GuidanceTier.GOOD
    return GuidanceTier.FAIR


# On a rough day the fish ratings come down with the day's own rating:
# a fish can be in season at the right water temperature and still not
# be worth a trip in 25 kt and 8 ft seas.
_DAY_CAP_REASON = {
    "Poor": "Held to Fair: today is rated Poor here",
    "Challenging": "Down a step: today is rated Challenging here",
}
_TIER_STEP_DOWN = {
    GuidanceTier.PRIME: GuidanceTier.GOOD,
    GuidanceTier.GOOD: GuidanceTier.FAIR,
    GuidanceTier.FAIR: GuidanceTier.FAIR,
}


def tier_for_day(score: float, day_verdict: str | None) -> GuidanceTier:
    """A pick's tier from its *score*, lowered for a Poor (to Fair) or
    Challenging (one step) day."""
    tier = _tier(score)
    if day_verdict == "Poor":
        return GuidanceTier.FAIR
    if day_verdict == "Challenging":
        return _TIER_STEP_DOWN[tier]
    return tier


def rate_picks_for_day(
    picks: list[dict[str, Any]], day_verdict: str | None
) -> list[dict[str, Any]]:
    """*picks* (JSON-shaped `SpeciesPick`s) re-tiered for the day's verdict.
    Idempotent: the tier is worked out from each pick's score again and any
    earlier day note is replaced, so it's safe to apply after personalizing
    changes the verdict."""
    rated: list[dict[str, Any]] = []
    for pick in picks:
        reasons = [
            r for r in pick.get("reasons", []) if r not in _DAY_CAP_REASON.values()
        ]
        tier = tier_for_day(pick["score"], day_verdict)
        if tier != _tier(pick["score"]) and day_verdict in _DAY_CAP_REASON:
            reasons = [_DAY_CAP_REASON[day_verdict], *reasons]
        rated.append({**pick, "tier": tier.value, "reasons": reasons})
    return rated


def _temperature_reason(
    species: dict[str, Any], water_temp: float, is_fallback: bool
) -> str:
    low, high = species["temp_ideal_low"], species["temp_ideal_high"]
    suffix = " (monthly average)" if is_fallback else ""
    if low <= water_temp <= high:
        return f"Water {water_temp:.0f}°F{suffix} is in its ideal {low}–{high}°F range"
    side = "below" if water_temp < low else "above"
    # 57.7°F rounds to the 58°F edge: "58°F is below 58–74°F" reads as a
    # mistake, so show the decimal and say "just".
    if round(water_temp) in (low, high):
        return (
            f"Water {water_temp:.1f}°F{suffix} is just {side} its ideal "
            f"{low}–{high}°F range"
        )
    return (
        f"Water {water_temp:.0f}°F{suffix} is {side} its ideal {low}–{high}°F, "
        "but within range"
    )


def _season_reason(species: dict[str, Any], month: int) -> str:
    name = _MONTH_NAMES[month - 1]
    if month in species["peak_months"]:
        return f"{name} is a peak month"
    if month in species["good_months"]:
        return f"{name} is a good month"
    return f"Off-season in {name}"


_SEEN_POINTS = (0.0, 15.0, 20.0, 25.0)


def seen_points(reports: int) -> float:
    """The lift for a fish reported near the spot lately: 15 for one
    report, up to 25 for three or more."""
    return _SEEN_POINTS[min(max(reports, 0), len(_SEEN_POINTS) - 1)]


def seen_reason(reports: int, days: int) -> str:
    plural = "s" if reports != 1 else ""
    return f"Reported near here lately ({reports} iNaturalist report{plural} in {days} days)"


# A spawning note that puts the fish out of reach of the shore ("spawn in
# open water offshore"), versus one that brings them in or past it (inlets,
# the surf, a fall "run" past the piers).
_SPAWNS_OFFSHORE = re.compile(r"offshore|open water|continental shelf", re.IGNORECASE)
_SPAWNS_NEARSHORE = re.compile(
    r"nearshore|inshore|surf|inlet|pass(es)?\b|pier|jett|beach|bay|estuar|river|flats|reef|run\b",
    re.IGNORECASE,
)
_SPAWN_POINTS = 4.0
_RUN_POINTS = 3.0


@lru_cache(maxsize=1)
def load_runs() -> list[dict[str, Any]]:
    """app/data/runs.json: the seasonal runs and migrations (the fall
    mullet run, spring cobia...), copied from apps/web/lib/runs.ts."""
    runs: list[dict[str, Any]] = json.loads(_RUNS_PATH.read_text())["runs"]
    return runs


def _active_run(
    species_id: str, region: str, month: int, zone: str = ""
) -> dict[str, Any] | None:
    """The run on now in *region* that this fish is part of, if any: the
    most specific one (the fall red drum run over the fall mullet run that
    red drum also follow)."""
    runs = [
        run
        for run in load_runs()
        if (region in run["regions"] or (zone and zone in run["regions"]))
        and month in run["months"]
        and species_id in run["fish"]
    ]
    return min(runs, key=lambda run: len(run["fish"])) if runs else None


def _spawn_points(species: dict[str, Any], month: int, water_temp_f: float) -> float:
    """Points for a fish in its spawning season with the water in its
    spawning range, when spawning gathers it where shore anglers reach it
    (inlets, the surf, a run past the piers). Fish that leave for open
    water to spawn get nothing."""
    spawn = species.get("spawn")
    if not spawn or month not in spawn["months"]:
        return 0.0
    if not spawn["temp_low"] <= water_temp_f <= spawn["temp_high"]:
        return 0.0
    note = spawn.get("note", "")
    if _SPAWNS_OFFSHORE.search(note) and not _SPAWNS_NEARSHORE.search(note):
        return 0.0
    return _SPAWN_POINTS


def _spawn_reasons(
    species: dict[str, Any], month: int, water_temp_f: float
) -> list[str]:
    """A note when *month* is in the fish's spawning season (legacy
    SPAWNING_DATA). Says whether the water is in the spawning range too,
    and whether that gathers them within reach (`_spawn_points`)."""
    spawn = species.get("spawn")
    if not spawn or month not in spawn["months"]:
        return []
    low, high = spawn["temp_low"], spawn["temp_high"]
    if low <= water_temp_f <= high:
        if _spawn_points(species, month, water_temp_f) > 0:
            return [
                (
                    f"Spawning now ({low:g}–{high:g}°F water): gathered up within "
                    "reach. Go easy on the big breeders"
                )
            ]
        return [f"Spawning now, mostly offshore ({low:g}–{high:g}°F water)"]
    return ["Spawning season"]


def _tackle_note(wave_range: tuple[float, float] | None) -> str | None:
    if wave_range is None or wave_range[1] < _ROUGH_SURF_FT:
        return None
    high = f"{wave_range[1]:g}"
    return (
        f"Surf up to {high} ft: size up to the heavy end of each sinker range "
        "(or a sputnik/pyramid) to hold bottom, and favor sheltered piers and "
        "jetties."
    )


# Lure-line entries that say the fish isn't really a lure fish ("Not a
# strong lure target", "Primarily caught on bait", "small jigs
# occasionally"): not something to pack.
_NOT_A_LURE = re.compile(
    r"^(not|no)\b|\bnot (a|typically|usually|commonly|targeted)\b|primarily|rarely|occasional"
    # Remarks about the fish, not something to pack.
    r"|^(very )?aggressive\b|^incidental|^match the hatch|^excellent\b|^they\b",
    re.IGNORECASE,
)
# Remarks in a species' bait or rig line that aren't bait or a rig.
_NOT_GEAR = re.compile(
    r"^(notorious|rarely|incidental|seldom|not\b)|bait-stealers|incidental catch",
    re.IGNORECASE,
)
# A rig line that only names the rod ("Light to medium spinning").
_ROD_NOT_RIG = re.compile(
    r"^(ultra-?light|light|medium|heavy)( to (light|medium|heavy))? "
    r"(spinning|conventional|tackle)\b",
    re.IGNORECASE,
)

# Fish commonly fished with a fly rod whose lure notes don't say so.
FLY_FISH_IDS = frozenset(
    {
        "striped-bass",
        "red-drum",
        "speckled-trout",
        "bluefish",
        "snook",
        "tarpon",
        "spanish-mackerel",
        "ladyfish",
        "jack-crevalle",
        "weakfish-gray-trout",
        "atlantic-bonito",
        "pacific-bonito",
        "coho-salmon",
        "chum-salmon-dog-salmon",
        "sockeye-salmon-red-salmon",
        "arctic-char-sea-run",
        "barred-surfperch",
        "redtail-surfperch",
        "corbina",
        "omilu-bluefin-trevally",
        "hickory-shad",
        "american-shad",
        "black-rockfish",
        "kelp-bass-calico-bass",
    }
)
# The same wording the web's rig guide reads (`takesFly` in lib/rigs.ts).
_FLY_TEXT = re.compile(
    r"\bclousers?\b|crazy charlie|merkin|deceiver|\bfly rod\b|\bon fly\b|fly fishing"
    r"|fly patterns?|leech flies|sockeye flies|(?:crab|shrimp) flies(?! rig)"
    r"|egg patterns|streamers?\b",
    re.IGNORECASE,
)
_FLY_TOKEN = re.compile(
    r"\bfl(?:y|ies)\b|clouser|crazy charlie|gotcha|merkin|deceiver|streamer|egg patterns",
    re.IGNORECASE,
)


def _sentence(text: str) -> str:
    return text[:1].upper() + text[1:]


def takes_fly(species_id: str, lures: str | None, rig: str | None = None) -> bool:
    """Whether a fish is commonly taken on a fly: its own lure or rig notes
    say so, or it's one of the well-known fly-rod fish."""
    return species_id in FLY_FISH_IDS or bool(
        _FLY_TEXT.search(f"{lures or ''} {rig or ''}")
    )


def _fly_pack(
    picks: list[SpeciesPick], *, murky: bool, cold: bool
) -> PackForToday | None:
    """ "Pack for today" for someone who only fly fishes: flies and a fly
    leader for the fish in today's list that take a fly. No sinker rigs,
    bait hooks or lead: none of it goes on a fly rod."""
    fly_fish = [p for p in picks if takes_fly(p.id, p.lures, p.rig)][:3]
    if not fly_fish:
        return None
    flies = [
        _sentence(re.sub(r"^and\s+", "", token, flags=re.IGNORECASE))
        for token in _tokens([p.lures for p in fly_fish])
        if _FLY_TOKEN.search(token)
    ][:4]
    rows = [
        PackRow(
            kind="lure",
            label="Flies",
            value=_list(flies)
            if flies
            else "Baitfish and shrimp patterns (Clouser minnows, Deceivers), "
            "sized to the bait you see in the water",
        )
    ]
    if murky:
        rows.append(
            PackRow(
                kind="color",
                label="Color/action",
                value="Bright or dark flies with some flash — murky water today",
            )
        )
    elif cold:
        rows.append(
            PackRow(
                kind="color",
                label="Color/action",
                value="Slow strips with long pauses — cold water slows them down",
            )
        )
    rows.append(
        PackRow(
            kind="rig",
            label="Rig",
            value="Fly leader: tapered leader, tippet and the fly on a loop knot",
        )
    )
    return PackForToday(
        headline="Flies for " + _join_names([p.name for p in fly_fish]), rows=rows
    )


# Lures and gear that turn up in some species' bait lines.
_NOT_A_BAIT = re.compile(
    r"\b(plugs?|lures?|jigs?|spoons?|swimbaits?|soft plastics?|flies|fly)\b",
    re.IGNORECASE,
)


def _tokens(values: list[str]) -> list[str]:
    """Unique comma/semicolon-separated entries across *values*, in order."""
    seen: list[str] = []
    for value in values:
        for raw in value.replace(";", ",").split(","):
            token = raw.strip().rstrip(".")
            if token and token.lower() not in {t.lower() for t in seen}:
                seen.append(token)
    return seen


def _item(token: str) -> str:
    """One list entry, starting with a capital: entries come from several
    species' free text, some starting lowercase ("cut mullet")."""
    return token[:1].upper() + token[1:]


def _list(tokens: list[str]) -> str:
    # " · " rather than ", ": entries can contain their own commas.
    return " · ".join(_item(token) for token in tokens)


def _distinct_rigs(values: list[str]) -> list[str]:
    """Rig lines split on "or" too, dropping one that another already names
    ("Fish finder rig" next to "Fish finder rig with sliding egg sinker")."""
    parts: list[str] = []
    for token in _tokens(values):
        parts.extend(p.strip() for p in re.split(r"\bor\b", token) if p.strip())
    distinct: list[str] = []
    for part in parts:
        low = part.lower()
        if any(low in kept.lower() for kept in distinct):
            continue
        distinct = [kept for kept in distinct if kept.lower() not in low]
        distinct.append(part)
    return distinct


def _join_names(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " & " + names[-1]


def build_pack_for_today(
    picks: list[SpeciesPick],
    *,
    water_temp_f: float,
    wind_range_kt: tuple[float, float] | None,
    wave_range_ft: tuple[float, float] | None,
    hour: int | None,
    fly_only: bool = False,
) -> PackForToday | None:
    """Port of legacy `domain/forecast.py:build_trip_setup` (without the
    per-user gear profile): tackle for up to three working species, with
    its murky-water / cold-water / low-light adjustments. *fly_only*: the
    angler only fly fishes, so it's flies for the fish that take one (or
    no list at all when none of today's fish do)."""
    if not picks:
        return None
    if fly_only:
        max_wave = wave_range_ft[1] if wave_range_ft else 0.0
        max_wind = wind_range_kt[1] if wind_range_kt else 0.0
        return _fly_pack(
            picks, murky=max_wave >= 3 or max_wind >= 18, cold=water_temp_f < 58
        )
    working = [pick for pick in picks if pick.tier is not GuidanceTier.FAIR][
        :3
    ] or picks[:2]

    max_wave = wave_range_ft[1] if wave_range_ft else 0.0
    max_wind = wind_range_kt[1] if wind_range_kt else 0.0
    murky = max_wave >= 3 or max_wind >= 18
    cold = water_temp_f < 58
    warm = water_temp_f > 72
    low_light = hour is not None and (hour < 8 or hour >= 18)

    rows: list[PackRow] = []
    lures = [
        lure
        for lure in _tokens([pick.lures for pick in working])
        if not _NOT_A_LURE.search(lure)
    ][:4]
    if lures:
        if low_light and warm and not any("topwater" in lure.lower() for lure in lures):
            lures = ["Topwater plugs (early/late)", *lures[:3]]
        rows.append(PackRow(kind="lure", label="Lures", value=_list(lures)))
    if murky:
        color = "Chartreuse, white or bright orange — murky water today"
    elif cold:
        color = "Natural colors, slow-roll or dead-stick — cold water slows them down"
    elif warm and low_light:
        color = "Dark silhouettes (black/purple) for low-light topwater"
    else:
        color = ""
    if color and lures:
        rows.append(PackRow(kind="color", label="Color/action", value=color))
    baits = [
        bait
        for bait in _tokens([pick.bait for pick in working])
        if not _NOT_A_BAIT.search(bait) and not _NOT_GEAR.search(bait)
    ][:4]
    if baits:
        rows.append(PackRow(kind="bait", label="Bait", value=_list(baits)))
    rigs = [
        rig
        for rig in _distinct_rigs([pick.rig for pick in working])
        if not _NOT_GEAR.search(rig) and not _ROD_NOT_RIG.search(rig)
    ][:2]
    if rigs:
        rows.append(PackRow(kind="rig", label="Rig", value=_list(rigs)))
    primary = working[0]
    if primary.hook_size:
        rows.append(PackRow(kind="hook", label="Hook", value=primary.hook_size))
    # "None" alone is no row; "None to split shot" reads "No weight to...".
    if primary.sinker and primary.sinker.strip().lower() != "none":
        sinker = re.sub(r"^None\b", "No weight", primary.sinker.strip())
        if murky and "pyramid" not in sinker.lower():
            sinker += " — go heavier in rough surf"
        rows.append(PackRow(kind="weight", label="Weight", value=sinker))

    return PackForToday(
        headline="Tackle for " + _join_names([pick.name for pick in working]),
        rows=rows,
    )


_CALENDAR_TEMP_SLACK_F = 5.0


def _legal_now(
    region: str,
    zone: str,
    state: str | None,
    today: date | None,
    reg_areas: frozenset[str],
) -> dict[str, str | None]:
    if not state:
        return {}
    day = today or datetime.now(UTC).date()
    out: dict[str, str | None] = {}
    for species in load_catalogue():
        if not lives_in(species, region, zone):
            continue
        access = str(for_region(species, region, zone).get("access", "shore"))
        rule = regulation_for(species["id"], state, day, reg_areas)
        out[species["id"]] = (
            "closed" if _boat_closed_only(rule, access) else _status_for(rule, access)
        )
    return out


def build_species_calendar(
    region: str,
    monthly_temps: dict[int, float] | None = None,
    zone: str = "",
    *,
    state: str | None = None,
    today: date | None = None,
    reg_areas: frozenset[str] = frozenset(),
) -> list[CalendarRow]:
    """Port of legacy `build_species_calendar` over this catalogue: each
    region species' peak/good months, blanked for any month whose regional
    average water temperature sits more than 5°F outside the species'
    survivable range (legacy's same slack). Catalogue order is kept."""
    rows: list[CalendarRow] = []
    for species in load_catalogue():
        if not lives_in(species, region, zone):
            continue
        species = for_region(species, region, zone)
        if species.get("access", "shore") not in ("shore", "tidal"):
            continue
        months: list[CalendarLevel] = []
        for month in range(1, 13):
            temp = (monthly_temps or {}).get(month)
            if temp is not None and (
                temp < species["temp_min"] - _CALENDAR_TEMP_SLACK_F
                or temp > species["temp_max"] + _CALENDAR_TEMP_SLACK_F
            ):
                months.append(CalendarLevel.NONE)
            elif month in species["peak_months"]:
                months.append(CalendarLevel.PEAK)
            elif month in species["good_months"]:
                months.append(CalendarLevel.GOOD)
            else:
                months.append(CalendarLevel.NONE)
        legal: list[str | None] = []
        if state:
            year = (today or datetime.now(UTC).date()).year
            for month in range(1, 13):
                rule = regulation_for(
                    species["id"], state, date(year, month, 15), reg_areas
                )
                legal.append(rule.season_status if rule else None)
            # Never keepable here: not on the calendar at all.
            if all(status == "prohibited" for status in legal):
                continue
        rows.append(
            CalendarRow(
                id=species["id"], name=species["name"], months=months, legal=legal
            )
        )
    return rows


_RELEASE_ONLY = {"closed", "release_only"}


def _boat_closed_only(regulation: Regulation | None, access: str) -> bool:
    """A boat fish closed from a boat today but still legal from shore:
    not a boat pick, but not release-only either (shore anglers may keep
    it), so it's simply not suggested."""
    return (
        access == "boat"
        and regulation is not None
        and regulation.boat_season_status == "closed"
        and regulation.season_status == "open"
    )


def _status_for(regulation: Regulation | None, access: str) -> str | None:
    """Today's season for a fish caught the way it's usually caught: a boat
    fish follows the boat season where that differs."""
    if regulation is None:
        return None
    if access == "boat" and regulation.boat_season_status:
        return regulation.boat_season_status
    return regulation.season_status


@lru_cache(maxsize=64)
def has_residency_rules(state_code: str) -> bool:
    """Whether *state_code*'s checked rules differ for residents and
    nonresidents anywhere (limits, seasons or required gear)."""
    state = load_verified_regulations().get(state_code)
    if state is None:
        return False

    def differs(entry: dict[str, Any]) -> bool:
        return any(
            "resident" in part or "nonresident" in part
            for part in [entry, *(entry.get("variants") or [])]
        )

    entries = [*state.get("species", {}).values(), state.get("unlisted") or {}]
    groups = [g for gs in state.get("gear_groups", {}).values() for g in gs]
    return any(differs(e) for e in entries) or any(g.get("who") for g in groups)


_PICK_LISTS = {
    "shore": "species",
    "boat": "boat_species",
    "tidal": "tidal_species",
}


def apply_residency(
    recommendations: dict[str, Any],
    *,
    home_state: str | None,
    today: date,
    permits: frozenset[str] | None = None,
    force: bool = False,
) -> dict[str, Any]:
    """*recommendations* (a forecast's picks, as JSON) with each fish's
    limits for this angler: resident limits in their home state, nonresident
    limits anywhere else. A fish that becomes release-only for them moves to
    the release list (and back), and one they can't keep at all is dropped.
    States whose rules are the same for everyone are left untouched, unless
    *permits* (the permit ids the angler holds) are given: then every
    fish's rules say which permits they have on file."""
    lists = ("species", "boat_species", "tidal_species", "release_species")
    picks = [pick for key in lists for pick in recommendations.get(key) or []]
    states = {
        (pick.get("regulation") or {}).get("state")
        for pick in picks
        if pick.get("regulation")
    }

    def affected(state: str | None) -> bool:
        if not state:
            return False
        return (
            force
            or permits is not None
            or (home_state is not None and has_residency_rules(state))
        )

    if not any(affected(state) for state in states):
        return recommendations
    basis = recommendations.get("basis") or {}
    region = str(basis.get("region") or "")
    zone = str(basis.get("season_zone") or "")
    areas = frozenset(basis.get("reg_areas") or [])
    catalogue = {species["id"]: species for species in load_catalogue()}
    pools: dict[str, list[dict[str, Any]]] = {key: [] for key in lists}
    for key in lists:
        for pick in recommendations.get(key) or []:
            state = (pick.get("regulation") or {}).get("state")
            species = catalogue.get(pick["id"])
            if not state or not affected(state) or species is None:
                pools[key].append(pick)
                continue
            regulation = regulation_for(
                pick["id"],
                state,
                today,
                areas,
                resident=None if home_state is None else state == home_state,
                permits=permits,
            )
            access = str(species.get("access", "shore"))
            status = _status_for(regulation, access)
            unconfirmed = status not in _RELEASE_ONLY and status != "open"
            if (
                status in ("prohibited", "no_fishing")
                or _boat_closed_only(regulation, access)
                or (unconfirmed and not pick.get("seen_nearby"))
            ):
                continue
            species = for_region(species, region, zone) if region else species
            updated = {
                **pick,
                **fit_tackle(species, regulation),
                "regulation": regulation.model_dump(mode="json")
                if regulation
                else None,
            }
            if status in _RELEASE_ONLY or unconfirmed:
                target = "release_species"
            elif key == "release_species":
                target = _PICK_LISTS.get(species.get("access", "shore"), "species")
            else:
                target = key
            pools[target].append(updated)
    out = dict(recommendations)
    for key in lists:
        if key in recommendations or pools[key]:
            out[key] = sorted(pools[key], key=lambda pick: pick["score"], reverse=True)
    basis_state = basis.get("state")
    if force and basis_state and region:
        out["legal_now"] = _legal_now(region, zone, basis_state, today, areas)
    return out


def build_fishing_guidance(
    *,
    region: str,
    zone: str = "",
    reg_areas: frozenset[str] = frozenset(),
    water_temp_f: float,
    water_temp_is_fallback: bool,
    month: int,
    wave_range_ft: tuple[float, float] | None = None,
    shore_wave_range_ft: tuple[float, float] | None = None,
    monthly_temps: dict[int, float] | None = None,
    state: str | None = None,
    today: date | None = None,
    coast: str | None = None,
    wind_direction: str | None = None,
    wind_range_kt: tuple[float, float] | None = None,
    hour: int | None = None,
    max_picks: int = MAX_PICKS,
    resident: bool | None = None,
    permits: frozenset[str] | None = None,
    seen_nearby: Mapping[str, int] | None = None,
    seen_days: int = 45,
) -> FishingGuidance:
    """*seen_nearby*: {catalogue id: reports} of fish reported around the
    spot in the last *seen_days* (iNaturalist). Being reported here lately
    lifts a fish up the list and overrides its usual months: it's evidence
    of what's actually around, which the calendar only guesses at."""
    seen_nearby = seen_nearby or {}
    # (pick score, in-season score, pick): the pick's score includes the
    # lift for being reported nearby; the in-season score doesn't, since
    # "N fish in their best water" is about the water, not the reports.
    picks: dict[str, list[tuple[float, float, SpeciesPick]]] = {
        "shore": [],
        "boat": [],
        "tidal": [],
        "release": [],
    }
    for species in load_catalogue():
        if not lives_in(species, region, zone):
            continue
        species = for_region(species, region, zone)
        access = species.get("access", "shore")
        if access not in picks:  # bait, non-target, protected: never a pick
            continue
        if month in species.get("closed_months", []):  # closed season
            continue
        temp_points = _temperature_points(species, water_temp_f)
        if temp_points is None:
            continue
        modifier, condition_reasons = _conditions_modifier(
            species.get("conditions", []),
            coast=coast,
            wind_direction=wind_direction,
            wind_range_kt=wind_range_kt,
            # A shore fish's "rough surf" or "calm water" is the surf at the
            # beach, not the seas miles out; a boat fish's is the seas.
            wave_range_ft=wave_range_ft
            if access == "boat"
            else (shore_wave_range_ft or wave_range_ft),
            hour=hour,
        )
        run = _active_run(species["id"], region, month, zone)
        seen = seen_nearby.get(species["id"], 0)
        season_points = _season_points(species, month)
        base = max(
            0.0,
            temp_points
            + season_points
            + _spawn_points(species, month, water_temp_f)
            + (_RUN_POINTS if run else 0.0)
            + modifier,
        )
        # Still being reported here: not off-season after all.
        score = min(
            100.0,
            base
            + seen_points(seen)
            + (-season_points if season_points < 0 and seen else 0.0),
        )
        if score < SCORE_THRESHOLD:
            continue
        explanation = (
            species["explanation_cold"]
            if water_temp_f < _COLD_BOUNDARY_F
            else species["explanation_warm"]
        )
        regulation = (
            regulation_for(
                species["id"],
                state,
                today or datetime.now(UTC).date(),
                reg_areas,
                resident=resident,
                permits=permits,
            )
            if state
            else None
        )
        status = _status_for(regulation, access)
        # The law decides before the bite does: never suggest a fish this
        # state forbids keeping, keep the closed and release-only ones out of
        # the picks you'd plan a trip around, and never suggest one whose
        # season we can't confirm is open today.
        if status in ("prohibited", "no_fishing") or _boat_closed_only(
            regulation, access
        ):
            continue
        if status in _RELEASE_ONLY:
            pool = picks["release"]
        elif state and status != "open":
            # Season unconfirmed: people reporting it here still want to
            # know it's around, but only as one to release or check first.
            if not seen:
                continue
            pool = picks["release"]
        else:
            pool = picks[access]
        pool.append(
            (
                score,
                base,
                SpeciesPick(
                    id=species["id"],
                    name=species["name"],
                    score=round(score),
                    tier=_tier(score),
                    reasons=[
                        *([seen_reason(seen, seen_days)] if seen else []),
                        _temperature_reason(
                            species, water_temp_f, water_temp_is_fallback
                        ),
                        # A run on here now, or fish still being reported
                        # here, outrank the fish's general months: never
                        # "Off-season" beside them.
                        *(
                            []
                            if (run or seen)
                            and _season_reason(species, month).startswith("Off")
                            else [_season_reason(species, month)]
                        ),
                        *_spawn_reasons(species, month, water_temp_f),
                        # "Winter feeder kings: on now", never "... is on".
                        *([f"{run['title']}: on now"] if run else []),
                        *condition_reasons,
                    ],
                    explanation=explanation,
                    **fit_tackle(species, regulation),
                    sinker=species["sinker"],
                    targets=species.get("targets", []),
                    table_fare=species.get("table_fare"),
                    eating_note=species.get("eating_note"),
                    tackle=species.get("tackle"),
                    regulation=regulation,
                    seen_nearby=seen,
                ),
            )
        )

    # Stable: ties keep catalogue order (roughly most-targeted first).
    for pool in picks.values():
        # On a tie, a fish reported nearby lately first.
        pool.sort(key=lambda item: (item[0], item[0] - item[1]), reverse=True)

    top_picks = [pick for _, _, pick in picks["shore"][:max_picks]]
    return FishingGuidance(
        basis=GuidanceBasis(
            water_temp_f=water_temp_f,
            water_temp_is_fallback=water_temp_is_fallback,
            month=month,
            region=region,
            season_zone=zone,
            reg_areas=sorted(reg_areas),
            state=state,
        ),
        species=top_picks,
        more_species=[pick for _, _, pick in picks["shore"][max_picks:SHORTLIST]],
        more_boat_species=[pick for _, _, pick in picks["boat"][max_picks:SHORTLIST]],
        season_fish=[
            SeasonFish(
                id=pick.id,
                score=round(base),
                targets=pick.targets,
                boat=boat,
                release_only=release,
            )
            for boat, release, pool in (
                (False, False, picks["shore"]),
                (True, False, picks["boat"]),
                (False, True, picks["release"]),
            )
            for _, base, pick in pool
            if base >= SCORE_THRESHOLD
        ],
        boat_species=[pick for _, _, pick in picks["boat"][:max_picks]],
        tidal_species=[pick for _, _, pick in picks["tidal"][:max_picks]],
        release_species=[pick for _, _, pick in picks["release"][:max_picks]],
        tackle_note=_tackle_note(shore_wave_range_ft or wave_range_ft),
        pack=build_pack_for_today(
            top_picks,
            water_temp_f=water_temp_f,
            wind_range_kt=wind_range_kt,
            wave_range_ft=shore_wave_range_ft or wave_range_ft,
            hour=hour,
        ),
        legal_now=_legal_now(region, zone, state, today, reg_areas),
        calendar=build_species_calendar(
            region,
            monthly_temps,
            zone,
            state=state,
            today=today,
            reg_areas=reg_areas,
        ),
    )


def local_month(now: datetime, tz_name: str) -> int:
    """The calendar month at the location (a forecast at 11 PM Pacific on
    Oct 31 is an October forecast, even though it's Nov 1 in UTC)."""
    return now.astimezone(safe_zone(tz_name)).month
