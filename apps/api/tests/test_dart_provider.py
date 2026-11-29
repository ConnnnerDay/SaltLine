"""Columbia River DART fish counts (app.providers.dart)."""

from __future__ import annotations

from datetime import date

import httpx
import pytest

from app.domain.regional import count_site_for
from app.infra.http_client import BoundedHTTPClient, ProviderParseError
from app.providers.dart import fetch_fish_counts, parse_dart_daily
from app.providers.locations import load_curated_locations

_HEADER = (
    "Project,Date,Chinook Run,Chin,JChin,Stlhd,WStlhd,Sock,Coho,JCoho,Shad,"
    "LmpryDay,LmpryNight,LmpryCombined,LmpryLPS,BTrout,Chum,Pink,TempC"
)
# DART puts its notes straight after the table, with no blank line.
_NOTES = "Notes:\nColumbia River DART\n2026-11-21 to 2026-11-27\n"


def _csv(year: int, coho: int, chinook: int, steelhead: int) -> str:
    rows = [
        f"Bonneville,{year}-11-{day:02d},,{chinook},,{steelhead},,,{coho},,,,,,,,,,"
        for day in range(20, 27)
    ]
    return "\n".join([_HEADER, *rows, _NOTES])


def test_parse_stops_at_the_notes_and_reads_blanks_as_zero() -> None:
    text = (
        _HEADER
        + "\nBonneville,2026-11-26,,6,1,3,,,62,2,,,,,,,15,,\n"
        + "Bonneville,2026-11-27,,2,-1,,1,,62,5,,,,,,,18,,\n"
        + _NOTES
    )
    rows = parse_dart_daily(text)
    assert rows[date(2026, 11, 26)] == {
        "Chin": 6, "Coho": 62, "Stlhd": 3, "Sock": 0, "Chum": 15, "Pink": 0
    }  # fmt: skip
    assert rows[date(2026, 11, 27)]["Stlhd"] == 0
    with pytest.raises(ProviderParseError):
        parse_dart_daily("<html>maintenance</html>")


def _client(this_year: str, last_year: str | None) -> BoundedHTTPClient:
    def handler(request: httpx.Request) -> httpx.Response:
        year = request.url.params["year"]
        if year == "2026":
            return httpx.Response(200, text=this_year)
        return (
            httpx.Response(200, text=last_year)
            if last_year is not None
            else httpx.Response(503)
        )

    return BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    )


@pytest.mark.asyncio
async def test_the_week_against_the_same_week_last_year() -> None:
    client = _client(_csv(2026, 50, 8, 0), _csv(2025, 5, 4, 10))
    async with client:
        report = await fetch_fish_counts(
            client,
            project="BON",
            site="Bonneville Dam",
            river="Columbia River",
            today=date(2026, 11, 27),
        )
    assert report is not None
    assert report.days == 7 and report.through == date(2026, 11, 26)
    # Most counted first; steelhead (none this week) left out.
    assert [(c.name, c.count, c.last_year) for c in report.counts] == [
        ("Coho", 350, 35),
        ("Chinook", 56, 28),
    ]


@pytest.mark.asyncio
async def test_last_year_down_only_drops_the_comparison() -> None:
    client = _client(_csv(2026, 50, 0, 0), None)
    async with client:
        report = await fetch_fish_counts(
            client, project="BON", site="B", river="C", today=date(2026, 11, 27)
        )
    assert report is not None
    assert report.counts[0].last_year is None


@pytest.mark.asyncio
async def test_nothing_counted_is_no_report() -> None:
    client = _client(_csv(2026, 0, 0, 0), _csv(2025, 3, 0, 0))
    async with client:
        report = await fetch_fish_counts(
            client, project="BON", site="B", river="C", today=date(2026, 11, 27)
        )
    assert report is None


def test_only_spots_near_the_columbia_mouth_get_bonneville_counts() -> None:
    near = {
        spot.id for spot in load_curated_locations() if count_site_for(spot) is not None
    }
    assert {"astoria-or", "long-beach-wa", "seaside-or"} <= near
    assert "newport-or" not in near and "seattle-wa" not in near
    assert "westport-wa" not in near


@pytest.mark.asyncio
async def test_a_day_not_posted_yet_is_left_out_of_last_years_week_too() -> None:
    # This year's latest day (Nov 26) isn't in yet; last year has all seven.
    this_year = _csv(2026, 10, 0, 0).replace(
        "Bonneville,2026-11-26,,0,,0,,,10,,,,,,,,,,\n", ""
    )
    client = _client(this_year, _csv(2025, 10, 0, 0))
    async with client:
        report = await fetch_fish_counts(
            client, project="BON", site="B", river="C", today=date(2026, 11, 27)
        )
    assert report is not None
    assert report.days == 6
    assert (report.counts[0].count, report.counts[0].last_year) == (60, 60)
