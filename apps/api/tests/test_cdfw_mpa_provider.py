"""California MPAs near a spot (app.providers.cdfw_mpa)."""

from __future__ import annotations

import httpx
import pytest

from app.domain.regional import wants_mpas
from app.infra.http_client import BoundedHTTPClient, ProviderParseError
from app.providers.cdfw_mpa import fetch_mpas_near, mpa_alert, parse_mpas
from app.providers.locations import load_curated_locations


def _feature(
    name: str, kind: str, ccr: str = "Section 632 (b) (1)"
) -> dict[str, object]:
    return {"attributes": {"FULLNAME": name, "Type": kind, "CCR": ccr}}


def _client(
    inside: list[dict[str, object]], nearby: list[dict[str, object]]
) -> BoundedHTTPClient:
    def handler(request: httpx.Request) -> httpx.Response:
        assert "biosds582" in str(request.url)
        rows = nearby if "distance" in request.url.params else inside
        return httpx.Response(200, json={"features": rows})

    return BoundedHTTPClient(
        transport=httpx.MockTransport(handler), max_retries=0, backoff_base_seconds=0.0
    )


@pytest.mark.asyncio
async def test_inside_a_reserve_is_a_no_fishing_warning() -> None:
    reserve = _feature("Lovers Point - Julia Platt State Marine Reserve", "SMR")
    gardens = _feature("Pacific Grove Marine Gardens SMCA", "SMCA")
    client = _client([reserve], [gardens, reserve])
    async with client:
        areas = await fetch_mpas_near(client, 36.62, -121.90)
    # Inside first, each area once.
    assert [(a.name, a.inside) for a in areas] == [
        ("Lovers Point - Julia Platt State Marine Reserve", True),
        ("Pacific Grove Marine Gardens SMCA", False),
    ]
    alert = mpa_alert(areas)
    assert alert is not None
    assert alert.event == "Marine reserve: no fishing"
    assert alert.severity == "Severe"
    assert "not allowed" in alert.headline
    assert "Section 632 (b) (1)" in alert.description
    assert "wildlife.ca.gov" in alert.description


@pytest.mark.asyncio
async def test_inside_a_limited_take_area_says_check_what_is_legal() -> None:
    client = _client([_feature("Bodega Head SMCA", "SMCA")], [])
    async with client:
        alert = mpa_alert(await fetch_mpas_near(client, 38.31, -123.05))
    assert alert is not None
    assert alert.event == "Marine protected area: limited fishing"
    assert alert.severity == "Moderate"


@pytest.mark.asyncio
async def test_nearby_only_names_the_no_take_one_first() -> None:
    client = _client(
        [],
        [_feature("A Conservation Area", "SMCA"), _feature("Matlahuayl SMR", "SMR")],
    )
    async with client:
        alert = mpa_alert(await fetch_mpas_near(client, 32.85, -117.27))
    assert alert is not None
    assert alert.event == "Marine protected areas nearby"
    assert alert.severity == "Minor"
    assert alert.headline.startswith(
        "Matlahuayl SMR is within 1.5 mi, and it's no-take"
    )
    assert "(+1 more)" in alert.headline


def test_no_areas_no_alert_and_errors_are_provider_errors() -> None:
    assert mpa_alert([]) is None
    assert parse_mpas({"features": [{"attributes": {"Type": "SMR"}}]}) == []
    with pytest.raises(ProviderParseError):
        parse_mpas({"error": {"code": 400, "message": "bad"}})


def test_only_california_spots_look_up_mpas() -> None:
    states = {spot.state for spot in load_curated_locations() if wants_mpas(spot)}
    assert states == {"CA"}
