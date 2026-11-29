"""Red tide (*Karenia brevis*) near a spot, from NOAA's Harmful Algal
BloomS Observing System (HABSOS).

HABSOS carries the water samples Florida FWC and the other Gulf states
take every week or so, each with FWC's abundance category. The forecast
turns the worst recent reading near a spot into an alert, the same shape
as an NWS alert, so it shows first and counts against the day's score.

FWC's categories (cells per liter) and what they mean on the beach:

- not observed / background: nothing to report
- very low (1,000-10,000): possible respiratory irritation
- low (10,000-100,000): respiratory irritation, possible fish kills
- medium (100,000-1,000,000): respiratory irritation, probable fish kills
- high (over 1,000,000): fish kills, discolored water

Shellfish harvesting closes above 5,000 cells per liter.
"""

from __future__ import annotations

import math
import re
from datetime import UTC, datetime, timedelta

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderParseError
from app.providers.nws import WeatherAlert

_QUERY_URL = (
    "https://gis.ncdc.noaa.gov/arcgis/rest/services/ms/HABSOS_CellCounts/"
    "MapServer/0/query"
)
# Samples are weekly at best; a reading older than this says little about
# today's water.
_MAX_AGE_DAYS = 10
# Beaches a bloom can reach on the next wind shift; past this a sample
# describes somebody else's water.
_RADIUS_MILES = 15.0

_RANK = {"not observed": 0, "very low": 1, "low": 2, "medium": 3, "high": 4}
_SEVERITY = {
    "very low": "Minor",
    "low": "Moderate",
    "medium": "Severe",
    "high": "Severe",
}
_EFFECTS = {
    "very low": (
        "Possible coughing and eye irritation on the beach, especially with "
        "an onshore wind. Fish kills are unlikely."
    ),
    "low": (
        "Coughing and eye irritation on the beach are likely with an onshore "
        "wind, and some dead fish are possible."
    ),
    "medium": (
        "Expect coughing and eye irritation on the beach and probable fish "
        "kills; the bite usually shuts down near a bloom."
    ),
    "high": (
        "Fish kills, discolored water and strong respiratory irritation are "
        "likely. Fish somewhere else today."
    ),
}


class RedTideSample(BaseModel):
    site: str
    category: str
    cells_per_liter: float | None
    sampled_at: datetime
    distance_miles: float


class RedTideReport(BaseModel):
    """The latest reading at each sampled site near the spot, worst first.
    Empty when nobody sampled nearby lately (not the same as "no red
    tide")."""

    samples: list[RedTideSample]

    @property
    def worst(self) -> RedTideSample | None:
        return self.samples[0] if self.samples else None


def _miles(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi, dlmb = phi2 - phi1, math.radians(lng2 - lng1)
    a = (
        math.sin(dphi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    )
    return 3958.8 * 2 * math.asin(math.sqrt(a))


_DIRECTION = re.compile(r";\s*(?:[NSEW]{1,3}\s+of\s*)?", re.IGNORECASE)


def _site_name(description: str) -> str:
    """ "Hathaway Bridge; SW of (St Andrew Bay)" reads as "Hathaway Bridge
    (St Andrew Bay)"."""
    name = " ".join(_DIRECTION.sub(" ", description).split())
    return name or "a sampling site"


def parse_red_tide(
    payload: object, lat: float, lng: float, *, radius_miles: float = _RADIUS_MILES
) -> RedTideReport:
    """The latest sample per site within *radius_miles*, worst category
    first (nearest first within a category)."""
    if not isinstance(payload, dict) or "error" in payload:
        raise ProviderParseError(f"HABSOS query failed: {payload!r:.200}")
    latest: dict[str, RedTideSample] = {}
    for feature in payload.get("features") or []:
        attrs = feature.get("attributes") or {}
        category = str(attrs.get("CATEGORY") or "").strip().lower()
        if category not in _RANK or attrs.get("SAMPLE_DATE") is None:
            continue
        try:
            site_lat, site_lng = float(attrs["LATITUDE"]), float(attrs["LONGITUDE"])
        except (KeyError, TypeError, ValueError):
            continue
        distance = _miles(lat, lng, site_lat, site_lng)
        if distance > radius_miles:
            continue
        sampled_at = datetime.fromtimestamp(int(attrs["SAMPLE_DATE"]) / 1000, tz=UTC)
        site = _site_name(str(attrs.get("DESCRIPTION") or ""))
        sample = RedTideSample(
            site=site,
            category=category,
            cells_per_liter=attrs.get("CELLCOUNT"),
            sampled_at=sampled_at,
            distance_miles=round(distance, 1),
        )
        known = latest.get(site)
        # Several depths per visit: the worst of the latest visit counts.
        if (
            known is None
            or sample.sampled_at.date() > known.sampled_at.date()
            or (
                sample.sampled_at.date() == known.sampled_at.date()
                and _RANK[sample.category] > _RANK[known.category]
            )
        ):
            latest[site] = sample
    samples = sorted(
        latest.values(), key=lambda s: (-_RANK[s.category], s.distance_miles)
    )
    return RedTideReport(samples=samples)


async def fetch_red_tide(
    client: BoundedHTTPClient,
    lat: float,
    lng: float,
    now: datetime,
    *,
    radius_miles: float = _RADIUS_MILES,
) -> RedTideReport:
    """Recent *Karenia brevis* samples around (*lat*, *lng*). Raises a
    ProviderError when HABSOS doesn't answer."""
    dlat = radius_miles / 69.0
    dlng = radius_miles / (69.0 * max(math.cos(math.radians(lat)), 0.1))
    since = (now - timedelta(days=_MAX_AGE_DAYS)).date().isoformat()
    payload = await client.get_json(
        _QUERY_URL,
        params={
            "where": (
                "GENUS='Karenia' AND SPECIES='brevis' "
                f"AND SAMPLE_DATE >= DATE '{since}'"
            ),
            "geometry": f"{lng - dlng},{lat - dlat},{lng + dlng},{lat + dlat}",
            "geometryType": "esriGeometryEnvelope",
            "inSR": "4326",
            "spatialRel": "esriSpatialRelIntersects",
            "outFields": "DESCRIPTION,LATITUDE,LONGITUDE,SAMPLE_DATE,CATEGORY,CELLCOUNT",
            "returnGeometry": "false",
            "f": "json",
        },
    )
    return parse_red_tide(payload, lat, lng, radius_miles=radius_miles)


def red_tide_alert(report: RedTideReport) -> WeatherAlert | None:
    """An alert for the worst recent reading near the spot, or None when
    it's "not observed" (or nobody sampled nearby lately)."""
    worst = report.worst
    if worst is None or worst.category == "not observed":
        return None
    when = f"{worst.sampled_at:%b} {worst.sampled_at.day}"
    away = (
        "at the spot"
        if worst.distance_miles < 1
        else f"{worst.distance_miles:.0f} mi away"
    )
    return WeatherAlert(
        event=f"Red tide ({worst.category})",
        severity=_SEVERITY[worst.category],
        headline=(
            f"{worst.category.capitalize()} red tide counts at {worst.site}, "
            f"{away} (sampled {when})."
        ),
        description=(
            f"{_EFFECTS[worst.category]} Shellfish harvesting is closed where "
            "counts top 5,000 cells per liter. From Florida FWC and Gulf state "
            "water samples via NOAA HABSOS; check FWC's daily red tide status "
            "before you go."
        ),
        expires=None,
    )
