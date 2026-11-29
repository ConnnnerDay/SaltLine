"""Tropical systems that can reach a spot, from the National Hurricane
Center's active-storm list (Atlantic, East and Central Pacific).

NWS alerts only arrive once a storm is close. Days before that, a storm
hundreds of miles away already sends long-period swell and rip currents,
the bite often turns on as the pressure falls, and anglers want to know
it's coming. The forecast turns each active system within reach into an
alert, shaped like an NWS alert but not scored: when it's close enough
to matter for safety, NWS's own watches and warnings do that.
"""

from __future__ import annotations

import math
import time
from datetime import datetime

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderParseError
from app.providers.nws import WeatherAlert

CURRENT_STORMS_URL = "https://www.nhc.noaa.gov/CurrentStorms.json"
NHC_URL = "https://www.nhc.noaa.gov"
# Long-period swell travels this far, and further; past it a storm is
# news, not a fishing factor.
_REACH_MILES = 1200.0

_KIND = {
    "TD": "Tropical Depression",
    "TS": "Tropical Storm",
    "HU": "Hurricane",
    "STD": "Subtropical Depression",
    "STS": "Subtropical Storm",
    "PTC": "Potential Tropical Cyclone",
    "PC": "Post-tropical Cyclone",
    "TY": "Typhoon",
}
_COMPASS = (
    "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
    "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW",
)  # fmt: skip


class TropicalSystem(BaseModel):
    storm_id: str = ""
    """NHC's id: "al" Atlantic basin (with the Gulf and Caribbean), "ep"
    East Pacific, "cp" Central Pacific."""
    name: str
    kind: str
    """"Hurricane", "Tropical Storm"... (NHC's classification spelled out)."""
    wind_kt: int | None
    lat: float
    lng: float
    moving_toward_deg: int | None
    advisory_url: str | None
    updated: datetime | None

    @property
    def category(self) -> int | None:
        """Saffir-Simpson category for a hurricane, else None."""
        if self.kind != "Hurricane" or self.wind_kt is None:
            return None
        for category, floor in ((5, 137), (4, 113), (3, 96), (2, 83), (1, 64)):
            if self.wind_kt >= floor:
                return category
        return 1


def parse_current_storms(payload: object) -> list[TropicalSystem]:
    if not isinstance(payload, dict) or not isinstance(
        payload.get("activeStorms"), list
    ):
        raise ProviderParseError(f"unexpected NHC response: {payload!r:.200}")
    systems = []
    for storm in payload["activeStorms"]:
        if not isinstance(storm, dict):
            continue
        try:
            lat, lng = float(storm["latitudeNumeric"]), float(storm["longitudeNumeric"])
        except (KeyError, TypeError, ValueError):
            continue
        code = str(storm.get("classification") or "").upper()
        try:
            wind = int(str(storm.get("intensity")))
        except ValueError:
            wind = None
        try:
            heading = int(storm["movementDir"]) % 360
        except (KeyError, TypeError, ValueError):
            heading = None
        try:
            updated = datetime.fromisoformat(
                str(storm.get("lastUpdate")).replace("Z", "+00:00")
            )
        except ValueError:
            updated = None
        advisory = storm.get("publicAdvisory")
        systems.append(
            TropicalSystem(
                storm_id=str(storm.get("id") or "").lower(),
                name=str(storm.get("name") or "Unnamed").strip(),
                kind=_KIND.get(code, "Tropical system"),
                wind_kt=wind,
                lat=lat,
                lng=lng,
                moving_toward_deg=heading,
                advisory_url=advisory.get("url")
                if isinstance(advisory, dict)
                else None,
                updated=updated,
            )
        )
    return systems


# One list serves every spot; NHC updates it every few hours, more often
# for special advisories.
_CACHE_SECONDS = 600
_cache: tuple[float, list[TropicalSystem]] | None = None


async def fetch_tropical_systems(client: BoundedHTTPClient) -> list[TropicalSystem]:
    """Every active system NHC is tracking (cached ten minutes). Raises a
    ProviderError when NHC doesn't answer."""
    global _cache
    if _cache is not None and time.monotonic() - _cache[0] < _CACHE_SECONDS:
        return _cache[1]
    systems = parse_current_storms(await client.get_json(CURRENT_STORMS_URL))
    _cache = (time.monotonic(), systems)
    return systems


def _miles_and_bearing(
    lat1: float, lng1: float, lat2: float, lng2: float
) -> tuple[float, float]:
    """Great-circle miles from point 1 to point 2, and the initial
    bearing (degrees) from 1 toward 2."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dlmb = math.radians(lng2 - lng1)
    a = (
        math.sin((phi2 - phi1) / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    )
    miles = 3958.8 * 2 * math.asin(math.sqrt(a))
    y = math.sin(dlmb) * math.cos(phi2)
    x = math.cos(phi1) * math.sin(phi2) - math.sin(phi1) * math.cos(phi2) * math.cos(
        dlmb
    )
    return miles, (math.degrees(math.atan2(y, x)) + 360) % 360


def _storm_waters(system: TropicalSystem) -> str:
    """Which water the storm is over: "pacific", "gulf", "caribbean" or
    "atlantic". Swell doesn't cross land: an East Pacific hurricane off
    Mexico sends nothing to Texas, and Florida shields the Gulf from an
    Atlantic storm off the Bahamas (and the other way round)."""
    if system.storm_id[:2] in ("ep", "cp", "wp"):
        return "pacific"
    if system.lng < -81.0 and system.lat > 21.5:
        return "gulf"
    if system.lat <= 21.5 and system.lng < -60.0:
        return "caribbean"
    return "atlantic"


def _spot_waters(region: str) -> set[str]:
    """The storm waters whose swell can reach a spot in *region*."""
    if region.startswith(("pacific", "hawaii", "alaska")):
        return {"pacific"}
    if region == "gulf":
        return {"gulf", "caribbean"}
    if region == "atlantic_south":
        # The Keys and southeast Florida face the Caribbean too.
        return {"atlantic", "caribbean"}
    return {"atlantic"}


# A storm this close and heading for the spot counts whatever lies
# between: it can cross Florida, or come ashore and track up the coast.
_HEADING_HERE_MILES = 600.0


def tropical_alerts(
    systems: list[TropicalSystem], lat: float, lng: float, region: str = ""
) -> list[WeatherAlert]:
    """An alert per active system within reach of (*lat*, *lng*), nearest
    first: over water whose swell reaches this coast (*region*, a
    `conditions_region`), or close and heading this way. The event never
    says "hurricane" or "tropical storm": those words are reserved for
    NWS's local watches and warnings, which the score treats as a day to
    stay home."""
    alerts: list[tuple[float, WeatherAlert]] = []
    for system in systems:
        miles, toward_spot = _miles_and_bearing(system.lat, system.lng, lat, lng)
        if miles > _REACH_MILES:
            continue
        from_spot = _COMPASS[round(((toward_spot + 180) % 360) / 22.5) % 16]
        heading_here = system.moving_toward_deg is not None and (
            abs((system.moving_toward_deg - toward_spot + 180) % 360 - 180) <= 45
        )
        same_waters = not region or _storm_waters(system) in _spot_waters(region)
        if not same_waters and not (heading_here and miles <= _HEADING_HERE_MILES):
            continue
        strength = (
            f"Category {system.category}, {system.wind_kt} kt"
            if system.category
            else (f"{system.wind_kt} kt" if system.wind_kt else None)
        )
        headline = (
            f"{system.kind} {system.name}"
            + (f" ({strength})" if strength else "")
            + f" is about {round(miles, -1):.0f} mi {from_spot}"
            + (", heading this way." if heading_here else ".")
        )
        if miles <= 250:
            severity = "Severe"
            advice = (
                "Close enough for dangerous surf, surge and squalls. Follow NWS "
                "watches and warnings for this coast and stay off exposed "
                "piers, jetties and beaches when they're issued."
            )
        elif miles <= 600:
            severity = "Moderate"
            advice = (
                "Expect building long-period swell, rough surf and strong rip "
                "currents over the next few days. Fish often feed hard as the "
                "pressure falls ahead of a storm; fish it early and keep an "
                "eye on the forecast."
            )
        else:
            severity = "Minor"
            advice = (
                "Far off, but long-period swell from it can reach this coast "
                "in a few days: rougher surf and rip currents, especially at "
                "high tide."
            )
        alerts.append(
            (
                miles,
                WeatherAlert(
                    event=f"Tropical system: {system.name}",
                    severity=severity,
                    headline=headline,
                    description=(
                        f"{advice}\n\nLatest from the National Hurricane Center: "
                        f"{system.advisory_url or NHC_URL}"
                    ),
                    expires=None,
                ),
            )
        )
    return [alert for _, alert in sorted(alerts, key=lambda item: item[0])]
