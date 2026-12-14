"""Tests for app.providers.nws.

Parsing tests use literal fixture text/JSON, matching known NWS response
shapes. Fetch tests go through httpx.MockTransport via BoundedHTTPClient —
no live network calls, per docs/R2_CI_BASELINE.md's
no-live-provider-dependence rule for CI.
"""

from __future__ import annotations

import httpx
import pytest

from app.infra.http_client import (
    BoundedHTTPClient,
    ProviderHTTPStatusError,
    ProviderParseError,
)
from app.providers.nws import (
    GridpointWindForecast,
    MarineZoneConditions,
    fetch_gridpoint_wind,
    fetch_marine_zone_conditions,
    fetch_point_alerts,
    fetch_state_alerts,
    parse_gridpoint_wind,
    parse_marine_zone_conditions,
)


def _period(text: str, name: str = "") -> dict[str, str]:
    return {"detailedForecast": text, "name": name}


def test_parse_marine_zone_conditions_abbreviated_direction() -> None:
    periods = [_period("SW wind 10 to 15 kt. Seas 2 to 3 ft.")]

    result = parse_marine_zone_conditions(periods)

    assert result.model_copy(
        update={"days": [], "periods": []}
    ) == MarineZoneConditions(
        wind_low_kt=10.0,
        wind_high_kt=15.0,
        wind_direction="SW",
        wave_low_ft=2.0,
        wave_high_ft=3.0,
    )


def test_parse_marine_zone_conditions_spelled_out_direction_and_around() -> None:
    periods = [_period("Southwest wind around 10 knots. Seas around 2 feet.")]

    result = parse_marine_zone_conditions(periods)

    assert result.wind_direction == "SW"
    assert result.wind_low_kt == 10.0
    assert result.wind_high_kt == 10.0
    assert result.wave_low_ft == 2.0
    assert result.wave_high_ft == 2.0


def test_parse_marine_zone_conditions_covers_today_and_tonight_only() -> None:
    periods = [
        _period("N wind 5 to 10 kt. Seas 1 to 2 ft.", "Today"),
        _period("NE wind 15 to 20 kt. Seas 3 to 4 ft.", "Tonight"),
        _period("E wind 30 kt. Seas 8 ft.", "Mon"),  # tomorrow: its own day card
    ]

    result = parse_marine_zone_conditions(periods)

    assert result.wind_direction == "N"
    assert (result.wind_low_kt, result.wind_high_kt) == (5.0, 20.0)
    assert (result.wave_low_ft, result.wave_high_ft) == (1.0, 4.0)


def test_parse_marine_zone_conditions_at_night_reads_tonight_alone() -> None:
    """At 10 PM tomorrow morning's gale doesn't count against tonight."""
    periods = [
        _period("SE wind 10 to 15 kt. Seas 3 to 5 ft.", "Tonight"),
        _period("SE wind 30 to 35 kt. Seas 10 to 13 ft.", "Mon"),
        _period("S wind 20 kt. Seas 7 ft.", "Mon Night"),
    ]

    result = parse_marine_zone_conditions(periods)

    assert (result.wind_low_kt, result.wind_high_kt) == (10.0, 15.0)
    assert (result.wave_low_ft, result.wave_high_ft) == (3.0, 5.0)


def test_parse_marine_zone_conditions_missing_fields_are_none() -> None:
    periods = [_period("Patchy fog after midnight.")]

    result = parse_marine_zone_conditions(periods)

    assert (
        result.model_copy(update={"days": [], "periods": []}) == MarineZoneConditions()
    )


def test_parse_marine_zone_conditions_empty_periods() -> None:
    assert parse_marine_zone_conditions([]) == MarineZoneConditions()


@pytest.mark.asyncio
async def test_fetch_marine_zone_conditions_parses_response() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == "/zones/forecast/AMZ158/forecast"
        return httpx.Response(
            200,
            json={
                "properties": {
                    "periods": [_period("SW wind 10 to 15 kt. Seas 2 to 3 ft.")]
                }
            },
        )

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(transport=transport) as client:
        result = await fetch_marine_zone_conditions(client, zone="AMZ158")

    assert result.wind_low_kt == 10.0
    assert result.wave_high_ft == 3.0


@pytest.mark.asyncio
async def test_fetch_marine_zone_conditions_propagates_provider_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        with pytest.raises(ProviderHTTPStatusError):
            await fetch_marine_zone_conditions(client)


def _gridpoint_period(
    wind_speed: str = "", wind_direction: str = "", name: str = ""
) -> dict[str, str]:
    return {"windSpeed": wind_speed, "windDirection": wind_direction, "name": name}


def test_parse_gridpoint_wind_single_value() -> None:
    periods = [_gridpoint_period("10 mph", "SW")]

    result = parse_gridpoint_wind(periods)

    assert result.wind_direction == "SW"
    assert result.wind_low_kt == round(10 * 0.868976, 1)
    assert result.wind_high_kt == round(10 * 0.868976, 1)


def test_parse_gridpoint_wind_range() -> None:
    periods = [_gridpoint_period("5 to 10 mph", "NE")]

    result = parse_gridpoint_wind(periods)

    assert result.wind_low_kt == round(5 * 0.868976, 1)
    assert result.wind_high_kt == round(10 * 0.868976, 1)


def test_parse_gridpoint_wind_direction_is_already_abbreviated_no_mapping_needed() -> (
    None
):
    """Unlike parse_marine_zone_conditions, the gridpoint API returns
    windDirection pre-abbreviated (e.g. "SW", not "Southwest") — no
    _DIR_MAP lookup should be applied.
    """
    periods = [_gridpoint_period("10 mph", "SW")]

    result = parse_gridpoint_wind(periods)

    assert result.wind_direction == "SW"


def test_parse_gridpoint_wind_covers_today_and_tonight_only() -> None:
    periods = [
        _gridpoint_period("5 mph", "N", "This Afternoon"),
        _gridpoint_period("15 mph", "NE", "Tonight"),
        _gridpoint_period("30 mph", "S", "Monday"),  # tomorrow, ignored
    ]

    result = parse_gridpoint_wind(periods)

    assert result.wind_direction == "N"  # first period's direction
    assert result.wind_low_kt == round(5 * 0.868976, 1)
    assert result.wind_high_kt == round(15 * 0.868976, 1)


def test_parse_gridpoint_wind_missing_fields_are_none() -> None:
    periods = [_gridpoint_period()]

    result = parse_gridpoint_wind(periods)

    assert result == GridpointWindForecast()


def test_parse_gridpoint_wind_empty_periods() -> None:
    assert parse_gridpoint_wind([]) == GridpointWindForecast()


@pytest.mark.asyncio
async def test_fetch_gridpoint_wind_parses_response() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/points/34.21,-77.8":
            return httpx.Response(
                200,
                json={
                    "properties": {
                        "forecast": "https://api.weather.gov/gridpoints/ILM/1,1/forecast"
                    }
                },
            )
        assert request.url.path == "/gridpoints/ILM/1,1/forecast"
        return httpx.Response(
            200, json={"properties": {"periods": [_gridpoint_period("10 mph", "SW")]}}
        )

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(transport=transport) as client:
        result = await fetch_gridpoint_wind(client, 34.21, -77.8)

    assert result is not None
    assert result.wind_direction == "SW"


@pytest.mark.asyncio
async def test_fetch_gridpoint_wind_degrades_to_none_on_provider_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503)

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        result = await fetch_gridpoint_wind(client, 34.21, -77.8)

    assert result is None


@pytest.mark.asyncio
async def test_fetch_gridpoint_wind_degrades_to_none_when_points_lookup_fails() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/points/34.21,-77.8":
            return httpx.Response(200, json={"properties": {"forecast": "https://x"}})
        return httpx.Response(503)

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        result = await fetch_gridpoint_wind(client, 34.21, -77.8)

    assert result is None


def test_parse_alerts_geojson_shape() -> None:
    from app.providers.nws import _parse_alerts

    payload = {
        "features": [
            {
                "properties": {
                    "event": "Small Craft Advisory",
                    "severity": "Moderate",
                    "headline": "Small Craft Advisory in effect",
                    "description": "x" * 400,
                }
            },
            {"properties": {"event": ""}},  # no event, dropped
        ]
    }

    alerts = _parse_alerts(payload, limit=5)

    assert len(alerts) == 1
    assert alerts[0].event == "Small Craft Advisory"
    assert len(alerts[0].description) == 300


def test_parse_alerts_json_ld_shape() -> None:
    from app.providers.nws import _parse_alerts

    payload = {
        "@graph": [
            {
                "event": "Gale Warning",
                "severity": "Severe",
                "headline": "Gale Warning in effect",
                "description": "strong winds expected",
            }
        ]
    }

    alerts = _parse_alerts(payload, limit=5)

    assert len(alerts) == 1
    assert alerts[0].event == "Gale Warning"


def test_parse_alerts_respects_limit() -> None:
    from app.providers.nws import _parse_alerts

    payload = {"features": [{"properties": {"event": f"Alert {i}"}} for i in range(10)]}

    alerts = _parse_alerts(payload, limit=3)

    assert len(alerts) == 3


@pytest.mark.asyncio
async def test_fetch_point_alerts_returns_empty_on_failure() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500)

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        alerts = await fetch_point_alerts(client, 34.2, -77.8)

    assert alerts == []


@pytest.mark.asyncio
async def test_fetch_point_alerts_success() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert "point=34.2,-77.8" in str(request.url)
        return httpx.Response(
            200,
            json={"features": [{"properties": {"event": "Rip Current Statement"}}]},
        )

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(transport=transport) as client:
        alerts = await fetch_point_alerts(client, 34.2, -77.8)

    assert len(alerts) == 1
    assert alerts[0].event == "Rip Current Statement"


@pytest.mark.asyncio
async def test_fetch_state_alerts_empty_state_code_short_circuits() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise AssertionError("should not be called for an empty state code")

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(transport=transport) as client:
        alerts = await fetch_state_alerts(client, "")

    assert alerts == []


@pytest.mark.asyncio
async def test_fetch_state_alerts_uppercases_state_code() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert "area=NC" in str(request.url)
        return httpx.Response(200, json={"features": []})

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(transport=transport) as client:
        alerts = await fetch_state_alerts(client, "nc")

    assert alerts == []


# --- JSON-LD shape (what `_NWS_HEADERS`' `Accept: application/ld+json`
# actually returns live: fields at the top level, no `properties`). The
# GeoJSON-only parsing this replaced raised KeyError on every live call,
# which 500'd the whole forecast on a real deployment.


@pytest.mark.asyncio
async def test_fetch_marine_zone_conditions_parses_json_ld_shape() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "@context": {"@version": "1.1"},
                "zone": "https://api.weather.gov/zones/forecast/AMZ158",
                "periods": [_period("SW wind 10 to 15 kt. Seas 2 to 3 ft.")],
            },
        )

    async with BoundedHTTPClient(transport=httpx.MockTransport(handler)) as client:
        result = await fetch_marine_zone_conditions(client, zone="AMZ158")

    assert result.wind_low_kt == 10.0
    assert result.wave_high_ft == 3.0


@pytest.mark.asyncio
async def test_fetch_marine_zone_conditions_unexpected_shape_is_a_provider_error() -> (
    None
):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"@context": {}, "unexpected": True})

    async with BoundedHTTPClient(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(ProviderParseError):
            await fetch_marine_zone_conditions(client, zone="AMZ158")


@pytest.mark.asyncio
async def test_fetch_gridpoint_wind_parses_json_ld_shape() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/points/34.21,-77.8":
            return httpx.Response(
                200,
                json={
                    "forecast": "https://api.weather.gov/gridpoints/ILM/1,1/forecast"
                },
            )
        return httpx.Response(
            200, json={"periods": [_gridpoint_period("10 mph", "SW")]}
        )

    async with BoundedHTTPClient(transport=httpx.MockTransport(handler)) as client:
        result = await fetch_gridpoint_wind(client, 34.21, -77.8)

    assert result is not None
    assert result.wind_direction == "SW"


@pytest.mark.asyncio
async def test_fetch_gridpoint_wind_unexpected_shape_degrades_to_none() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"@context": {}})

    async with BoundedHTTPClient(transport=httpx.MockTransport(handler)) as client:
        assert await fetch_gridpoint_wind(client, 34.21, -77.8) is None


def test_parse_alerts_drops_tests_and_cancellations() -> None:
    from app.providers.nws import _parse_alerts

    def feature(**props: object) -> dict[str, object]:
        return {
            "properties": {"event": "Small Craft Advisory", "headline": "SCA", **props}
        }

    payload = {
        "features": [
            feature(
                headline="TEST Tsunami Warning issued ...", event="Tsunami Warning"
            ),
            feature(status="Test"),
            feature(status="Exercise"),
            feature(messageType="Cancel"),
            feature(status="Actual", ends="2026-11-17T18:00:00-05:00"),
        ]
    }
    alerts = _parse_alerts(payload, limit=5)
    assert [alert.event for alert in alerts] == ["Small Craft Advisory"]
    assert alerts[0].expires is not None and alerts[0].expires.hour == 18


def test_parse_alerts_limit_counts_kept_alerts_only() -> None:
    from app.providers.nws import _parse_alerts

    payload = {
        "features": [
            {"properties": {"event": "Tsunami Warning", "headline": "TEST ..."}},
            {"properties": {"event": "Gale Warning", "headline": "Gale"}},
        ]
    }
    assert [a.event for a in _parse_alerts(payload, limit=1)] == ["Gale Warning"]


def test_parse_marine_zone_days_groups_day_and_night_periods() -> None:
    from app.providers.nws import parse_marine_zone_days

    periods = [
        {
            "name": "Rest Of Today",
            "detailedForecast": "NE winds 10 to 15 kt. Seas 2 to 4 ft.",
        },
        {
            "name": "Tonight",
            "detailedForecast": "NE winds 15 to 20 kt. Seas 3 to 5 ft.",
        },
        {"name": "Wed", "detailedForecast": "N winds around 10 kt. Seas 2 ft."},
        {
            "name": "Wed Night",
            "detailedForecast": "N winds 5 to 10 kt. Seas 1 to 2 ft.",
        },
        {"name": "Thu", "detailedForecast": "Variable winds less than 5 kt."},
    ]
    days = parse_marine_zone_days(periods)
    assert [day.label for day in days] == ["Rest Of Today", "Wed", "Thu"]
    today, wed, thu = days
    assert (today.wind_low_kt, today.wind_high_kt, today.wave_high_ft) == (10, 20, 5)
    assert (wed.wind_low_kt, wed.wind_high_kt, wed.wave_low_ft, wed.wave_high_ft) == (
        5,
        10,
        1,
        2,
    )
    assert wed.wind_direction == "N"
    assert thu.wave_low_ft is None  # never guessed when the text doesn't say


def test_parse_marine_zone_days_when_forecast_starts_at_night() -> None:
    from app.providers.nws import parse_marine_zone_days

    periods = [
        {"name": "Tonight", "detailedForecast": "S winds 10 kt. Seas 2 ft."},
        {"name": "Wed", "detailedForecast": "S winds 15 kt. Seas 3 ft."},
    ]
    assert [day.label for day in parse_marine_zone_days(periods)] == ["Tonight", "Wed"]


def test_parse_marine_zone_days_keeps_a_combined_day_and_night_period() -> None:
    """Further out the NWS rolls a day into one period ("Wed and Wed
    Night"): it's its own day, not Tuesday's night, or every later day
    lands a date early."""
    from app.providers.nws import parse_marine_zone_days

    periods = [
        {"name": "Today", "detailedForecast": "S winds 30 to 35 kt. Seas 5 to 7 ft."},
        {"name": "Tonight", "detailedForecast": "W winds 25 to 30 kt. Seas 5 to 7 ft."},
        {"name": "Tue", "detailedForecast": "W winds 20 to 25 kt. Seas 3 to 5 ft."},
        {
            "name": "Tue Night",
            "detailedForecast": "W winds 10 to 15 kt. Seas 2 to 3 ft.",
        },
        {
            "name": "Wed and Wed Night",
            "detailedForecast": "NW winds 15 to 20 kt. Seas 2 to 3 ft.",
        },
        {"name": "Thu", "detailedForecast": "SE winds 5 to 10 kt. Seas around 2 ft."},
    ]
    days = parse_marine_zone_days(periods)
    assert [day.label for day in days] == ["Today", "Tue", "Wed", "Thu"]
    assert (days[1].wind_low_kt, days[1].wind_high_kt) == (10, 25)
    assert (days[2].wind_low_kt, days[2].wind_high_kt) == (15, 20)


def test_pick_marine_zone_prefers_the_open_coast_nearshore_zone() -> None:
    from app.providers.nws import pick_marine_zone

    # A zone containing the point wins (unless it's an offshore zone).
    assert (
        pick_marine_zone({"ANZ452": ("Coastal waters from Little Egg Inlet ...", 0.0)})
        == "ANZ452"
    )
    # A beach point off the water: nearshore coast beats a bay, and both
    # beat the 20-60 nm zone, even if those are closer.
    assert (
        pick_marine_zone(
            {
                "GMZ830": ("Tampa Bay waters", 2.0),
                "GMZ870": (
                    "Waters from Tarpon Springs to Suwannee River 20 to 60 NM",
                    2.0,
                ),
                "GMZ853": (
                    "Coastal waters from Englewood to Tarpon Springs FL out 20 NM",
                    5.0,
                ),
            }
        )
        == "GMZ853"
    )
    assert pick_marine_zone({}) is None


@pytest.mark.asyncio
async def test_find_marine_zone_probes_around_a_point_on_land() -> None:
    from app.providers.nws import find_marine_zone

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/forecast"):
            return httpx.Response(200, json={"periods": [{"name": "Tonight"}]})
        lat = float(str(request.url.params["point"]).split(",")[0])
        if lat > 39.0:  # only points north of the spot are over water
            return httpx.Response(
                200,
                json={
                    "features": [
                        {"properties": {"id": "ANZ452", "name": "Coastal waters"}}
                    ]
                },
            )
        return httpx.Response(200, json={"features": []})

    async with BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    ) as client:
        assert await find_marine_zone(client, 38.99, -74.8) == "ANZ452"


def test_marine_ranges_follow_changes_later_in_a_period() -> None:
    """NWS text often changes mid-period; the range has to cover it.
    Gusts and "occasionally to" sets aren't the sustained range."""
    from app.providers.nws import parse_marine_zone_conditions

    def period(text: str) -> dict[str, str]:
        return {"name": "Tonight", "detailedForecast": text}

    rising = parse_marine_zone_conditions(
        [
            period(
                "Northeast winds 20 to 25 knots, increasing to 25 to 30 knots in "
                "the afternoon. Occasional gusts to Gale Force. Seas 7 to 9 feet, "
                "occasionally to 11 feet, building to 8 to 11 feet, occasionally "
                "to 14 feet in the afternoon. Wave Detail: East 9 feet at 9 seconds."
            )
        ]
    )
    assert (rising.wind_low_kt, rising.wind_high_kt) == (20, 30)
    assert (rising.wave_low_ft, rising.wave_high_ft) == (7, 11)

    gusty = parse_marine_zone_conditions(
        [
            period(
                "NE winds 15 to 20 kt with gusts up to 25 kt. Seas 1 foot or less, "
                "then around 2 ft after midnight. Wave Detail: SE 1 foot at 9 seconds."
            )
        ]
    )
    assert (gusty.wind_low_kt, gusty.wind_high_kt) == (15, 20)
    assert (gusty.wave_low_ft, gusty.wave_high_ft) == (1, 2)


# --- Coastal Waters Forecast text fallback (Alaska zones) -------------------

_CWF_SAMPLE = """000
FZAK52 PAFC 280007
CWFAER

Coastal Waters Forecast for Southcentral Alaska
National Weather Service Anchorage AK
307 PM AKST Fri Nov 27 2026

PKZ714-281200-
Resurrection Bay-
307 PM AKST Fri Nov 27 2026

.TONIGHT...Variable wind 10 kt becoming N after midnight. Seas 2
ft.
.SAT...N wind 10 kt. Seas 2 ft.
.SAT NIGHT...N wind 15 kt. Seas 3 ft.
.SUN AND SUN NIGHT...NE wind 20 kt. Seas 4 ft.

$$

PKZ740>742-
281200-
Cook Inlet-
307 PM AKST Fri Nov 27 2026

.TONIGHT...SW wind 20 kt. Seas 5 ft.
.SAT...W wind 10 kt. Seas 3 ft.

$$
"""


def test_cwf_periods_for_a_single_zone() -> None:
    from app.providers.nws import parse_cwf_zone_periods

    periods = parse_cwf_zone_periods(_CWF_SAMPLE, "PKZ714")
    assert [p["name"] for p in periods] == ["Tonight", "Sat", "Sat Night", "Sun"]
    # Wrapped lines are joined.
    assert periods[0]["detailedForecast"] == (
        "Variable wind 10 kt becoming N after midnight. Seas 2 ft."
    )


def test_cwf_periods_for_a_zone_inside_a_range_header() -> None:
    from app.providers.nws import parse_cwf_zone_periods, parse_marine_zone_conditions

    periods = parse_cwf_zone_periods(_CWF_SAMPLE, "PKZ741")
    conditions = parse_marine_zone_conditions(periods)
    # Issued for tonight: Saturday's lighter wind is tomorrow's card.
    assert conditions.wind_direction == "SW"
    assert (conditions.wind_low_kt, conditions.wind_high_kt) == (20.0, 20.0)
    assert (conditions.wave_low_ft, conditions.wave_high_ft) == (5.0, 5.0)


def test_cwf_has_nothing_for_an_unlisted_zone() -> None:
    from app.providers.nws import parse_cwf_zone_periods

    assert parse_cwf_zone_periods(_CWF_SAMPLE, "PKZ999") == []


def test_cwf_spreads_a_through_period_over_each_day() -> None:
    """Valdez's bulletin: ".WED THROUGH FRI...NE wind 10 kt" is three days,
    and "less than 10 kt" is calm up to 10, not a steady 10."""
    from app.providers.nws import parse_cwf_zone_periods, parse_marine_zone_days

    text = (
        "PKZ720-080145-\nPort of Valdez-\n334 AM AKST Mon Dec 7 2026\n\n"
        ".TODAY...Variable wind less than 10 kt. Seas 2 ft.\n"
        ".TONIGHT...Variable wind less than 10 kt. Seas 2 ft.\n"
        ".TUE...Variable wind less than 10 kt. Seas 2 ft.\n"
        ".WED THROUGH FRI...NE wind 10 kt. Seas 2 ft.\n\n$$\n"
    )
    periods = parse_cwf_zone_periods(text, "PKZ720")
    assert [p["name"] for p in periods] == [
        "Today",
        "Tonight",
        "Tue",
        "Wed",
        "Thu",
        "Fri",
    ]
    days = parse_marine_zone_days(periods)
    assert [d.label for d in days] == ["Today", "Tue", "Wed", "Thu", "Fri"]
    assert (days[0].wind_low_kt, days[0].wind_high_kt) == (0, 10)
    assert (days[4].wind_low_kt, days[4].wind_high_kt) == (10, 10)


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Variable winds less than 5 kt.", (0, 5)),
        ("Winds 5 kt or less.", (0, 5)),
        ("NE winds 20 to 25 kt, increasing to 25 to 30 kt.", (20, 30)),
        ("S winds 10 kt with gusts up to 20 kt.", (10, 10)),
    ],
)
def test_wind_range_reads_light_wind_as_calm_up_to_the_speed(
    text: str, expected: tuple[float, float]
) -> None:
    from app.providers.nws import _wind_range

    assert _wind_range(text) == expected


def test_cwf_issuers_look_in_the_likeliest_bulletin_first() -> None:
    from app.providers.nws import _cwf_issuers

    assert _cwf_issuers("PKZ642")[0] == "AEG"  # Sitka's outer coast
    assert _cwf_issuers("PKZ031")[:2] == ("AJK", "YAK")  # Juneau inside waters
    assert _cwf_issuers("PKZ740")[0] == "AER"  # Cook Inlet
    assert set(_cwf_issuers("PKZ740")) == {"AER", "ALU", "AJK", "AEG", "YAK"}
    assert _cwf_issuers("ANZ250") == ()


@pytest.mark.asyncio
async def test_find_point_state_reads_the_county() -> None:
    """The county decides the state, not the nearest tide station."""
    from app.providers.nws import find_point_state

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["type"] == "county"
        lat = float(str(request.url.params["point"]).split(",")[0])
        if lat > 38.0:
            features = [{"properties": {"id": "DEC005", "state": "DE"}}]
        else:  # open water: no county
            features = []
        return httpx.Response(200, json={"features": features})

    async with BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    ) as client:
        assert await find_point_state(client, 38.64, -75.61) == "DE"
        assert await find_point_state(client, 35.3, -75.9) is None


@pytest.mark.asyncio
async def test_find_marine_zone_skips_a_zone_with_no_forecast() -> None:
    """Humboldt Bay's zone (PZZ415) has no forecast at all: use the
    coastal waters zone next to it."""
    from app.providers.nws import find_marine_zone

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/PZZ415/forecast"):
            return httpx.Response(404, json={})
        if request.url.path.endswith("/forecast"):
            return httpx.Response(200, json={"periods": [{"name": "Tonight"}]})
        lat = float(str(request.url.params["point"]).split(",")[0])
        features = [{"properties": {"id": "PZZ415", "name": "Humboldt Bay"}}]
        if abs(lat - 40.75) > 0.01:  # the rings reach the coastal waters
            features.append({"properties": {"id": "PZZ450", "name": "Coastal waters"}})
        return httpx.Response(200, json={"features": features})

    async with BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    ) as client:
        assert await find_marine_zone(client, 40.75, -124.2) == "PZZ450"


def test_bay_water_words_read_as_heights() -> None:
    """Gulf bay zones forecast the water in words, not feet."""
    from app.providers.nws import _sea_range

    assert _sea_range("S winds 5 to 10 knots. Bay and inland waters light chop.") == (
        1.0,
        1.0,
    )
    assert _sea_range(
        "N winds 20 to 25 knots. Bay and inland waters choppy to rough."
    ) == (
        2.0,
        5.0,
    )
    assert _sea_range("Bay and inland waters smooth.") == (0.0, 1.0)
    assert _sea_range(
        "Bay and inland waters slightly choppy to occasionally choppy."
    ) == (1.0, 3.0)
    # Feet win when given; no description at all is no range.
    assert _sea_range("Seas 4 to 6 ft. Bay waters rough.") == (4.0, 6.0)
    assert _sea_range("NE wind around 5 kt.") is None


def test_parse_hourly_wind_reads_each_hour_in_knots() -> None:
    from app.providers.nws import parse_hourly_wind

    winds = parse_hourly_wind(
        [
            {
                "startTime": "2026-12-07T06:00:00-05:00",
                "windSpeed": "10 mph",
                "windDirection": "SW",
            },
            {
                "startTime": "2026-12-07T07:00:00-05:00",
                "windSpeed": "5 to 15 mph",
                "windDirection": "",
            },
            {"startTime": "2026-12-07T08:00:00-05:00", "windSpeed": None},
        ]
    )
    assert [(w.time.hour, w.speed_kt, w.direction) for w in winds] == [
        (6, 8.7, "SW"),
        (7, 13.0, None),
    ]


def test_marine_periods_read_as_the_forecast_says_not_one_envelope() -> None:
    from app.providers.nws import parse_marine_periods

    periods = parse_marine_periods(
        [
            {
                "name": "Tonight",
                "detailedForecast": "SE winds 10 to 15 kt with gusts up to 20 kt, "
                "increasing to 20 to 25 kt. Seas 3 to 5 ft, building to 5 to 7 ft "
                "after midnight. Wave Detail: SE 4 ft at 5 seconds.",
            },
            {
                "name": "Mon",
                "detailedForecast": "S winds 30 to 35 kt. Seas 8 to 11 ft, building "
                "to 10 to 13 ft in the afternoon.",
            },
        ]
    )
    tonight, mon = periods
    assert tonight.name == "Tonight" and tonight.wind_direction == "SE"
    assert tonight.wind_start_kt == (10.0, 15.0) and tonight.wind_end_kt == (20.0, 25.0)
    assert tonight.seas_start_ft == (3.0, 5.0) and tonight.seas_end_ft == (5.0, 7.0)
    assert mon.seas_start_ft == (8.0, 11.0) and mon.seas_end_ft == (10.0, 13.0)


_LOCAL_TEXT = (
    "Malibu to Santa Monica and the San Pedro Channel, NE wind 15 to 25 kt "
    "becoming N 10 to 20 kt this afternoon. Otherwise, N wind 10 to 15 kt "
    "becoming NW 5 to 10 kt this afternoon. Seas 2 to 3 ft."
)


def test_named_area_wind_isnt_given_to_the_rest_of_the_zone() -> None:
    """A spot outside the named area reads the "Otherwise" wind, with the
    named area's stronger wind as a note."""
    result = parse_marine_zone_conditions(
        [_period(_LOCAL_TEXT, "Today")], ("Huntington Beach",)
    )
    assert (result.wind_low_kt, result.wind_high_kt) == (5, 15)
    assert result.wind_direction == "N"
    assert (result.wave_low_ft, result.wave_high_ft) == (2, 3)
    assert result.local_wind is not None
    assert result.local_wind.area == "Malibu to Santa Monica and the San Pedro Channel"
    assert result.local_wind.direction == "NE"
    assert result.local_wind.wind_kt == (10, 25)
    assert result.periods[0].wind_start_kt == (10, 15)
    assert result.periods[0].local_wind == result.local_wind
    assert result.days[0].wind_high_kt == 15


def test_spot_in_the_named_area_keeps_its_wind() -> None:
    for place in ("Santa Monica", "Malibu", "Cabrillo Beach (San Pedro)"):
        result = parse_marine_zone_conditions([_period(_LOCAL_TEXT, "Today")], (place,))
        assert (result.wind_low_kt, result.wind_high_kt) == (10, 25), place
        assert result.periods[0].wind_end_kt == (10, 20)
        assert (result.wave_low_ft, result.wave_high_ft) == (2, 3)
        assert result.local_wind is None


def test_text_without_otherwise_is_read_whole() -> None:
    result = parse_marine_zone_conditions(
        [_period("SW wind 10 to 15 kt. Seas 2 to 3 ft.", "Today")],
        ("Huntington Beach",),
    )
    assert (result.wind_low_kt, result.wind_high_kt) == (10, 15)
    assert result.local_wind is None


def test_marine_places_for_pins() -> None:
    from app.domain.assembly import _marine_places
    from app.providers.locations import ResolvedLocation

    def loc(name: str, dynamic: bool) -> ResolvedLocation:
        return ResolvedLocation(
            id="x", name=name, state="CA", lat=34.0, lng=-118.5,
            timezone="America/Los_Angeles", coops_station="", water_temp_station="",
            ndbc_stations=[], nws_zone="PZZ655", temp_region="", conditions_region="",
            temp_offset=0, is_dynamic=dynamic,
        )  # fmt: skip

    assert _marine_places(loc("Santa Monica", False)) == ("Santa Monica",)
    assert _marine_places(loc("Near Santa Monica", True)) == ("Santa Monica",)
    assert _marine_places(loc("12 mi NW of Santa Monica", True)) == ()
