"""Which regional data sources apply to a spot.

The core forecast (NWS, CO-OPS, NDBC, astronomy) is the same everywhere;
these sources only mean something on their own stretch of coast, so each
is fetched only for spots where it applies:

- Red tide (NOAA HABSOS, Florida FWC and Gulf state samples): Florida and
  the Gulf states, where *Karenia brevis* blooms.
"""

from __future__ import annotations

from typing import Protocol

# Karenia brevis blooms on Florida's coasts (both, though mostly the Gulf
# side) and along the northern and western Gulf.
RED_TIDE_STATES = frozenset({"FL", "AL", "MS", "LA", "TX"})


class _Spot(Protocol):
    state: str


def wants_red_tide(location: _Spot) -> bool:
    return location.state in RED_TIDE_STATES
