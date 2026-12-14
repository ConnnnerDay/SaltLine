"""Tests for app.domain.assembly.assemble_forecast.

The core of this test file is the "every present/absent matrix"
requirement: all 2**3 = 8 combinations of (NWS marine zone, NOAA CO-OPS
water temperature, NDBC buoy) succeeding or failing, each asserting the
resulting ForecastState/Confidence/warnings/fallback behavior.

All network access goes through httpx.MockTransport via BoundedHTTPClient
— no live calls, per docs/R2_CI_BASELINE.md's no-live-provider-dependence
rule for CI.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime

import httpx
import pytest

from app.domain.assembly import ForecastConditions, assemble_forecast
from app.domain.confidence import AgedObservation, assess_confidence
from app.domain.guidance import FishingGuidance
from app.domain.models import (
    ConfidenceLevel,
    ForecastEnvelope,
    ForecastState,
    SourceState,
    SourceStatus,
)
from app.domain.scoring import ScoreVerdict
from app.infra.http_client import BoundedHTTPClient
from app.providers.locations import ResolvedLocation, load_water_temp_profiles

_NOW = datetime(2024, 7, 15, 12, 0, tzinfo=UTC)

_WRIGHTSVILLE_BEACH = ResolvedLocation(
    id="wrightsville-beach-nc",
    name="Wrightsville Beach",
    state="NC",
    lat=34.2104,
    lng=-77.7964,
    timezone="America/New_York",
    coops_station="8658163",
    water_temp_station="8658163",
    ndbc_stations=["41110", "41037"],
    nws_zone="AMZ158",
    temp_region="nc_south",
    conditions_region="atlantic_mid",
    temp_offset=0,
    is_dynamic=False,
)

_MARINE_ZONE_FORECAST = {
    "properties": {
        "periods": [{"detailedForecast": "SW wind 10 to 15 kt. Seas 2 to 3 ft."}]
    }
}
_WATER_TEMP_RESPONSE = {"data": [{"t": "2024-07-15 12:00", "v": "78.4"}]}
_NDBC_FEED = (
    "#YY  MM DD hh mm WDIR WSPD GST   WVHT   PRES\n"
    "#yr  mo dy hr mn degT m/s  m/s     m    hPa\n"
    "2024 07 15 12 00 230 8.2  10.1  1.3   1015.2\n"
)
_GRIDPOINT_POINTS = {
    "properties": {"forecast": "https://api.weather.gov/gridpoints/ILM/1,1/forecast"}
}
_GRIDPOINT_FORECAST = {
    "properties": {"periods": [{"windSpeed": "10 mph", "windDirection": "SW"}]}
}
_COOPS_WIND_RESPONSE = {"data": [{"s": "10.5", "g": "14.2", "d": "SW"}]}
_TIDE_PREDICTIONS_RESPONSE = {
    "predictions": [
        {"t": "2024-07-15 06:32", "v": "5.234", "type": "H"},
        {"t": "2024-07-15 12:48", "v": "0.512", "type": "L"},
    ]
}


def _make_client(
    *,
    nws_ok: bool,
    coops_ok: bool,
    ndbc_ok: bool,
    gridpoint_ok: bool = True,
    coops_wind_ok: bool = True,
    tides_ok: bool = True,
    red_tide: Mapping[str, object] | None = None,
    storms: Mapping[str, object] | None = None,
    storms_ok: bool = True,
    river: tuple[Mapping[str, object], str] | None = None,
    notices: Mapping[str, object] | None = None,
) -> BoundedHTTPClient:
    notices = notices if notices is not None else {"count": 0, "results": []}
    storms = storms if storms is not None else {"activeStorms": []}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "federalregister.gov" in url:
            return httpx.Response(200, json=notices)
        if "nhc.noaa.gov" in url:
            return (
                httpx.Response(200, json=storms) if storms_ok else httpx.Response(503)
            )
        if "waterservices.usgs.gov" in url and river is not None:
            latest, normals = river
            if "/nwis/stat/" in url:
                return httpx.Response(200, text=normals)
            return httpx.Response(200, json=latest)
        if "biosds582" in url:
            return httpx.Response(
                200,
                json={
                    "features": [
                        {
                            "attributes": {
                                "FULLNAME": "Matlahuayl State Marine Reserve",
                                "Type": "SMR",
                                "CCR": "Section 632 (b) (142)",
                            }
                        }
                    ]
                },
            )
        if "HABSOS" in url:
            return (
                httpx.Response(200, json=red_tide)
                if red_tide is not None
                else httpx.Response(503)
            )
        if "zones/forecast" in url:
            return (
                httpx.Response(200, json=_MARINE_ZONE_FORECAST)
                if nws_ok
                else httpx.Response(503)
            )
        if "alerts/active" in url:
            return httpx.Response(200, json={"features": []})
        if "product=wind" in url:
            return (
                httpx.Response(200, json=_COOPS_WIND_RESPONSE)
                if coops_wind_ok
                else httpx.Response(503)
            )
        if "product=predictions" in url:
            return (
                httpx.Response(200, json=_TIDE_PREDICTIONS_RESPONSE)
                if tides_ok
                else httpx.Response(503)
            )
        if "datagetter" in url:
            return (
                httpx.Response(200, json=_WATER_TEMP_RESPONSE)
                if coops_ok
                else httpx.Response(503)
            )
        if "gridpoints/ILM" in url:
            return (
                httpx.Response(200, json=_GRIDPOINT_FORECAST)
                if gridpoint_ok
                else httpx.Response(503)
            )
        if "/points/" in url:
            return (
                httpx.Response(200, json=_GRIDPOINT_POINTS)
                if gridpoint_ok
                else httpx.Response(503)
            )
        if "ndbc.noaa.gov" in url:
            return (
                httpx.Response(200, text=_NDBC_FEED) if ndbc_ok else httpx.Response(503)
            )
        raise AssertionError(f"unexpected URL: {url}")

    transport = httpx.MockTransport(handler)
    return BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    )


_WATER_TEMP_PROFILES = load_water_temp_profiles()


@pytest.mark.asyncio
@pytest.mark.parametrize("nws_ok", [True, False])
@pytest.mark.parametrize("coops_ok", [True, False])
@pytest.mark.parametrize("ndbc_ok", [True, False])
async def test_present_absent_matrix(
    nws_ok: bool, coops_ok: bool, ndbc_ok: bool
) -> None:
    # gridpoint_ok=False, coops_wind_ok=False: this test characterizes
    # only the original three fallible sources per its own docstring.
    # The wind-fallback chain (two more, conditionally-triggered
    # sources) has its own dedicated tests below.
    client = _make_client(
        nws_ok=nws_ok,
        coops_ok=coops_ok,
        ndbc_ok=ndbc_ok,
        gridpoint_ok=False,
        coops_wind_ok=False,
    )
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    wind_wave_available = nws_ok or ndbc_ok
    conditions = ForecastConditions.model_validate(envelope.conditions)

    # State: FRESH whenever wind/wave data is available from either
    # source; PARTIAL (temperature-only) when neither is.
    if wind_wave_available:
        assert envelope.state == ForecastState.FRESH
    else:
        assert envelope.state == ForecastState.PARTIAL

    # Confidence: assembly wires per-source liveness and the water-temp
    # observation's age/fallback status into assess_confidence (sprint
    # 23) — reproduce the same inputs here to verify the wiring, not to
    # re-derive assess_confidence's own point arithmetic (that's
    # test_confidence.py's job). Wrightsville Beach is curated
    # (anchor_miles=None), so no station-distance factor applies here.
    expected_sources = [
        SourceStatus(
            provider="nws:marine_zone",
            state=SourceState.OK if nws_ok else SourceState.UNAVAILABLE,
            as_of=_NOW,
        ),
        SourceStatus(
            provider="noaa_coops:water_temperature",
            state=SourceState.OK if coops_ok else SourceState.UNAVAILABLE,
            as_of=_NOW,
        ),
        SourceStatus(
            provider="ndbc:buoy",
            state=SourceState.OK if ndbc_ok else SourceState.UNAVAILABLE,
            as_of=_NOW,
        ),
        # tides_ok defaults to True in _make_client regardless of the
        # three parametrized flags — tides is fetched independently.
        SourceStatus(
            provider="noaa_coops:tides",
            state=SourceState.OK,
            as_of=_NOW,
        ),
    ]
    if not nws_ok and not ndbc_ok:
        # Both primary wind sources down — assembly attempts the wind
        # fallback chain too (coops_wind_ok=False, gridpoint_ok=False
        # here, so both fail), adding two more SourceStatuses in that
        # priority order.
        expected_sources.append(
            SourceStatus(
                provider="noaa_coops:wind",
                state=SourceState.UNAVAILABLE,
                as_of=_NOW,
            )
        )
        expected_sources.append(
            SourceStatus(
                provider="nws:gridpoint_wind",
                state=SourceState.UNAVAILABLE,
                as_of=_NOW,
            )
        )
    expected_confidence = assess_confidence(
        expected_sources,
        now=_NOW,
        observations=[
            AgedObservation(
                "noaa_coops:water_temperature", conditions.water_temperature
            )
        ],
    )
    assert envelope.confidence.level == expected_confidence.level
    assert envelope.confidence.reasons == expected_confidence.reasons

    # Water temperature always resolves — live if CO-OPS succeeded,
    # otherwise a labeled fallback. Never silently missing.
    assert conditions.water_temperature is not None
    assert conditions.water_temperature.is_fallback is (not coops_ok)
    if not coops_ok:
        assert conditions.water_temperature.fallback_reason is not None
        assert any(w.code == "fallback:water_temperature" for w in envelope.warnings)

    # Per-source status reflects exactly what happened.
    by_provider = {s.provider: s for s in envelope.sources}
    assert by_provider["nws:marine_zone"].state == (
        SourceState.OK if nws_ok else SourceState.UNAVAILABLE
    )
    assert by_provider["noaa_coops:water_temperature"].state == (
        SourceState.OK if coops_ok else SourceState.UNAVAILABLE
    )
    assert by_provider["ndbc:buoy"].state == (
        SourceState.OK if ndbc_ok else SourceState.UNAVAILABLE
    )
    assert by_provider["noaa_coops:tides"].state == SourceState.OK

    # Tides is independent of the three parametrized sources — always
    # present here, since _make_client's tides_ok defaults to True.
    assert envelope.tides is not None
    assert envelope.tides["station_id"] == "8658163"
    assert len(envelope.tides["predictions"]) == 2

    # Data presence matches source outcome, per-field.
    assert (conditions.marine_zone_wind is not None) == nws_ok
    assert (conditions.marine_zone_wave is not None) == nws_ok
    assert (conditions.buoy is not None) == ndbc_ok

    if not nws_ok:
        assert any(
            w.code == "source_unavailable:nws_marine_zone" for w in envelope.warnings
        )
    if not ndbc_ok:
        assert any(w.code == "source_unavailable:ndbc_buoy" for w in envelope.warnings)

    # Score: present whenever wind/wave data is available from either
    # source (matching FRESH above); UNKNOWN-verdict/None-score only in
    # the PARTIAL (temperature-only) case.
    if wind_wave_available:
        assert conditions.score.score is not None
    else:
        assert conditions.score.score is None
        assert conditions.score.verdict == ScoreVerdict.UNKNOWN

    # Reconciled wind/wave range (added post-sprint-32): present exactly
    # when score is, since score_conditions was given this same range.
    assert (conditions.wind_range_kt is not None) == wind_wave_available
    assert (conditions.wave_range_ft is not None) == wind_wave_available


@pytest.mark.asyncio
async def test_astronomy_always_present_regardless_of_other_sources() -> None:
    client = _make_client(nws_ok=False, coops_ok=False, ndbc_ok=False)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.sun_times.sunrise < conditions.sun_times.sunset
    assert conditions.solunar.moon_phase is not None


@pytest.mark.asyncio
async def test_location_domain_fields_mapped_correctly() -> None:
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert envelope.location.id == "wrightsville-beach-nc"
    assert envelope.location.label == "Wrightsville Beach"
    assert envelope.location.marine_zone == "AMZ158"
    assert "8658163" in envelope.location.station_ids
    assert "41110" in envelope.location.station_ids
    assert "41037" in envelope.location.station_ids


@pytest.mark.asyncio
async def test_tides_hourly_outlook_and_recommendations_populated() -> None:
    """`tides` (sprint 34's backend half), `hourly_outlook`
    (`app.domain.timing`) and `recommendations` (sprint 35's
    `app.domain.guidance`) are all populated.
    """
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert envelope.tides is not None
    assert envelope.hourly_outlook is not None
    assert len(envelope.hourly_outlook["hours"]) == 24
    guidance = FishingGuidance.model_validate(envelope.recommendations)
    assert guidance.basis.month == 7
    assert guidance.basis.region == _WRIGHTSVILLE_BEACH.conditions_region
    assert guidance.species, "a July Wrightsville forecast should have picks"
    assert all(pick.reasons for pick in guidance.species)


@pytest.mark.asyncio
async def test_tides_request_uses_local_date_window() -> None:
    """_NOW is 2024-07-15 12:00 UTC; Wrightsville Beach is
    America/New_York (EDT, UTC-4 in July), so local "today" is still
    2024-07-15 -- begin_date/end_date should reflect the *location's*
    local date, not a naive UTC one that could be off by a day for
    other timezones.
    """
    seen_url = {"value": ""}

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "product=predictions" in url:
            seen_url["value"] = url
            return httpx.Response(200, json=_TIDE_PREDICTIONS_RESPONSE)
        if "zones/forecast" in url:
            return httpx.Response(200, json=_MARINE_ZONE_FORECAST)
        if "alerts/active" in url:
            return httpx.Response(200, json={"features": []})
        if "datagetter" in url:
            return httpx.Response(200, json=_WATER_TEMP_RESPONSE)
        if "ndbc.noaa.gov" in url:
            return httpx.Response(200, text=_NDBC_FEED)
        raise AssertionError(f"unexpected URL: {url}")

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    # Asked in UTC, a day either side of the local days (Jul 15-19), so
    # the spot's own clock, not the station's catalog offset, sets the
    # times; the extra hours are trimmed after.
    assert "begin_date=20240714" in seen_url["value"]
    assert "end_date=20240720" in seen_url["value"]
    assert "time_zone=gmt" in seen_url["value"]
    assert "station=8658163" in seen_url["value"]


@pytest.mark.asyncio
async def test_tides_unavailable_degrades_to_none_with_warning() -> None:
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True, tides_ok=False)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert envelope.tides is None
    by_provider = {s.provider: s for s in envelope.sources}
    assert by_provider["noaa_coops:tides"].state == SourceState.UNAVAILABLE
    assert any(
        w.code == "source_unavailable:noaa_coops_tides" for w in envelope.warnings
    )
    # Everything else still resolves fine -- one source failing doesn't
    # blank the forecast.
    assert envelope.state == ForecastState.FRESH


@pytest.mark.asyncio
async def test_no_stations_assigned_treated_as_unavailable_not_a_crash() -> None:
    location = _WRIGHTSVILLE_BEACH.model_copy(
        update={
            "nws_zone": "",
            "ndbc_stations": [],
            "water_temp_station": "",
            "coops_station": "",
        }
    )

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "alerts/active" in url:
            return httpx.Response(200, json={"features": []})
        # Wind is unavailable from both primary sources (no zone, no
        # buoy). CO-OPS wind is skipped entirely (no water_temp_station
        # to query), so only the gridpoint-wind fallback reaches the
        # network — also fails here, so this stays a total-degradation
        # scenario.
        assert "/points/" in url
        return httpx.Response(503)

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        envelope = await assemble_forecast(
            location, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert envelope.state == ForecastState.PARTIAL
    assert envelope.confidence.level == ConfidenceLevel.LOW
    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.water_temperature.is_fallback is True
    assert conditions.score.verdict == ScoreVerdict.UNKNOWN
    by_provider = {s.provider: s for s in envelope.sources}
    assert by_provider["noaa_coops:wind"].state == SourceState.UNAVAILABLE
    assert by_provider["nws:gridpoint_wind"].state == SourceState.UNAVAILABLE
    assert by_provider["noaa_coops:tides"].state == SourceState.UNAVAILABLE
    assert envelope.tides is None


@pytest.mark.asyncio
async def test_score_prefers_marine_zone_range_over_buoy_when_both_present() -> None:
    """`_MARINE_ZONE_FORECAST` says "10 to 15 kt"/"2 to 3 ft"; `_NDBC_FEED`
    reports a single live wind/wave reading. Both present — the score's
    wind/wave factor descriptions should reflect the marine-zone range,
    not the buoy's single value degenerated to a range.
    """
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    conditions = ForecastConditions.model_validate(envelope.conditions)
    descriptions = " ".join(f.description for f in conditions.score.factors)
    assert "up to 15 kt" in descriptions
    assert "up to 3 ft" in descriptions
    # The reconciled range exposed on ForecastConditions matches exactly
    # what score_conditions was given -- the marine-zone range, not the
    # buoy's degenerate one.
    assert conditions.wind_range_kt == (10.0, 15.0)
    assert conditions.wave_range_ft == (2.0, 3.0)
    assert conditions.wind_direction == "SW"


@pytest.mark.asyncio
async def test_score_falls_back_to_buoy_range_when_marine_zone_unavailable() -> None:
    """`_NDBC_FEED`'s single reading (8.2 m/s wind, 1.3 m wave) becomes a
    degenerate zero-width range once NWS's marine-zone range is
    unavailable.
    """
    client = _make_client(nws_ok=False, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.buoy is not None
    assert conditions.buoy.wind_speed is not None
    assert conditions.buoy.wave_height is not None
    # A single buoy reading is a zero-width range: labeled once ("16 kt"),
    # never "16-16 kt"; wind rounds to whole knots, waves to half feet.
    wind_value = f"{round(conditions.buoy.wind_speed.value):g}"
    wave_value = f"{round(conditions.buoy.wave_height.value * 2) / 2:g}"
    descriptions = " ".join(f.description for f in conditions.score.factors)
    assert f"({wind_value} kt)" in descriptions
    assert f"({wave_value} ft)" in descriptions
    # The reconciled range exposed on ForecastConditions is the same
    # degenerate zero-width range score_conditions was given.
    assert conditions.wind_range_kt == (
        conditions.buoy.wind_speed.value,
        conditions.buoy.wind_speed.value,
    )
    assert conditions.wave_range_ft == (
        conditions.buoy.wave_height.value,
        conditions.buoy.wave_height.value,
    )


@pytest.mark.asyncio
async def test_score_wind_direction_prefers_marine_zone_over_buoy() -> None:
    """NWS's text says "W wind" (a recognized east-coast offshore
    direction); the buoy reports 000 degrees ("N", not in either
    east-coast direction set — no bonus/penalty). If assembly used the
    buoy's direction instead of NWS's, the offshore bonus would be
    missing.
    """
    marine_zone_w_wind = {
        "properties": {
            "periods": [{"detailedForecast": "W wind 10 to 15 kt. Seas 2 to 3 ft."}]
        }
    }
    ndbc_n_wind = (
        "#YY  MM DD hh mm WDIR WSPD GST   WVHT   PRES\n"
        "#yr  mo dy hr mn degT m/s  m/s     m    hPa\n"
        "2024 07 15 12 00 000 8.2  10.1  1.3   1015.2\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "zones/forecast" in url:
            return httpx.Response(200, json=marine_zone_w_wind)
        if "alerts/active" in url:
            return httpx.Response(200, json={"features": []})
        if "product=predictions" in url:
            return httpx.Response(200, json=_TIDE_PREDICTIONS_RESPONSE)
        if "datagetter" in url:
            return httpx.Response(200, json=_WATER_TEMP_RESPONSE)
        if "ndbc.noaa.gov" in url:
            return httpx.Response(200, text=ndbc_n_wind)
        raise AssertionError(f"unexpected URL: {url}")

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert any(
        "Clean offshore wind (W)" in f.description for f in conditions.score.factors
    )
    assert conditions.wind_direction == "W"


@pytest.mark.asyncio
async def test_dynamic_location_anchor_distance_degrades_confidence() -> None:
    """A curated location's `anchor_miles` is always `None` (no distance
    factor — see the present/absent matrix test). A dynamic location
    with a real `anchor_miles` should feed a `StationDistance` into
    `assess_confidence`, producing a `distant_station:location:anchor`
    reason and dropping confidence below what the same source liveness
    would otherwise produce (all three sources live would otherwise be
    HIGH — see the present/absent matrix test's case 1).
    """
    dynamic_location = _WRIGHTSVILLE_BEACH.model_copy(
        update={"id": "pt_34.200_-77.800", "is_dynamic": True, "anchor_miles": 60.0}
    )
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            dynamic_location, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert "distant_station:location:anchor" in envelope.confidence.reasons
    assert envelope.confidence.level != ConfidenceLevel.HIGH


@pytest.mark.asyncio
async def test_gridpoint_wind_rescues_forecast_state_when_both_primary_sources_down() -> (
    None
):
    """Both the marine-zone forecast and the NDBC buoy are unavailable —
    without the gridpoint-wind fallback this would be PARTIAL (see the
    present/absent matrix's all-three-down case). CO-OPS wind is also
    unavailable here (`coops_wind_ok=False`), isolating gridpoint's own
    behavior — the chain's own priority order is covered by
    `test_coops_wind_tried_before_gridpoint_wind` below. With
    `_GRIDPOINT_FORECAST` (10 mph / SW) available, the forecast recovers
    to FRESH. The go/no-go *score* stays UNKNOWN even so: the gridpoint
    forecast is land-only and never has wave data, and
    `score_conditions` needs both wind and wave to produce a number
    (sprint 22's contract, unchanged here) — gridpoint wind improves
    `ForecastState` and per-source confidence, but can't single-handedly
    rescue the score without a wave source too.
    """
    client = _make_client(
        nws_ok=False,
        coops_ok=True,
        ndbc_ok=False,
        gridpoint_ok=True,
        coops_wind_ok=False,
    )
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert envelope.state == ForecastState.FRESH
    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.gridpoint_wind is not None
    assert conditions.gridpoint_wind.wind_direction == "SW"
    assert conditions.score.score is None
    # wind_range_kt is rescued by the gridpoint fallback (state is
    # FRESH), but wave_range_ft stays None -- gridpoint wind is land-
    # only and never has wave data, matching why the score above stays
    # UNKNOWN despite a populated wind range.
    assert conditions.wind_range_kt is not None
    assert conditions.wave_range_ft is None
    assert conditions.wind_direction == "SW"
    assert conditions.score.verdict == ScoreVerdict.UNKNOWN
    by_provider = {s.provider: s for s in envelope.sources}
    assert by_provider["nws:gridpoint_wind"].state == SourceState.OK
    assert any(w.code == "fallback:gridpoint_wind" for w in envelope.warnings)


@pytest.mark.asyncio
async def test_wind_fallback_chain_not_fetched_when_marine_zone_available() -> None:
    """Marine-zone wind is available, so neither CO-OPS wind nor the
    gridpoint fallback should ever be attempted — proven by using a
    client that raises on any `product=wind` or `/points/` request
    rather than by absence-of-evidence.
    """

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "zones/forecast" in url:
            return httpx.Response(200, json=_MARINE_ZONE_FORECAST)
        if "alerts/active" in url:
            return httpx.Response(200, json={"features": []})
        if "product=wind" in url or "/points/" in url:
            raise AssertionError(f"wind fallback chain should not be called: {url}")
        if "product=predictions" in url:
            return httpx.Response(200, json=_TIDE_PREDICTIONS_RESPONSE)
        if "datagetter" in url:
            return httpx.Response(200, json=_WATER_TEMP_RESPONSE)
        if "ndbc.noaa.gov" in url:
            return httpx.Response(200, text=_NDBC_FEED)
        raise AssertionError(f"unexpected URL: {url}")

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.coops_wind is None
    assert conditions.gridpoint_wind is None
    assert all(
        s.provider not in ("noaa_coops:wind", "nws:gridpoint_wind")
        for s in envelope.sources
    )


@pytest.mark.asyncio
async def test_coops_wind_rescues_forecast_when_both_primary_sources_down() -> None:
    """Both the marine-zone forecast and the NDBC buoy are unavailable,
    but CO-OPS wind (`_COOPS_WIND_RESPONSE`, 10.5-14.2 kt / SW) is —
    the forecast should recover using it, without ever reaching the
    gridpoint fallback (proven the same way as the marine-zone case:
    a client that raises on any `/points/` request).
    """

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "zones/forecast" in url:
            return httpx.Response(503)
        if "alerts/active" in url:
            return httpx.Response(200, json={"features": []})
        if "product=wind" in url:
            return httpx.Response(200, json=_COOPS_WIND_RESPONSE)
        if "product=predictions" in url:
            return httpx.Response(200, json=_TIDE_PREDICTIONS_RESPONSE)
        if "/points/" in url:
            raise AssertionError(f"gridpoint fallback should not be called: {url}")
        if "datagetter" in url:
            return httpx.Response(200, json=_WATER_TEMP_RESPONSE)
        if "ndbc.noaa.gov" in url:
            return httpx.Response(503)
        raise AssertionError(f"unexpected URL: {url}")

    transport = httpx.MockTransport(handler)
    async with BoundedHTTPClient(
        transport=transport, max_retries=0, backoff_base_seconds=0.0
    ) as client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert envelope.state == ForecastState.FRESH
    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.coops_wind is not None
    assert conditions.coops_wind.wind_direction == "SW"
    assert conditions.gridpoint_wind is None
    by_provider = {s.provider: s for s in envelope.sources}
    assert by_provider["noaa_coops:wind"].state == SourceState.OK
    assert "nws:gridpoint_wind" not in by_provider
    assert any(w.code == "fallback:coops_wind" for w in envelope.warnings)


@pytest.mark.asyncio
async def test_guidance_failure_never_costs_the_forecast(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Sprint 35's guidance is enrichment: if it raises, the envelope
    still comes back (recommendations None) instead of a 500."""
    from app.domain import assembly

    def boom(**_: object) -> None:
        raise RuntimeError("guidance bug")

    monkeypatch.setattr(assembly, "build_fishing_guidance", boom)
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert envelope.recommendations is None
    assert envelope.conditions is not None


@pytest.mark.asyncio
async def test_unexpected_provider_exception_degrades_that_source_not_the_forecast(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A parser bug (any non-ProviderError exception) in one source marks
    that source unavailable instead of 500ing the whole forecast -- the
    failure mode a live NWS JSON-LD response hit in production."""
    from app.domain import assembly

    async def broken(*_: object, **__: object) -> None:
        raise KeyError("properties")

    monkeypatch.setattr(assembly, "fetch_marine_zone_conditions", broken)
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    marine = next(s for s in envelope.sources if s.provider == "nws:marine_zone")
    assert marine.state is SourceState.UNAVAILABLE
    assert envelope.conditions is not None


@pytest.mark.asyncio
async def test_buoy_falls_back_to_the_next_listed_station(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A decommissioned first buoy (NDBC 404) no longer blanks the
    wave/wind readings: the next listed buoy is used instead."""
    from app.domain import assembly
    from app.infra.http_client import ProviderHTTPStatusError

    real_fetch = assembly.fetch_buoy_observation
    tried: list[str] = []

    async def first_one_gone(
        client: BoundedHTTPClient, station_id: str, now: object = None
    ) -> object:
        tried.append(station_id)
        if station_id == _WRIGHTSVILLE_BEACH.ndbc_stations[0]:
            raise ProviderHTTPStatusError("404", status_code=404)
        return await real_fetch(client, station_id)

    monkeypatch.setattr(assembly, "fetch_buoy_observation", first_one_gone)
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    assert tried == _WRIGHTSVILLE_BEACH.ndbc_stations[:2]
    buoy = next(s for s in envelope.sources if s.provider == "ndbc:buoy")
    assert buoy.state is SourceState.OK
    # The readings are credited to the buoy that reported, not the dead one.
    assert envelope.conditions is not None
    assert str(_WRIGHTSVILLE_BEACH.ndbc_stations[1]) in str(envelope.conditions)
    assert str(_WRIGHTSVILLE_BEACH.ndbc_stations[0]) not in str(envelope.conditions)


@pytest.mark.asyncio
async def test_buoy_unavailable_only_when_every_listed_station_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.domain import assembly
    from app.infra.http_client import ProviderHTTPStatusError

    async def all_gone(
        client: BoundedHTTPClient, station_id: str, now: object = None
    ) -> object:
        raise ProviderHTTPStatusError(f"{station_id} 404", status_code=404)

    monkeypatch.setattr(assembly, "fetch_buoy_observation", all_gone)
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    buoy = next(s for s in envelope.sources if s.provider == "ndbc:buoy")
    assert buoy.state is SourceState.UNAVAILABLE
    assert buoy.detail == f"{_WRIGHTSVILLE_BEACH.ndbc_stations[0]} 404"


async def test_outlook_today_matches_the_headline() -> None:
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )
    conditions = envelope.conditions
    assert conditions is not None
    assert conditions["days"], "the fixture's marine forecast yields at least one day"
    today = conditions["days"][0]
    assert today["score"] == conditions["score"]["score"]
    assert today["verdict"] == conditions["score"]["verdict"]
    assert today["wind_range_kt"] == conditions["wind_range_kt"]


@pytest.mark.asyncio
async def test_fallback_water_temp_uses_the_spots_local_month() -> None:
    """Without a live reading, the monthly normal is for the spot's local
    month: 9 PM Eastern on Nov 30 is already December in UTC."""
    from datetime import UTC, datetime

    from app.domain.assembly import monthly_water_temps_for_region

    location = _WRIGHTSVILLE_BEACH.model_copy(update={"water_temp_station": ""})

    def handler(request: httpx.Request) -> httpx.Response:
        if "alerts/active" in str(request.url):
            return httpx.Response(200, json={"features": []})
        return httpx.Response(503)

    now = datetime(2026, 12, 1, 2, 0, tzinfo=UTC)  # Nov 30, 9 PM in NC
    async with BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    ) as client:
        envelope = await assemble_forecast(
            location, client, _WATER_TEMP_PROFILES, now=now
        )

    normals = monthly_water_temps_for_region(
        location.temp_region, location.temp_offset, _WATER_TEMP_PROFILES
    )
    assert normals[11] != normals[12]
    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.water_temperature.value == normals[11]


@pytest.mark.asyncio
async def test_buoy_water_temp_used_when_the_tide_station_has_none() -> None:
    """A live buoy water temperature beats the monthly average."""
    buoy = (
        "#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP\n"
        "#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC\n"
        f"{_NOW:%Y %m %d %H %M}  MM   MM   MM   1.0     9   6.7  88     MM    MM  20.0\n"
    )

    def handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        if "alerts/active" in url:
            return httpx.Response(200, json={"features": []})
        if "ndbc.noaa.gov" in url:
            return httpx.Response(200, text=buoy)
        return httpx.Response(503)

    async with BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    ) as client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )

    conditions = ForecastConditions.model_validate(envelope.conditions)
    assert conditions.water_temperature.is_fallback is False
    assert conditions.water_temperature.value == 68.0
    assert conditions.water_temperature.provider == "ndbc"


_SARASOTA = _WRIGHTSVILLE_BEACH.model_copy(
    update={
        "id": "sarasota-fl",
        "name": "Sarasota",
        "state": "FL",
        "lat": 27.3364,
        "lng": -82.5307,
        "conditions_region": "gulf",
        "season_zone": "southwest_florida",
    }
)


def _red_tide_payload(category: str) -> dict[str, object]:
    sampled = int(datetime(2024, 7, 12, 15, tzinfo=UTC).timestamp() * 1000)
    return {
        "features": [
            {
                "attributes": {
                    "DESCRIPTION": "Siesta Key Beach",
                    "LATITUDE": 27.27,
                    "LONGITUDE": -82.55,
                    "SAMPLE_DATE": sampled,
                    "CATEGORY": category,
                    "CELLCOUNT": 250000.0,
                }
            }
        ]
    }


@pytest.mark.asyncio
async def test_red_tide_near_a_florida_spot_is_an_alert_that_costs_points() -> None:
    async def score_with(category: str) -> tuple[ForecastEnvelope, int]:
        client = _make_client(
            nws_ok=True,
            coops_ok=True,
            ndbc_ok=True,
            red_tide=_red_tide_payload(category),
        )
        async with client:
            envelope = await assemble_forecast(
                _SARASOTA, client, _WATER_TEMP_PROFILES, now=_NOW
            )
        assert envelope.conditions is not None
        return envelope, envelope.conditions["score"]["score"]

    bloom, bloom_score = await score_with("medium")
    clear, clear_score = await score_with("not observed")

    assert bloom.conditions is not None
    alert = bloom.conditions["alerts"][0]
    assert alert["event"] == "Red tide (medium)"
    assert alert["severity"] == "Severe"
    assert "Siesta Key Beach" in alert["headline"]
    assert bloom_score < clear_score
    assert any(
        "red tide" in factor["description"].lower()
        for factor in bloom.conditions["score"]["factors"]
    )
    assert clear.conditions is not None
    assert not any(
        a["event"].startswith("Red tide") for a in clear.conditions["alerts"]
    )
    status = {s.provider: s.state.value for s in clear.sources}
    assert status["noaa_habsos:red_tide"] == "ok"


@pytest.mark.asyncio
async def test_red_tide_source_down_degrades_quietly() -> None:
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True, red_tide=None)
    async with client:
        envelope = await assemble_forecast(
            _SARASOTA, client, _WATER_TEMP_PROFILES, now=_NOW
        )
    status = {s.provider: s.state.value for s in envelope.sources}
    assert status["noaa_habsos:red_tide"] == "unavailable"
    assert envelope.conditions is not None  # the forecast itself is fine


@pytest.mark.asyncio
async def test_red_tide_is_not_fetched_outside_its_states() -> None:
    # The handler would answer 503; it must never be asked.
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _WRIGHTSVILLE_BEACH, client, _WATER_TEMP_PROFILES, now=_NOW
        )
    assert "noaa_habsos:red_tide" not in {s.provider for s in envelope.sources}


@pytest.mark.asyncio
async def test_a_broken_regional_source_never_costs_the_forecast(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def boom(*args: object, **kwargs: object) -> None:
        raise TypeError("unexpected shape")

    monkeypatch.setattr("app.domain.assembly.fetch_red_tide", boom)
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            _SARASOTA, client, _WATER_TEMP_PROFILES, now=_NOW
        )
    status = {s.provider: s.state.value for s in envelope.sources}
    assert status["noaa_habsos:red_tide"] == "unavailable"
    assert envelope.state is ForecastState.FRESH


@pytest.mark.asyncio
async def test_california_spots_name_the_marine_reserves_without_scoring_them() -> None:
    la_jolla = _WRIGHTSVILLE_BEACH.model_copy(
        update={
            "id": "la-jolla-ca",
            "name": "La Jolla",
            "state": "CA",
            "lat": 32.85,
            "lng": -117.27,
            "timezone": "America/Los_Angeles",
            "conditions_region": "pacific_south",
            "season_zone": "san_diego",
        }
    )
    client = _make_client(nws_ok=True, coops_ok=True, ndbc_ok=True)
    async with client:
        envelope = await assemble_forecast(
            la_jolla, client, _WATER_TEMP_PROFILES, now=_NOW
        )
    assert envelope.conditions is not None
    events = [a["event"] for a in envelope.conditions["alerts"]]
    assert "Marine reserve: no fishing" in events
    status = {s.provider: s.state.value for s in envelope.sources}
    assert status["cdfw:mpas"] == "ok"
    assert not any(
        "reserve" in factor["description"].lower()
        for factor in envelope.conditions["score"]["factors"]
    )


@pytest.fixture(autouse=True)
def _fresh_caches() -> None:
    """Gauge normals and the Federal Register list are cached per process;
    each test brings its own."""
    from app.providers import federal_register, nhc, usgs

    usgs._NORMALS.clear()
    federal_register._cache = None
    nhc._cache = None


_FORT_MYERS = _SARASOTA.model_copy(
    update={"id": "fort-myers-beach-fl", "lat": 26.45, "lng": -81.95}
)
_S79_LATEST = {
    "value": {
        "timeSeries": [
            {
                "sourceInfo": {"siteName": "CALOOSAHATCHEE RIVER AT S-79"},
                "values": [
                    {
                        "value": [
                            {"value": "1800", "dateTime": "2024-07-15T07:45:00-04:00"}
                        ]
                    }
                ],
            }
        ]
    }
}
_S79_NORMALS = (
    "agency_cd\tsite_no\tmonth_nu\tday_nu\tp50_va\tp75_va\n"
    "5s\t15s\t3n\t3n\t12s\t12s\n"
    "USGS\t02292900\t7\t15\t2100\t3900\n"
)
_KIRK = {
    "activeStorms": [
        {
            "name": "Kirk",
            "classification": "HU",
            "intensity": "90",
            "latitudeNumeric": 21.0,
            "longitudeNumeric": -84.0,
            "movementDir": 10,
        }
    ]
}


@pytest.mark.asyncio
async def test_runoff_and_tropical_alerts_join_the_forecast() -> None:
    high_normals = _S79_NORMALS.replace("2100\t3900", "300\t800")
    client = _make_client(
        nws_ok=True,
        coops_ok=True,
        ndbc_ok=True,
        red_tide={"features": []},
        storms=_KIRK,
        river=(_S79_LATEST, high_normals),
    )
    async with client:
        envelope = await assemble_forecast(
            _FORT_MYERS, client, _WATER_TEMP_PROFILES, now=_NOW
        )
    assert envelope.conditions is not None
    events = [a["event"] for a in envelope.conditions["alerts"]]
    assert "Tropical system: Kirk" in events
    assert "River running very high" in events
    factors = [f["description"] for f in envelope.conditions["score"]["factors"]]
    assert any(f.startswith("River running very high") for f in factors)
    # A distant storm is a heads-up, not a stay-home day.
    assert envelope.conditions["score"]["verdict"] != "Poor" or any(
        "wind" in f.lower() or "surf" in f.lower() for f in factors
    )


@pytest.mark.asyncio
async def test_normal_river_and_extras_down_change_nothing() -> None:
    async def forecast(
        *,
        storms_ok: bool = True,
        river: tuple[Mapping[str, object], str] | None = None,
    ) -> ForecastEnvelope:
        client = _make_client(
            nws_ok=True,
            coops_ok=True,
            ndbc_ok=True,
            red_tide={"features": []},
            storms_ok=storms_ok,
            river=river,
        )
        async with client:
            return await assemble_forecast(
                _FORT_MYERS, client, _WATER_TEMP_PROFILES, now=_NOW
            )

    normal = await forecast(river=(_S79_LATEST, _S79_NORMALS))
    assert normal.conditions is not None
    assert not any(a["event"].startswith("River") for a in normal.conditions["alerts"])
    from app.providers import nhc

    nhc._cache = None  # the storm list is cached between forecasts
    down = await forecast(storms_ok=False)
    status = {s.provider: s.state.value for s in down.sources}
    assert status["nhc:tropical"] == "unavailable"
    assert status["usgs:river_flow"] == "unavailable"
    # Extras being down never lowers confidence in the forecast itself.
    assert down.confidence.level == normal.confidence.level


def test_a_warm_outlier_tide_sensor_gives_way_to_its_neighbor(monkeypatch) -> None:
    """Port Everglades read 92°F in December beside warm discharge water;
    Lake Worth and Virginia Key read 81°F."""
    import asyncio

    from app.domain import assembly
    from app.providers.locations import (
        load_curated_locations,
        load_water_temp_profiles,
        resolved_from_curated,
    )
    from app.providers.stations import NdbcLatestObservation

    location = resolved_from_curated(
        next(l for l in load_curated_locations() if l.id == "fort-lauderdale-fl")
    )
    now = datetime(2026, 12, 7, 3, tzinfo=UTC)
    neighbor = NdbcLatestObservation(
        id="41122",
        lat=location.lat,
        lng=location.lng + 0.1,
        observed_at=now,
        water_temp_f=80.2,
    )

    async def latest(_client: object) -> list[NdbcLatestObservation]:
        return [neighbor]

    monkeypatch.setattr(assembly, "_ndbc_latest_or_empty", latest)
    profiles = load_water_temp_profiles()

    def check(reading: float) -> object:
        return asyncio.run(
            assembly._implausibly_warm(None, location, reading, profiles, now)  # type: ignore[arg-type]
        )

    assert check(91.8) == (neighbor, 80.2)
    # A warm reading its neighbor shares, or one near the season's: kept.
    assert check(86.0) is None
    neighbor.water_temp_f = 90.0
    assert check(91.8) is None
