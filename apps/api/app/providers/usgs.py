"""River flow at the gauge above a river mouth, against its normal for
the date, from USGS Water Services.

After heavy rain, or a dam or lake release, a river dumps muddy, fresh
water at its mouth: the bite there shuts off and the fish move to cleaner,
saltier water. Lake Okeechobee releases down the Caloosahatchee and the
St. Lucie are the best-known case. The forecast compares the latest flow
with the gauge's daily median and 75th percentile for this calendar day
(every year on record), and says so when the river is running high.
"""

from __future__ import annotations

import asyncio
import csv
import io
from datetime import date, datetime

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderParseError

_IV_URL = "https://waterservices.usgs.gov/nwis/iv/"
_STAT_URL = "https://waterservices.usgs.gov/nwis/stat/"
_DISCHARGE = "00060"  # cubic feet per second

# A gauge's percentiles for a calendar day don't change between annual
# updates: kept per process, keyed by (gauge, month, day).
_NORMALS: dict[tuple[str, int, int], tuple[float, float] | None] = {}
_NORMALS_MAX = 512


class RiverFlow(BaseModel):
    gauge: str
    site_name: str
    cfs: float
    measured_at: datetime
    median_cfs: float
    """The daily median for this calendar day, over the gauge's record."""
    p75_cfs: float

    @property
    def times_normal(self) -> float:
        return self.cfs / self.median_cfs if self.median_cfs > 0 else 0.0


def parse_latest_flow(payload: object) -> tuple[str, float, datetime] | None:
    """(site name, cfs, measured at) from an `nwis/iv` JSON response, or
    None when the gauge has no current reading."""
    try:
        series = payload["value"]["timeSeries"]  # type: ignore[index]
    except (KeyError, TypeError) as exc:
        raise ProviderParseError(f"unexpected USGS response: {payload!r:.200}") from exc
    for item in series:
        values = item.get("values", [{}])[0].get("value") or []
        for reading in reversed(values):
            try:
                cfs = float(reading["value"])
            except (KeyError, TypeError, ValueError):
                continue
            if cfs < 0:  # USGS's no-data marker (-999999)
                continue
            measured = datetime.fromisoformat(str(reading["dateTime"]))
            name = str(item.get("sourceInfo", {}).get("siteName") or "").strip()
            return name, cfs, measured
    return None


def parse_daily_normals(text: str, day: date) -> tuple[float, float] | None:
    """(median, 75th percentile) cfs for *day*'s calendar date from an
    `nwis/stat` RDB response; None when the gauge has no statistics."""
    rows = [line for line in text.splitlines() if line and not line.startswith("#")]
    if len(rows) < 3:
        return None
    reader = csv.DictReader(
        io.StringIO("\n".join([rows[0], *rows[2:]])), delimiter="\t"
    )
    for row in reader:
        if row.get("month_nu") == str(day.month) and row.get("day_nu") == str(day.day):
            try:
                return float(row["p50_va"]), float(row["p75_va"])
            except (KeyError, TypeError, ValueError):
                return None
    return None


async def _normals(
    client: BoundedHTTPClient, gauge: str, day: date
) -> tuple[float, float] | None:
    key = (gauge, day.month, day.day)
    if key not in _NORMALS:
        text = await client.get_text(
            _STAT_URL,
            params={
                "format": "rdb",
                "sites": gauge,
                "statReportType": "daily",
                "statTypeCd": "p50,p75",
                "parameterCd": _DISCHARGE,
            },
        )
        if len(_NORMALS) >= _NORMALS_MAX:
            _NORMALS.clear()
        _NORMALS[key] = parse_daily_normals(text, day)
    return _NORMALS[key]


async def fetch_river_flow(
    client: BoundedHTTPClient, gauge: str, today: date
) -> RiverFlow | None:
    """The gauge's latest flow with its normals for *today*. None when the
    gauge has no current reading or no statistics. Raises a ProviderError
    when USGS doesn't answer."""
    latest_payload, normals = await asyncio.gather(
        client.get_json(
            _IV_URL,
            params={
                "format": "json",
                "sites": gauge,
                "parameterCd": _DISCHARGE,
                "period": "PT12H",
            },
        ),
        _normals(client, gauge, today),
    )
    latest = parse_latest_flow(latest_payload)
    if latest is None or normals is None:
        return None
    name, cfs, measured = latest
    median, p75 = normals
    return RiverFlow(
        gauge=gauge,
        site_name=name,
        cfs=cfs,
        measured_at=measured,
        median_cfs=median,
        p75_cfs=p75,
    )
