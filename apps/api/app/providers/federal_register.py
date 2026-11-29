"""Federal fishing rules that matter to recreational anglers, from the
Federal Register API: NOAA Fisheries' closures, season openings, bag
limit changes and in-season actions for federal waters.

Every NOAA Fisheries rule is published there, with its CFR part, which
says whose waters it covers. The forecast lists the recent ones for the
spot's region and turns a recreational closure or season change taking
effect around today into an alert. Federal waters only (beyond 3 miles,
9 off Texas and Florida's Gulf coast): state closures aren't here.
"""

from __future__ import annotations

import re
import time
from datetime import date, timedelta

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderParseError
from app.providers.nws import WeatherAlert

_URL = "https://www.federalregister.gov/api/v1/documents.json"
_LOOKBACK_DAYS = 60
# One fetch serves every spot; the list changes a few times a week.
_CACHE_SECONDS = 3 * 3600
_cache: tuple[float, date, list[FisheryNotice]] | None = None

_ATLANTIC = ("atlantic_north", "atlantic_mid", "atlantic_south")
_SOUTH_ATLANTIC = ("atlantic_mid", "atlantic_south")
_NORTHEAST = ("atlantic_north", "atlantic_mid")
_WEST = ("pacific", "pacific_south")


class FisheryNotice(BaseModel):
    title: str
    """The rule's own subject, e.g. "2026 Recreational Private Angling
    Component Closure for Red Snapper in Federal Waters"."""
    fishery: str
    """The fishery it belongs to, e.g. "Reef Fish Fishery in the Gulf of
    America"."""
    action: str
    published: date
    effective: date | None
    url: str
    regions: list[str]
    """The `conditions_region`s whose federal waters it covers."""
    states: list[str] = []
    """When the rule names states ("... in Federal Waters off Texas"), only
    those; empty means the whole region (Gulf red snapper, for one, is
    managed state by state)."""

    @property
    def is_closure_or_season(self) -> bool:
        text = f"{self.action} {self.title}".lower()
        return "closure" in text or "season" in text or "reopen" in text


def _regions(parts: set[str], title: str) -> list[str]:
    low = title.lower()
    regions: list[str] = []
    if "622" in parts:
        gulf = "gulf of america" in low or "gulf of mexico" in low
        atlantic = "south atlantic" in low or "atlantic region" in low
        if gulf or "gulf and atlantic" in low:
            regions.append("gulf")
        if atlantic or "gulf and atlantic" in low:
            regions.extend(_SOUTH_ATLANTIC)
    if parts & {"648", "697"}:
        regions.extend(_NORTHEAST)
    if "635" in parts:
        regions.extend([*_ATLANTIC, "gulf"])
    if "660" in parts or ("300" in parts and "west coast" in low):
        regions.extend(_WEST)
    if parts & {"679", "680"} or ("300" in parts and "alaska" in low):
        regions.append("alaska")
    if "665" in parts:
        regions.append("hawaii_conditions")
    return list(dict.fromkeys(regions))


_STATES = {
    "Maine": "ME", "New Hampshire": "NH", "Massachusetts": "MA",
    "Rhode Island": "RI", "Connecticut": "CT", "New York": "NY",
    "New Jersey": "NJ", "Delaware": "DE", "Maryland": "MD", "Virginia": "VA",
    "North Carolina": "NC", "South Carolina": "SC", "Georgia": "GA",
    "Florida": "FL", "Alabama": "AL", "Mississippi": "MS", "Louisiana": "LA",
    "Texas": "TX", "California": "CA", "Oregon": "OR", "Washington": "WA",
    "Alaska": "AK", "Hawaii": "HI",
}  # fmt: skip
_OFF_STATES = re.compile(
    r"\boff (?:the coast of )?((?:"
    + "|".join(sorted(_STATES, key=len, reverse=True))
    + r")(?:(?:,| and| or)+ (?:"
    + "|".join(sorted(_STATES, key=len, reverse=True))
    + r"))*)"
)


def _named_states(title: str) -> list[str]:
    match = _OFF_STATES.search(title)
    if not match:
        return []
    return [abbr for name, abbr in _STATES.items() if name in match.group(1)]


# The South Atlantic council's waters: North Carolina to the Keys. Its
# conditions_regions (atlantic_mid, atlantic_south) also hold Virginia,
# Maryland and Delaware, whose federal waters it doesn't manage.
_SOUTH_ATLANTIC_STATES = ["NC", "SC", "GA", "FL"]


def _council_states(parts: set[str], title: str) -> list[str]:
    low = title.lower()
    south_atlantic_only = (
        "622" in parts
        and ("south atlantic" in low or "atlantic region" in low)
        and "gulf" not in low
    )
    return list(_SOUTH_ATLANTIC_STATES) if south_atlantic_only else []


def _is_for_anglers(title: str, action: str) -> bool:
    low = title.lower()
    if "commercial" in low and "recreational" not in low:
        return False
    if any(place in low for place in ("puerto rico", "st. croix", "st. thomas")):
        return False
    return "correct" not in action.lower()


def _date(value: object) -> date | None:
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        return None


def parse_notices(payload: object) -> list[FisheryNotice]:
    if not isinstance(payload, dict) or "results" not in payload:
        if isinstance(payload, dict) and payload.get("count") == 0:
            return []
        raise ProviderParseError(
            f"unexpected Federal Register response: {payload!r:.200}"
        )
    notices = []
    for doc in payload.get("results") or []:
        title = " ".join(str(doc.get("title") or "").split())
        action = str(doc.get("action") or "").strip().rstrip(".")
        published = _date(doc.get("publication_date"))
        if not title or published is None or not _is_for_anglers(title, action):
            continue
        parts = {
            str(ref.get("part"))
            for ref in doc.get("cfr_references") or []
            if isinstance(ref, dict)
        }
        regions = _regions(parts, title)
        if not regions:
            continue
        # "Fishery; Program; Subject": the last piece is the rule itself.
        pieces = [p.strip() for p in title.split(";") if p.strip()]
        notices.append(
            FisheryNotice(
                title=pieces[-1],
                fishery=pieces[0] if len(pieces) > 1 else "",
                action=action,
                published=published,
                effective=_date(doc.get("effective_on")),
                url=str(doc.get("html_url") or ""),
                regions=regions,
                states=_named_states(title) or _council_states(parts, title),
            )
        )
    return notices


async def fetch_fishery_notices(
    client: BoundedHTTPClient, today: date
) -> list[FisheryNotice]:
    """NOAA Fisheries' rules for recreational anglers from the last 60
    days, newest first, for every region (filter with `notices_for`).
    Raises a ProviderError when the Federal Register doesn't answer."""
    global _cache
    if _cache is not None:
        fetched_at, fetched_for, notices = _cache
        if fetched_for == today and time.monotonic() - fetched_at < _CACHE_SECONDS:
            return notices
    payload = await client.get_json(
        _URL,
        params=[
            (
                "conditions[agencies][]",
                "national-oceanic-and-atmospheric-administration",
            ),
            ("conditions[type][]", "RULE"),
            ("conditions[term]", "recreational"),
            (
                "conditions[publication_date][gte]",
                (today - timedelta(days=_LOOKBACK_DAYS)).isoformat(),
            ),
            ("order", "newest"),
            ("per_page", "100"),
            *[
                ("fields[]", field)
                for field in (
                    "title",
                    "action",
                    "publication_date",
                    "effective_on",
                    "cfr_references",
                    "html_url",
                )
            ],
        ],
    )
    notices = parse_notices(payload)
    _cache = (time.monotonic(), today, notices)
    return notices


def notices_for(
    notices: list[FisheryNotice], region: str, state: str | None = None
) -> list[FisheryNotice]:
    """The region's notices (at most five), leaving out rules for another
    state's waters."""
    return [
        notice
        for notice in notices
        if region in notice.regions
        and (not notice.states or state is None or state in notice.states)
    ][:5]


def closure_alert(notices: list[FisheryNotice], today: date) -> WeatherAlert | None:
    """An alert for a recreational closure, opening or season change in
    this region's federal waters taking effect within two weeks either side
    of today, else None."""
    for notice in notices:
        when = notice.effective or notice.published
        if (
            notice.is_closure_or_season
            and "recreational" in notice.title.lower()
            and abs((when - today).days) <= 14
        ):
            starts = (
                f"from {when:%b} {when.day}"
                if when <= today
                else f"starting {when:%b} {when.day}"
            )
            return WeatherAlert(
                event="Federal fishing rule change",
                severity="Moderate",
                headline=f"{notice.title} ({starts}).",
                description=(
                    f"{notice.fishery + ': ' if notice.fishery else ''}"
                    f"{notice.action}. NOAA Fisheries rules cover federal waters "
                    "(beyond 3 miles; 9 off Texas and Florida's Gulf coast); state "
                    "waters can differ. Full notice: "
                    f"{notice.url}"
                ),
                expires=None,
            )
    return None
