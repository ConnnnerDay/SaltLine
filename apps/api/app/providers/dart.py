"""Salmon and steelhead counted over a dam's fish ladders, from Columbia
River DART (Columbia Basin Research, University of Washington).

Northwest anglers plan around the Bonneville Dam counts: how many fish
went over the ladders this past week, and whether the run is ahead of or
behind last year's. Shown on spots near the river's mouth
(app.domain.regional.COUNT_SITES).

Data citation: Columbia River DART, Columbia Basin Research, University
of Washington, Adult Passage Daily Counts,
https://www.cbr.washington.edu/dart/query/adult_daily.
"""

from __future__ import annotations

import asyncio
import csv
import io
import re
from datetime import date, timedelta

from pydantic import BaseModel

from app.infra.http_client import BoundedHTTPClient, ProviderParseError

_URL = "https://www.cbr.washington.edu/dart/cs/php/rpt/adult_daily.php"
SOURCE_URL = "https://www.cbr.washington.edu/dart/query/adult_daily"
_DAYS = 7
_DATA_ROW = re.compile(r"^[^,]+,\d{4}-\d{2}-\d{2},")

# (DART column, name, catalogue id). Jacks (JChin, JCoho) are left out:
# anglers follow the adult counts.
_SPECIES = (
    ("Chin", "Chinook", "chinook-salmon"),
    ("Coho", "Coho", "coho-salmon"),
    ("Stlhd", "Steelhead", "steelhead-trout-sea-run-rainbow"),
    ("Sock", "Sockeye", "sockeye-salmon-red-salmon"),
    ("Chum", "Chum", "chum-salmon-dog-salmon"),
    ("Pink", "Pink", "pink-salmon-humpy"),
)


class FishCount(BaseModel):
    name: str
    fish_id: str
    count: int
    """Fish over the ladders in the window."""
    last_year: int | None
    """The same days a year earlier (None when that year didn't load)."""


class FishCountReport(BaseModel):
    site: str
    river: str
    days: int
    through: date
    counts: list[FishCount]
    source: str = "Columbia River DART (University of Washington)"
    source_url: str = SOURCE_URL


def parse_dart_daily(text: str) -> dict[date, dict[str, int]]:
    """DART's daily CSV as {date: {column: count}}. Only the header and the
    dated rows are read (notes and a citation follow the table with no
    blank line between); blank cells are zero, and the odd negative
    correction is kept so a week's sum still nets out."""
    lines = text.splitlines()
    if not lines or not lines[0].startswith("Project,Date"):
        raise ProviderParseError(f"unexpected DART response: {text[:120]!r}")
    table = [lines[0], *(line for line in lines[1:] if _DATA_ROW.match(line))]
    rows: dict[date, dict[str, int]] = {}
    for row in csv.DictReader(io.StringIO("\n".join(table))):
        try:
            day = date.fromisoformat(str(row["Date"]))
        except (KeyError, ValueError):
            continue
        counts: dict[str, int] = {}
        for column, _, _ in _SPECIES:
            cell = (row.get(column) or "").strip()
            try:
                counts[column] = int(float(cell)) if cell else 0
            except ValueError:
                counts[column] = 0
        rows[day] = counts
    return rows


async def _window(
    client: BoundedHTTPClient, project: str, start: date, end: date
) -> dict[date, dict[str, int]]:
    text = await client.get_text(
        _URL,
        params={
            "sc": "1",
            "outputFormat": "csv",
            "year": str(end.year),
            "proj": project,
            "span": "no",
            "startdate": f"{start.month}/{start.day}",
            "enddate": f"{end.month}/{end.day}",
        },
    )
    return parse_dart_daily(text)


def _year_earlier(day: date) -> date:
    try:
        return day.replace(year=day.year - 1)
    except ValueError:  # February 29
        return day.replace(year=day.year - 1, day=28)


def _total(rows: dict[date, dict[str, int]], column: str) -> int:
    return max(0, sum(counts.get(column, 0) for counts in rows.values()))


async def fetch_fish_counts(
    client: BoundedHTTPClient,
    *,
    project: str,
    site: str,
    river: str,
    today: date,
) -> FishCountReport | None:
    """The last week's counts at *project* (DART's code, e.g. "BON"), each
    with the same week a year earlier. None when nothing was counted (the
    ladders' off season). Raises a ProviderError when this year's counts
    don't load; a missing last year only drops the comparison."""
    end = today - timedelta(days=1)  # today's count isn't in yet
    start = max(end - timedelta(days=_DAYS - 1), date(end.year, 1, 1))
    last_start, last_end = _year_earlier(start), _year_earlier(end)
    this_year, last_year = await asyncio.gather(
        _window(client, project, start, end),
        _window(client, project, last_start, last_end),
        return_exceptions=True,
    )
    if isinstance(this_year, BaseException):
        raise this_year
    if not this_year:
        return None
    previous = None if isinstance(last_year, BaseException) else last_year
    if previous:
        # Like for like: only last year's days this year has counts for
        # (the latest day is often not posted yet).
        counted_days = {(day.month, day.day) for day in this_year}
        previous = {
            day: counts
            for day, counts in previous.items()
            if (day.month, day.day) in counted_days
        }
    counts = [
        FishCount(
            name=name,
            fish_id=fish_id,
            count=_total(this_year, column),
            last_year=_total(previous, column) if previous else None,
        )
        for column, name, fish_id in _SPECIES
    ]
    counted = sorted(
        (c for c in counts if c.count > 0), key=lambda c: c.count, reverse=True
    )
    if not counted:
        return None
    return FishCountReport(
        site=site,
        river=river,
        days=(max(this_year) - min(this_year)).days + 1,
        through=max(this_year),
        counts=counted,
    )
