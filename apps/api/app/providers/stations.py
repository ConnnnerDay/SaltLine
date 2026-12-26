"""Station catalog provider adapter (sprint 17).

Ports nearest-station resolution for arbitrary US coastal coordinates
from the legacy `services/stations.py` (identical in `v2/backend`), behind
typed contracts, `app.infra.http_client.BoundedHTTPClient`, and an
explicit, independently-testable cache. Per docs/R1_RECONCILIATION_AUDIT.md,
this is an adapt, not a verbatim carry-over.

These are the public NOAA CO-OPS and NDBC station *catalogs* — metadata
used to find which station ID to query elsewhere (sprints 13-15's
adapters), not themselves decision-relevant readings. Catalog fetches
therefore degrade gracefully: a `ProviderError` is caught and logged,
returning `[]` rather than propagating, matching the legacy module's
"this feature can only add coverage, never make a location worse"
design. This is the opposite resilience posture from sprint 14's
water-temperature/tide-*reading* fetches, which raise — the distinction
is metadata-for-routing vs. a value the forecast is built on.

Adaptations from the legacy module:

- **Idempotent, testable refresh** (the sprint's "timestamps" and
  "idempotent refresh" requirements): `StationCatalogCache` replaces the
  legacy module's module-level `dict` + `threading.Lock`, tracks
  `fetched_at` explicitly (queryable via `last_fetched_at`), uses
  `asyncio.Lock` (this module is async, unlike the legacy
  `requests`-based one), and accepts an injectable clock so its TTL
  behavior — "still fresh, don't refetch" vs. "expired, refetch and
  replace" vs. "last fetch failed, use the short negative TTL" — is
  characterized deterministically rather than by sleeping in tests.
- **Fetch and distance-ranking are decoupled.** The legacy
  `nearest_coops_station`/`nearest_ndbc_stations` called the
  fetch-and-cache layer directly, coupling network I/O with pure
  haversine math. Here, `nearest_coops_station`/`nearest_ndbc_stations`
  are pure functions over an already-resolved catalog list — callers
  (a future location-resolution sprint) compose them with
  `StationCatalogCache.get_or_refresh` explicitly. This also makes the
  distance-ranking logic testable with zero network mocking.
"""

from __future__ import annotations

import asyncio
import logging
import math
import re
import xml.etree.ElementTree as ET
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any, Generic, TypeVar, cast

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderError

logger = logging.getLogger(__name__)

_DEFAULT_TTL_SECONDS = 24 * 3600
_DEFAULT_NEGATIVE_TTL_SECONDS = 120

_COOPS_MDAPI = "https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json"
_COOPS_TIDE_URL = f"{_COOPS_MDAPI}?type=tidepredictions"
_COOPS_TEMP_URL = f"{_COOPS_MDAPI}?type=watertemp"
_NDBC_URL = "https://www.ndbc.noaa.gov/activestations.xml"

_EARTH_RADIUS_MILES = 3958.8

# The station catalogs outgrow BoundedHTTPClient's 2 MB default: CO-OPS'
# tide-prediction catalog alone was 2.04 MB in Nov 2026, so every fetch
# failed and dynamic points silently fell back to a curated neighbor's
# stations. Catalogs get their own, roomier cap.
CATALOG_MAX_BYTES = 10_000_000


class CoopsStationCatalogEntry(BaseModel):
    id: str
    name: str
    lat: float
    lng: float
    state: str


class NdbcStationCatalogEntry(BaseModel):
    id: str
    lat: float
    lng: float
    has_met: bool


class NearestStation(BaseModel):
    id: str
    distance_miles: float


class NearestCoopsStation(NearestStation):
    name: str
    state: str


T = TypeVar("T")


class StationCatalogCache(Generic[T]):
    """Caches one station catalog with the legacy module's TTL policy,
    made explicit and idempotent: a successful (non-empty) fetch is
    reused for `ttl_seconds`; an empty result (the fetch degraded to
    `[]`) is reused for only `negative_ttl_seconds`, so an upstream
    outage doesn't turn every caller into a fresh blocking fetch, while
    still recovering quickly once the source is healthy again.

    `clock` is injectable so tests can control elapsed time
    deterministically instead of sleeping.
    """

    def __init__(
        self,
        *,
        ttl_seconds: float = _DEFAULT_TTL_SECONDS,
        negative_ttl_seconds: float = _DEFAULT_NEGATIVE_TTL_SECONDS,
        clock: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self._ttl_seconds = ttl_seconds
        self._negative_ttl_seconds = negative_ttl_seconds
        self._clock = clock
        self._lock = asyncio.Lock()
        self._stations: list[T] | None = None
        self._fetched_at: datetime | None = None

    @property
    def last_fetched_at(self) -> datetime | None:
        return self._fetched_at

    async def get_or_refresh(self, fetch: Callable[[], Awaitable[list[T]]]) -> list[T]:
        """Return the cached catalog if it's still within its TTL;
        otherwise call *fetch*, cache the result with the current time,
        and return it. Concurrent callers serialize on the same fetch
        rather than triggering duplicate requests.
        """
        async with self._lock:
            if self._stations is not None and self._fetched_at is not None:
                ttl = (
                    self._ttl_seconds if self._stations else self._negative_ttl_seconds
                )
                age = (self._clock() - self._fetched_at).total_seconds()
                if age < ttl:
                    return self._stations
            stations = await fetch()
            self._stations = stations
            self._fetched_at = self._clock()
            return stations


def _haversine_miles(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in miles."""
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlng / 2) ** 2
    )
    return _EARTH_RADIUS_MILES * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def nearest_coops_station(
    stations: list[CoopsStationCatalogEntry], lat: float, lng: float
) -> NearestCoopsStation | None:
    """Return the nearest CO-OPS station in *stations* to `(lat, lng)`,
    or `None` if *stations* is empty (e.g. the catalog fetch degraded).
    """
    best: CoopsStationCatalogEntry | None = None
    best_distance = float("inf")
    for station in stations:
        distance = _haversine_miles(lat, lng, station.lat, station.lng)
        if distance < best_distance:
            best_distance = distance
            best = station
    if best is None:
        return None
    return NearestCoopsStation(
        id=best.id,
        name=best.name,
        state=best.state,
        distance_miles=round(best_distance, 1),
    )


def nearest_ndbc_stations(
    stations: list[NdbcStationCatalogEntry], lat: float, lng: float, n: int = 2
) -> list[NearestStation]:
    """Return up to *n* nearest met-reporting NDBC buoys in *stations* to
    `(lat, lng)`, nearest-first. Buoys with `has_met=False` (no
    wind/wave sensors) are excluded — they're not useful for marine
    conditions.
    """
    scored = [
        (_haversine_miles(lat, lng, station.lat, station.lng), station.id)
        for station in stations
        if station.has_met
    ]
    scored.sort(key=lambda pair: pair[0])
    return [
        NearestStation(id=station_id, distance_miles=round(distance, 1))
        for distance, station_id in scored[:n]
    ]


async def fetch_coops_tide_catalog(
    client: BoundedHTTPClient,
) -> list[CoopsStationCatalogEntry]:
    """Fetch the CO-OPS tide-prediction station catalog. Degrades to
    `[]` on any provider failure — see the module docstring.
    """
    return await _fetch_coops_catalog(client, _COOPS_TIDE_URL, label="tide")


async def fetch_coops_watertemp_catalog(
    client: BoundedHTTPClient,
) -> list[CoopsStationCatalogEntry]:
    """Fetch the CO-OPS water-temperature station catalog. Degrades to
    `[]` on any provider failure — see the module docstring.
    """
    return await _fetch_coops_catalog(client, _COOPS_TEMP_URL, label="water-temp")


async def _fetch_coops_catalog(
    client: BoundedHTTPClient, url: str, *, label: str
) -> list[CoopsStationCatalogEntry]:
    try:
        data = cast(
            "dict[str, Any]", await client.get_json(url, max_bytes=CATALOG_MAX_BYTES)
        )
    except ProviderError:
        logger.warning("CO-OPS %s station catalog unavailable", label, exc_info=True)
        return []

    out: list[CoopsStationCatalogEntry] = []
    for raw in data.get("stations", []):
        try:
            out.append(
                CoopsStationCatalogEntry(
                    id=str(raw["id"]),
                    name=raw.get("name", ""),
                    lat=float(raw["lat"]),
                    lng=float(raw["lng"]),
                    state=(raw.get("state") or "").strip(),
                )
            )
        except (KeyError, TypeError, ValueError):
            continue
    return out


async def fetch_ndbc_catalog(
    client: BoundedHTTPClient,
) -> list[NdbcStationCatalogEntry]:
    """Fetch the NDBC active-station catalog (XML). Degrades to `[]` on
    any provider failure or malformed XML — see the module docstring.
    """
    try:
        text = await client.get_text(_NDBC_URL, max_bytes=CATALOG_MAX_BYTES)
    except ProviderError:
        logger.warning("NDBC station catalog unavailable", exc_info=True)
        return []

    try:
        root = ET.fromstring(text)
    except ET.ParseError:
        logger.warning("NDBC station catalog returned malformed XML", exc_info=True)
        return []

    out: list[NdbcStationCatalogEntry] = []
    for station_el in root.iter("station"):
        station_id = station_el.get("id")
        lat = station_el.get("lat")
        lng = station_el.get("lon")
        if not station_id or lat is None or lng is None:
            continue
        try:
            out.append(
                NdbcStationCatalogEntry(
                    id=str(station_id),
                    lat=float(lat),
                    lng=float(lng),
                    has_met=(station_el.get("met", "n") or "n").lower() == "y",
                )
            )
        except (TypeError, ValueError):
            continue
    return out


_NDBC_LATEST_URL = "https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt"
_LATEST_MISSING = frozenset({"MM", "99.0", "99.00", "999", "999.0", "9999.0"})


class NdbcLatestObservation(BaseModel):
    """One station's row in NDBC's `latest_obs.txt`: what it's measuring
    right now, so a dropped pin is matched to stations that actually
    report wind, waves or water temperature (many NDBC shore stations
    report only air temperature or tide)."""

    id: str
    lat: float
    lng: float
    observed_at: datetime | None = None
    reports_wind: bool = False
    reports_waves: bool = False
    water_temp_f: float | None = None
    air_temp_f: float | None = None


def _value(fields: list[str], col: dict[str, int], name: str) -> str | None:
    index = col.get(name)
    if index is None or index >= len(fields) or fields[index] in _LATEST_MISSING:
        return None
    return fields[index]


def parse_ndbc_latest(text: str) -> list[NdbcLatestObservation]:
    """Parse `latest_obs.txt` (one row per reporting station)."""
    lines = text.splitlines()
    if not lines:
        return []
    header = lines[0].lstrip("#").split()
    col = {name: idx for idx, name in enumerate(header)}
    if not {"STN", "LAT", "LON"} <= col.keys():
        return []
    out: list[NdbcLatestObservation] = []
    for line in lines[1:]:
        if line.startswith("#"):
            continue
        fields = line.split()
        try:
            observed_at: datetime | None = datetime(
                int(fields[col["YYYY"]]),
                int(fields[col["MM"]]),
                int(fields[col["DD"]]),
                int(fields[col["hh"]]),
                int(fields[col["mm"]]),
                tzinfo=UTC,
            )
        except (KeyError, ValueError, IndexError):
            observed_at = None
        try:
            wtmp = _value(fields, col, "WTMP")
            atmp = _value(fields, col, "ATMP")
            out.append(
                NdbcLatestObservation(
                    id=fields[col["STN"]].lower(),
                    lat=float(fields[col["LAT"]]),
                    lng=float(fields[col["LON"]]),
                    observed_at=observed_at,
                    reports_wind=_value(fields, col, "WSPD") is not None,
                    reports_waves=_value(fields, col, "WVHT") is not None,
                    water_temp_f=(
                        None if wtmp is None else round(float(wtmp) * 9 / 5 + 32, 1)
                    ),
                    air_temp_f=(
                        None if atmp is None else round(float(atmp) * 9 / 5 + 32, 1)
                    ),
                )
            )
        except (ValueError, IndexError):
            continue
    return out


async def fetch_ndbc_latest(
    client: BoundedHTTPClient,
) -> list[NdbcLatestObservation]:
    """Fetch `parse_ndbc_latest`'s list. Degrades to `[]`."""
    try:
        text = await client.get_text(_NDBC_LATEST_URL, max_bytes=CATALOG_MAX_BYTES)
    except ProviderError:
        logger.warning("NDBC latest observations unavailable", exc_info=True)
        return []
    return parse_ndbc_latest(text)


# Latest observations change hourly: refreshed every 30 minutes, shared by
# location resolution and forecast assembly.
NDBC_LATEST_CACHE: StationCatalogCache[NdbcLatestObservation] = StationCatalogCache(
    ttl_seconds=1800
)


async def ndbc_latest(client: BoundedHTTPClient) -> list[NdbcLatestObservation]:
    return await NDBC_LATEST_CACHE.get_or_refresh(lambda: fetch_ndbc_latest(client))


# A moored buoy (a five-digit id) is often miles offshore, where the water
# can run several degrees off a bay's: it wins only when clearly closer.
_OFFSHORE_BUOY_PENALTY = 1.5
# Many NDBC shore stations are the CO-OPS sensor itself under another id:
# switch only for one meaningfully closer.
_SWITCH_MARGIN_MILES = 2.0


def _water_temp_miles(station: NdbcLatestObservation, lat: float, lng: float) -> float:
    miles = _haversine_miles(lat, lng, station.lat, station.lng)
    return miles * _OFFSHORE_BUOY_PENALTY if station.id.isdigit() else miles


def pick_water_temp_buoy(
    coops_watertemp_stations: list[CoopsStationCatalogEntry],
    ndbc_latest_stations: list[NdbcLatestObservation],
    lat: float,
    lng: float,
) -> str | None:
    """The NDBC station to read water temperature from, when one is
    meaningfully closer to the point than the nearest CO-OPS
    water-temperature station (a sound, bay or inlet the CO-OPS network
    misses); else None."""
    ranked = sorted(
        (
            (_water_temp_miles(station, lat, lng), station.id)
            for station in ndbc_latest_stations
            if station.water_temp_f is not None
        ),
    )
    if not ranked:
        return None
    coops = nearest_coops_station(coops_watertemp_stations, lat, lng)
    if (
        coops is not None
        and coops.distance_miles <= ranked[0][0] + _SWITCH_MARGIN_MILES
    ):
        return None
    return ranked[0][1]


# Beyond this, another station's water isn't this spot's water.
MAX_WATER_TEMP_MILES = 30.0


def nearest_live_water_temp(
    ndbc_latest_stations: list[NdbcLatestObservation],
    lat: float,
    lng: float,
    now: datetime,
    *,
    max_age: float = 6 * 3600,
) -> tuple[NdbcLatestObservation, float, float] | None:
    """The nearest station reading water temperature right now (within
    `MAX_WATER_TEMP_MILES`, offshore buoys counted farther), its reading
    (°F) and its real distance: the fallback when the spot's own sensor
    is down."""
    best: tuple[float, NdbcLatestObservation, float] | None = None
    for station in ndbc_latest_stations:
        if station.water_temp_f is None or station.observed_at is None:
            continue
        if (now - station.observed_at).total_seconds() > max_age:
            continue
        miles = _water_temp_miles(station, lat, lng)
        if miles <= MAX_WATER_TEMP_MILES and (best is None or miles < best[0]):
            best = (miles, station, station.water_temp_f)
    if best is None:
        return None
    _, station, reading = best
    return station, reading, _haversine_miles(lat, lng, station.lat, station.lng)


# How far a shore station can be and still stand for the air at the spot.
MAX_AIR_TEMP_MILES = 10.0


def nearest_shore_air_temp(
    ndbc_latest_stations: list[NdbcLatestObservation],
    lat: float,
    lng: float,
    now: datetime,
    *,
    max_age: float = 75 * 60,
) -> NdbcLatestObservation | None:
    """The nearest shore station (a pier or tide gauge) measuring air
    temperature now: closer to the beach's air than an inland airport,
    which runs much colder on a clear winter morning. Buoys (all-digit
    ids) are out over warmer or cooler water, so they don't count."""
    near = [
        (_haversine_miles(lat, lng, station.lat, station.lng), station.id, station)
        for station in ndbc_latest_stations
        if station.air_temp_f is not None
        and station.observed_at is not None
        and not station.id.isdigit()
        and (now - station.observed_at).total_seconds() <= max_age
    ]
    if not near:
        return None
    miles, _, station = min(near, key=lambda item: item[:2])
    return station if miles <= MAX_AIR_TEMP_MILES else None


def reporting_buoys(
    candidates: list[NdbcStationCatalogEntry],
    ndbc_latest_stations: list[NdbcLatestObservation],
) -> list[NdbcStationCatalogEntry]:
    """*candidates* that are reporting wind or waves right now; all of them
    when the latest observations are unavailable."""
    live = {
        station.id
        for station in ndbc_latest_stations
        if station.reports_wind or station.reports_waves
    }
    if not live:
        return candidates
    return [station for station in candidates if station.id.lower() in live]


_INSIDE_STATION = re.compile(
    r"\b(creek|river|bayou|bridge|icww|canal|landing|sound|lagoon|inside|marsh"
    r"|lake|basin|causeway|bayside|cove|channel|drawbridge)\b",
    re.IGNORECASE,
)
_OPEN_COAST_STATION = re.compile(
    r"outer coast|\bocean\b|\bpier\b|jetty|\bbeach\b|\binlet\b|entrance|\bpass\b",
    re.IGNORECASE,
)
# How much farther an ocean-facing station may be and still win for a
# beach pin: tides behind a barrier island can run an hour or more late.
_OPEN_COAST_SLACK_MILES = 3.0


def faces_open_coast(name: str) -> bool:
    """Whether a CO-OPS station's name puts it on the ocean or Gulf side
    ("Sunglow Pier", "Folly Island (outer coast)") rather than in a creek,
    river or sound behind it ("Ormond Beach, Halifax River")."""
    return bool(_OPEN_COAST_STATION.search(name)) and not _INSIDE_STATION.search(name)


def pick_tide_station(
    stations: list[CoopsStationCatalogEntry],
    lat: float,
    lng: float,
    *,
    open_coast: bool,
) -> NearestCoopsStation | None:
    """The tide station for a point. On the open coast, an ocean-facing
    station up to `_OPEN_COAST_SLACK_MILES` farther beats a nearer one in
    the creek or sound behind the beach (a Daytona Beach pin was getting
    the Halifax River); in a bay or sound, simply the nearest."""
    nearest = nearest_coops_station(stations, lat, lng)
    if nearest is None or not open_coast or faces_open_coast(nearest.name):
        return nearest
    if nearest.distance_miles <= 0.3:  # the pin is at the station
        return nearest
    best: tuple[float, CoopsStationCatalogEntry] | None = None
    for station in stations:
        if not faces_open_coast(station.name):
            continue
        miles = _haversine_miles(lat, lng, station.lat, station.lng)
        if miles <= nearest.distance_miles + _OPEN_COAST_SLACK_MILES and (
            best is None or miles < best[0]
        ):
            best = (miles, station)
    if best is None:
        return nearest
    miles, station = best
    return NearestCoopsStation(
        id=station.id,
        name=station.name,
        state=station.state,
        distance_miles=round(miles, 1),
    )
