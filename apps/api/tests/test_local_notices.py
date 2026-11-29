"""Runoff, tropical systems and holiday crowds (app.providers.usgs,
app.providers.nhc, app.domain.local_notices)."""

from __future__ import annotations

from datetime import UTC, date, datetime

import httpx
import pytest

from app.domain.local_notices import busy_holiday, holiday_alert, river_alert
from app.domain.regional import RIVER_MOUTHS, river_mouth_for
from app.infra.http_client import BoundedHTTPClient, ProviderParseError
from app.providers.locations import load_curated_locations
from app.providers.nhc import parse_current_storms, tropical_alerts
from app.providers.usgs import (
    RiverFlow,
    fetch_river_flow,
    parse_daily_normals,
    parse_latest_flow,
)

# --- river runoff ----------------------------------------------------------

_RDB = (
    "# comment\n"
    "agency_cd\tsite_no\tparameter_cd\tts_id\tloc_web_ds\tmonth_nu\tday_nu\t"
    "begin_yr\tend_yr\tcount_nu\tp50_va\tp75_va\n"
    "5s\t15s\t5s\t10n\t15s\t3n\t3n\t6n\t6n\t8n\t12s\t12s\n"
    "USGS\t02292900\t00060\t171001\t\t11\t27\t1967\t2025\t59\t370\t930\n"
    "USGS\t02292900\t00060\t171001\t\t11\t28\t1967\t2025\t59\t378\t939\n"
)


def _iv(*values: str) -> dict[str, object]:
    return {
        "value": {
            "timeSeries": [
                {
                    "sourceInfo": {"siteName": "CALOOSAHATCHEE RIVER AT S-79"},
                    "values": [
                        {
                            "value": [
                                {"value": v, "dateTime": f"2026-11-28T1{i}:00:00-05:00"}
                                for i, v in enumerate(values)
                            ]
                        }
                    ],
                }
            ]
        }
    }


def test_parsers_read_the_latest_real_reading_and_the_days_normals() -> None:
    name, cfs, _ = parse_latest_flow(_iv("1500", "1800", "-999999")) or ("", 0, 0)
    assert (name, cfs) == ("CALOOSAHATCHEE RIVER AT S-79", 1800.0)
    assert parse_latest_flow(_iv()) is None
    assert parse_daily_normals(_RDB, date(2026, 11, 28)) == (378.0, 939.0)
    assert parse_daily_normals(_RDB, date(2026, 12, 1)) is None
    with pytest.raises(ProviderParseError):
        parse_latest_flow({"nope": 1})


@pytest.mark.asyncio
async def test_fetch_river_flow_pairs_the_reading_with_its_normal() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if "/nwis/stat/" in str(request.url):
            return httpx.Response(200, text=_RDB)
        return httpx.Response(200, json=_iv("1800"))

    client = BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    )
    async with client:
        flow = await fetch_river_flow(client, "02292900", date(2026, 11, 28))
    assert flow is not None
    assert (flow.cfs, flow.median_cfs, flow.p75_cfs) == (1800.0, 378.0, 939.0)
    assert round(flow.times_normal, 1) == 4.8


def _flow(cfs: float, median: float = 378.0, p75: float = 939.0) -> RiverFlow:
    return RiverFlow(
        gauge="02292900",
        site_name="CALOOSAHATCHEE RIVER AT S-79",
        cfs=cfs,
        measured_at=datetime(2026, 11, 28, 19, tzinfo=UTC),
        median_cfs=median,
        p75_cfs=p75,
    )


def test_river_alert_only_when_well_above_normal() -> None:
    mouth = next(m for m in RIVER_MOUTHS if m.gauge == "02292900")
    today = date(2026, 11, 28)
    very = river_alert(_flow(1800), mouth, today)
    assert very is not None
    assert very.event == "River running very high" and very.severity == "Moderate"
    assert "1,800 cfs" in very.headline and "4.8×" in very.headline
    assert "late November" in very.headline
    high = river_alert(_flow(1000), mouth, today)
    assert high is not None and high.event == "River running high"
    # Above the median but not unusual for the date: nothing to say.
    assert river_alert(_flow(700), mouth, today) is None


def test_river_mouths_reach_the_right_spots() -> None:
    rivers = {
        spot.id: mouth.river
        for spot in load_curated_locations()
        if (mouth := river_mouth_for(spot)) is not None
    }
    assert rivers["fort-myers-beach-fl"] == "Caloosahatchee"
    assert rivers["venice-la"] == "Mississippi River"
    assert rivers["astoria-or"] == "Columbia River"
    assert rivers["carolina-beach-nc"] == "Cape Fear River"
    # Too far from any gauged river mouth.
    assert "naples-fl" not in rivers and "wrightsville-beach-nc" not in rivers
    assert "miami-beach-fl" not in rivers


# --- tropical systems ------------------------------------------------------


def _storm(
    name: str, kind: str, kt: str, lat: float, lng: float, heading: int
) -> dict[str, object]:
    return {
        "id": "al142026",
        "name": name,
        "classification": kind,
        "intensity": kt,
        "latitudeNumeric": lat,
        "longitudeNumeric": lng,
        "movementDir": heading,
        "movementSpeed": 12,
        "lastUpdate": "2026-09-10T15:00:00.000Z",
        "publicAdvisory": {"url": "https://www.nhc.noaa.gov/text/MIATCPAT4.shtml"},
    }


def test_storms_in_reach_become_alerts_nearest_first() -> None:
    systems = parse_current_storms(
        {
            "activeStorms": [
                # ~450 mi SSW of Tampa Bay, moving north toward it.
                _storm("Kirk", "HU", "105", 21.5, -84.5, 5),
                # Far out in the Atlantic, out of reach.
                _storm("Leslie", "TS", "45", 15.0, -40.0, 290),
                # ~150 mi off Tampa Bay, heading away.
                _storm("Joyce", "TD", "30", 26.0, -84.5, 230),
            ]
        }
    )
    assert systems[0].category == 3
    alerts = tropical_alerts(systems, 27.6, -82.7)
    assert [a.event for a in alerts] == [
        "Tropical system: Joyce",
        "Tropical system: Kirk",
    ]
    joyce, kirk = alerts
    assert joyce.severity == "Severe"
    assert "heading this way" not in joyce.headline
    assert kirk.severity == "Moderate"
    assert kirk.headline.startswith("Hurricane Kirk (Category 3, 105 kt) is about")
    assert kirk.headline.endswith("SSW, heading this way.")
    assert "MIATCPAT4" in kirk.description
    # The score treats NWS's "hurricane" / "tropical storm" events as a
    # stay-home day; these heads-ups must never trip it.
    for alert in alerts:
        assert "hurricane" not in alert.event.lower()
        assert "tropical storm" not in alert.event.lower()


def test_no_storms_or_bad_rows_are_no_alerts() -> None:
    assert (
        tropical_alerts(parse_current_storms({"activeStorms": []}), 27.6, -82.7) == []
    )
    assert parse_current_storms({"activeStorms": [{"name": "X"}]}) == []
    with pytest.raises(ProviderParseError):
        parse_current_storms({"storms": []})


# --- holiday crowds --------------------------------------------------------


@pytest.mark.parametrize(
    ("day", "expected"),
    [
        (date(2026, 5, 23), "Memorial Day weekend"),  # Saturday
        (date(2026, 5, 25), "Memorial Day weekend"),  # Memorial Day
        (date(2026, 5, 22), None),  # the Friday before
        (date(2026, 9, 7), "Labor Day weekend"),
        (date(2026, 9, 5), "Labor Day weekend"),
        (date(2026, 9, 8), None),
        (date(2026, 7, 3), "Fourth of July"),
        (date(2026, 7, 5), "Fourth of July"),
        (date(2026, 7, 6), None),
        # 2025: the Fourth on a Friday runs through Sunday.
        (date(2025, 7, 6), "Fourth of July"),
        # 2022: the Fourth on a Monday starts Saturday.
        (date(2022, 7, 2), "Fourth of July"),
        (date(2026, 11, 28), None),
    ],
)
def test_busy_holidays(day: date, expected: str | None) -> None:
    assert busy_holiday(day) == expected


def test_holiday_alert_wording() -> None:
    alert = holiday_alert(date(2026, 5, 24))
    assert alert is not None
    assert alert.event == "Holiday crowds: Memorial Day weekend"
    assert alert.severity == "Minor"
    assert holiday_alert(date(2026, 6, 10)) is None


def test_storms_only_reach_the_coasts_their_swell_can() -> None:
    def storm(storm_id: str, lat: float, lng: float, heading: int) -> dict[str, object]:
        return _storm(storm_id, "HU", "100", lat, lng, heading) | {"id": storm_id}

    systems = parse_current_storms(
        {
            "activeStorms": [
                storm("ep102026", 17.0, -101.0, 300),  # off southern Mexico
                storm("al092026", 25.0, -92.0, 330),  # western Gulf
                storm("al082026", 28.0, -76.0, 10),  # east of the Bahamas
                storm("al072026", 18.0, -80.0, 320),  # western Caribbean
            ]
        }
    )

    def names(lat: float, lng: float, region: str) -> list[str]:
        return [
            a.event.split(": ")[1] for a in tropical_alerts(systems, lat, lng, region)
        ]

    # Mexico is between Texas and the Pacific storm.
    assert names(27.6, -97.2, "gulf") == ["al092026"]
    # Florida shields Pensacola from the Atlantic storm; the Caribbean one
    # can come up through the Yucatan Channel.
    assert "al082026" not in names(30.4, -87.2, "gulf")
    assert "al072026" in names(30.4, -87.2, "gulf")
    # And shields Myrtle Beach from the Gulf storm.
    assert names(33.7, -78.9, "atlantic_mid") == ["al082026"]
    # The Pacific storm reaches no Atlantic or Gulf spot, and the Gulf
    # storm no Pacific one.
    assert names(32.7, -117.3, "pacific_south") == []
