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
- River runoff (USGS gauges): spots near the mouth of a river whose flood
  or release water muddies and freshens the fishing (RIVER_MOUTHS).

Everywhere: tropical systems (NHC) and holiday crowds.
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


@dataclass(frozen=True)
class RiverMouth:
    """A river whose runoff reaches the spots within `radius_miles` of its
    mouth, gauged upstream of the tide (USGS site number)."""

    gauge: str
    river: str
    mouth: str
    lat: float
    lng: float
    radius_miles: float


# Each gauge checked live (current discharge plus daily statistics).
RIVER_MOUTHS = (
    RiverMouth("02292900", "Caloosahatchee", "the Caloosahatchee mouth", 26.49, -82.0, 15),
    # S-308: Lake Okeechobee's release into the St. Lucie.
    RiverMouth("02276877", "St. Lucie (Lake Okeechobee releases)", "St. Lucie Inlet", 27.17, -80.16, 25),
    RiverMouth("02105769", "Cape Fear River", "the Cape Fear mouth", 33.88, -78.0, 20),
    RiverMouth("14105700", "Columbia River", "the Columbia bar", 46.25, -124.05, 40),
    RiverMouth("07374000", "Mississippi River", "the Mississippi passes", 29.15, -89.25, 50),
    RiverMouth("02198500", "Savannah River", "the Savannah mouth", 32.03, -80.88, 15),
    RiverMouth("02226000", "Altamaha River", "Altamaha Sound", 31.31, -81.3, 20),
    RiverMouth("08116650", "Brazos River", "the Brazos mouth", 28.88, -95.38, 15),
    RiverMouth("08066500", "Trinity River", "Galveston Bay and Bolivar Roads", 29.35, -94.73, 15),
    RiverMouth("01358000", "Hudson River", "Lower New York Bay", 40.47, -74.0, 15),
    RiverMouth("11467000", "Russian River", "the Russian River mouth", 38.45, -123.13, 15),
    RiverMouth("11477000", "Eel River", "the Eel River mouth", 40.64, -124.31, 20),
    RiverMouth("14400000", "Chetco River", "the Chetco mouth", 42.04, -124.27, 10),
    RiverMouth("14305500", "Siletz River", "Siletz Bay", 44.92, -124.02, 10),
    RiverMouth("02428400", "Alabama River (Mobile Bay)", "Mobile Bay's mouth", 30.23, -88.03, 20),
    RiverMouth("02479000", "Pascagoula River", "the Pascagoula mouth", 30.34, -88.57, 25),
    RiverMouth("02359170", "Apalachicola River", "Apalachicola Bay", 29.72, -84.98, 15),
    RiverMouth("02323500", "Suwannee River", "the Suwannee mouth", 29.29, -83.17, 20),
    RiverMouth("02131000", "Pee Dee River", "Winyah Bay", 33.19, -79.18, 20),
    RiverMouth("01463500", "Delaware River", "the mouth of Delaware Bay", 38.87, -75.03, 20),
    RiverMouth("01100000", "Merrimack River", "the Merrimack mouth", 42.82, -70.81, 25),
)  # fmt: skip


def _miles(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dlmb = math.radians(lng2 - lng1)
    a = (
        math.sin((phi2 - phi1) / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    )
    return 3958.8 * 2 * math.asin(math.sqrt(a))


class _Spot(Protocol):
    state: str


class _Point(Protocol):
    lat: float
    lng: float


def count_site_for(location: _Point) -> CountSite | None:
    for site in COUNT_SITES:
        miles = _miles(location.lat, location.lng, site.mouth_lat, site.mouth_lng)
        if miles <= site.radius_miles:
            return site
    return None


def river_mouth_for(location: _Point) -> RiverMouth | None:
    """The nearest river mouth whose runoff reaches the spot, if any."""
    reach = [
        (miles, mouth)
        for mouth in RIVER_MOUTHS
        if (miles := _miles(location.lat, location.lng, mouth.lat, mouth.lng))
        <= mouth.radius_miles
    ]
    return min(reach, key=lambda item: item[0])[1] if reach else None


def wants_red_tide(location: _Spot) -> bool:
    return location.state in RED_TIDE_STATES


def wants_mpas(location: _Spot) -> bool:
    return location.state == "CA"
