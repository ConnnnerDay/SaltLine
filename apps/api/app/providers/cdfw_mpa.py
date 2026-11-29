"""California Marine Protected Areas near a spot, from CDFW's official
boundary layer (ds582, "California Marine Protected Areas").

California has 124 MPAs, from no-take reserves to areas where some
fishing is allowed, and anglers are cited for fishing inside them. The
forecast says when a spot is inside one or within reach of one, as an
alert shaped like an NWS alert (it doesn't change the day's score: it's a
rule, not a condition).

CDFW's own caveat applies and is repeated to the angler: the map is a
visual representation; the legal boundaries are in California Code of
Regulations, Title 14, Section 632(b).
"""

from __future__ import annotations

import asyncio

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderParseError
from app.providers.nws import WeatherAlert

_QUERY_URL = (
    "https://services2.arcgis.com/Uq9r85Potqm3MfRV/arcgis/rest/services/"
    "biosds582_fpu/FeatureServer/0/query"
)
MPA_INFO_URL = "https://wildlife.ca.gov/Conservation/Marine/MPAs"
# Close enough that a cast, a drift or a short walk down the beach can
# cross the line.
_NEARBY_MILES = 1.5

# What each designation means for an angler (CDFW's summary of the rules).
_NO_TAKE = {"SMR", "SMCA (No-Take)", "FMR", "Special Closure"}
_RULES = {
    "SMR": "State Marine Reserve: no fishing or take of any kind.",
    "SMCA (No-Take)": (
        "State Marine Conservation Area (no-take): no recreational fishing."
    ),
    "FMR": "Federal Marine Reserve: no fishing or take of any kind.",
    "Special Closure": (
        "Special Closure: no entry, usually near seabird or sea lion colonies."
    ),
    "SMCA": (
        "State Marine Conservation Area: some recreational fishing is allowed; "
        "which species and methods are set area by area."
    ),
    "FMCA": (
        "Federal Marine Conservation Area: limited fishing; check the area's rules."
    ),
    "SMP": "State Marine Park: some recreational fishing may be allowed.",
    "SMRMA": (
        "State Marine Recreational Management Area: recreational fishing "
        "is generally allowed, with area rules."
    ),
}


class MarineProtectedArea(BaseModel):
    name: str
    designation: str
    """CDFW's type: SMR, SMCA, SMCA (No-Take), SMP, SMRMA, FMR, FMCA or
    Special Closure."""
    regulation: str | None
    """Its section of 14 CCR 632(b), e.g. "Section 632 (b) (142)"."""
    inside: bool
    """The spot's point is inside the boundary (else it's nearby)."""

    @property
    def no_take(self) -> bool:
        return self.designation in _NO_TAKE


def parse_mpas(payload: object) -> list[MarineProtectedArea]:
    if not isinstance(payload, dict) or "error" in payload:
        raise ProviderParseError(f"CDFW MPA query failed: {payload!r:.200}")
    areas = []
    for feature in payload.get("features") or []:
        attrs = feature.get("attributes") or {}
        name = str(attrs.get("FULLNAME") or "").strip()
        designation = str(attrs.get("Type") or "").strip()
        if not name or not designation:
            continue
        areas.append(
            MarineProtectedArea(
                name=name,
                designation=designation,
                regulation=(str(attrs["CCR"]).strip() or None)
                if attrs.get("CCR")
                else None,
                inside=False,
            )
        )
    return areas


async def _query(
    client: BoundedHTTPClient, lat: float, lng: float, miles: float
) -> list[MarineProtectedArea]:
    params = {
        "geometry": f"{lng},{lat}",
        "geometryType": "esriGeometryPoint",
        "inSR": "4326",
        "spatialRel": "esriSpatialRelIntersects",
        "outFields": "FULLNAME,Type,CCR",
        "returnGeometry": "false",
        "f": "json",
    }
    if miles > 0:
        params |= {"distance": str(miles), "units": "esriSRUnit_StatuteMile"}
    return parse_mpas(await client.get_json(_QUERY_URL, params=params))


async def fetch_mpas_near(
    client: BoundedHTTPClient, lat: float, lng: float
) -> list[MarineProtectedArea]:
    """The MPAs the spot is inside or within 1.5 miles of; the ones it's
    inside first, no-take before limited-take. Raises a ProviderError when
    CDFW's layer doesn't answer."""
    inside, nearby = await asyncio.gather(
        _query(client, lat, lng, 0), _query(client, lat, lng, _NEARBY_MILES)
    )
    inside_names = {area.name for area in inside}
    seen: set[str] = set()
    areas = []
    for area in [*inside, *nearby]:
        if area.name in seen:
            continue
        seen.add(area.name)
        areas.append(area.model_copy(update={"inside": area.name in inside_names}))
    return sorted(areas, key=lambda a: (not a.inside, not a.no_take, a.name))


def mpa_alert(areas: list[MarineProtectedArea]) -> WeatherAlert | None:
    """One alert for the spot's MPAs: a no-fishing warning when it's inside
    a no-take area, a limited-fishing notice inside any other, else a
    heads-up naming the areas nearby. None when there are none."""
    if not areas:
        return None
    inside = [a for a in areas if a.inside]
    lines = [
        f"{area.name}: {_RULES.get(area.designation, area.designation)}"
        + (f" (14 CCR {area.regulation})" if area.regulation else "")
        for area in areas
    ]
    footer = (
        "The map is a guide; the legal boundaries are in Title 14, Section "
        f"632(b). Check the boundary before you fish: {MPA_INFO_URL}"
    )
    if inside and inside[0].no_take:
        event, severity = "Marine reserve: no fishing", "Severe"
        headline = f"This spot is inside {inside[0].name}. Fishing is not allowed here."
    elif inside:
        event, severity = "Marine protected area: limited fishing", "Moderate"
        headline = (
            f"This spot is inside {inside[0].name}; only some fishing is "
            "allowed. Check what's legal before you cast."
        )
    else:
        no_take = [a for a in areas if a.no_take]
        event, severity = "Marine protected areas nearby", "Minor"
        named = (no_take or areas)[0].name
        headline = (
            f"{named} is within {_NEARBY_MILES:g} mi"
            + (", and it's no-take" if no_take else "")
            + (f" (+{len(areas) - 1} more)" if len(areas) > 1 else "")
            + ". Know where the line is."
        )
    return WeatherAlert(
        event=event,
        severity=severity,
        headline=headline,
        description="\n".join([*lines, "", footer]),
        expires=None,
    )
