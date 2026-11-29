"""Which regional data sources apply to a spot.

The core forecast (NWS, CO-OPS, NDBC, astronomy) is the same everywhere;
these sources only mean something on their own stretch of coast, so each
is fetched only for spots where it applies:

- Red tide (NOAA HABSOS, Florida FWC and Gulf state samples): Florida and
  the Gulf states, where *Karenia brevis* blooms.
- Fish counts (Columbia River DART): salmon and steelhead over a dam's
  ladders, for spots near the mouth of the river they're running up.
- Marine Protected Areas (CDFW's official boundaries): California, where
  fishing inside a reserve is a citation.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Protocol

# Karenia brevis blooms on Florida's coasts (both, though mostly the Gulf
# side) and along the northern and western Gulf.
RED_TIDE_STATES = frozenset({"FL", "AL", "MS", "LA", "TX"})


@dataclass(frozen=True)
class CountSite:
    """A fish-counting dam whose counts tell anglers at the river's mouth
    what's running."""

    project: str  # DART's code
    site: str
    river: str
    mouth_lat: float
    mouth_lng: float
    radius_miles: float


COUNT_SITES = (
    # Buoy 10, Astoria, Ilwaco, Seaside: the fish counted over Bonneville
    # are the ones that came past them a few days to a week before.
    CountSite(
        project="BON",
        site="Bonneville Dam",
        river="Columbia River",
        mouth_lat=46.25,
        mouth_lng=-124.05,
        radius_miles=40.0,
    ),
)


class _Spot(Protocol):
    state: str


class _Point(Protocol):
    lat: float
    lng: float


def count_site_for(location: _Point) -> CountSite | None:
    for site in COUNT_SITES:
        phi1, phi2 = math.radians(location.lat), math.radians(site.mouth_lat)
        dlmb = math.radians(site.mouth_lng - location.lng)
        a = (
            math.sin((phi2 - phi1) / 2) ** 2
            + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
        )
        if 3958.8 * 2 * math.asin(math.sqrt(a)) <= site.radius_miles:
            return site
    return None


def wants_red_tide(location: _Spot) -> bool:
    return location.state in RED_TIDE_STATES


def wants_mpas(location: _Spot) -> bool:
    return location.state == "CA"
