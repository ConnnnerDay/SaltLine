"""Tests for the /v1/me/preferences router (sprint 36).

An ephemeral SQLite in-memory database stands in for Postgres here --
`app.infra.database.Base`'s models don't declare a `schema=` on any
column/table (the real `forecast` schema qualification is a connection-
level `search_path`, per that module's docstring), so the same ORM code
runs against either dialect. This keeps the suite free of a live
database dependency, the same posture docs/R2_CI_BASELINE.md already
holds for live upstream providers. Real Postgres/schema/role wiring is
exercised manually against a real local database -- see
apps/api/README.md's "Local dev" section -- not asserted here.

`require_internal_signature` is overridden the same way
test_locations_router.py does it (signature verification has its own
dedicated tests) -- but return value matters here, unlike there: it's
this router's own source of `user_id`, so each test overrides it to
return either a real id or `None` to exercise both the authenticated and
401 paths.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine

from app.api.deps import AppState, get_app_state
from app.api.internal_auth import require_internal_signature
from app.infra.database import Base, create_sessionmaker
from app.infra.http_client import BoundedHTTPClient
from app.infra.snapshot_cache import SnapshotCache
from app.main import app
from app.providers.stations import StationCatalogCache


def _unexpected_request(request: httpx.Request) -> httpx.Response:
    raise AssertionError(f"unexpected outbound HTTP call: {request.url}")


@pytest.fixture
async def db_state() -> AsyncIterator[AppState]:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield AppState(
        http_client=BoundedHTTPClient(
            transport=httpx.MockTransport(_unexpected_request), max_retries=0
        ),
        coops_tide_cache=StationCatalogCache(),
        coops_watertemp_cache=StationCatalogCache(),
        ndbc_cache=StationCatalogCache(),
        forecast_cache=SnapshotCache(),
        db_sessionmaker=create_sessionmaker(engine),
    )
    await engine.dispose()


@pytest.fixture
def client(db_state: AppState) -> Iterator[TestClient]:
    app.dependency_overrides[get_app_state] = lambda: db_state
    app.dependency_overrides[require_internal_signature] = lambda: "user-1"
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_app_state, None)
        app.dependency_overrides.pop(require_internal_signature, None)


def test_get_with_no_row_returns_defaults(client: TestClient) -> None:
    resp = client.get("/v1/me/preferences")
    assert resp.status_code == 200
    assert resp.json() == {
        "units": "imperial",
        "fishing_style": None,
        "wind_threshold_kt": None,
        "surf_threshold_ft": None,
        "default_location_id": None,
        "fishing_types": None,
        "fishing_methods": None,
        "uses_lures": None,
        "uses_live_bait": None,
        "uses_cut_bait": None,
        "experience": None,
        "profile_completed": False,
        "target_groups": None,
        "fishing_times": None,
        "tide_preference": None,
        "rain_limit_pct": None,
        "min_air_temp_f": None,
        "min_visibility_nm": None,
        "keep_fish": None,
        "tackle": None,
        "sight_fishing": None,
        "forecast_layout": None,
        "favorite_species": None,
        "theme": None,
    }


def test_patch_creates_a_row_then_get_returns_it(client: TestClient) -> None:
    resp = client.patch(
        "/v1/me/preferences",
        json={"units": "metric", "fishing_style": "surf", "wind_threshold_kt": 15},
    )
    assert resp.status_code == 200
    assert resp.json()["units"] == "metric"
    assert resp.json()["fishing_style"] == "surf"
    assert resp.json()["wind_threshold_kt"] == 15

    resp = client.get("/v1/me/preferences")
    assert resp.status_code == 200
    assert resp.json()["units"] == "metric"
    assert resp.json()["fishing_style"] == "surf"


def test_patch_is_a_true_partial_update(client: TestClient) -> None:
    client.patch(
        "/v1/me/preferences", json={"units": "metric", "fishing_style": "pier"}
    )
    resp = client.patch("/v1/me/preferences", json={"wind_threshold_kt": 12})
    assert resp.status_code == 200
    body = resp.json()
    # Fields omitted from the second PATCH stay as the first PATCH left
    # them -- this is the whole point of exclude_unset, not a PUT.
    assert body["units"] == "metric"
    assert body["fishing_style"] == "pier"
    assert body["wind_threshold_kt"] == 12


def test_patch_can_explicitly_clear_a_field(client: TestClient) -> None:
    client.patch("/v1/me/preferences", json={"fishing_style": "kayak"})
    resp = client.patch("/v1/me/preferences", json={"fishing_style": None})
    assert resp.status_code == 200
    assert resp.json()["fishing_style"] is None


def test_patch_can_clear_comfort_limits(client: TestClient) -> None:
    client.patch(
        "/v1/me/preferences",
        json={"wind_threshold_kt": 15, "surf_threshold_ft": 3, "rain_limit_pct": 50},
    )
    resp = client.patch(
        "/v1/me/preferences",
        json={
            "wind_threshold_kt": None,
            "surf_threshold_ft": None,
            "rain_limit_pct": None,
        },
    )
    body = resp.json()
    assert body["wind_threshold_kt"] is None
    assert body["surf_threshold_ft"] is None
    assert body["rain_limit_pct"] is None


def test_a_zero_limit_is_saved_as_no_limit(client: TestClient) -> None:
    """0 kt, 0 ft or 0% would flag every day: a slip, read as no limit."""
    resp = client.patch(
        "/v1/me/preferences",
        json={
            "wind_threshold_kt": 0,
            "surf_threshold_ft": 0,
            "rain_limit_pct": 0,
            "min_air_temp_f": 0,
        },
    )
    body = resp.json()
    assert body["wind_threshold_kt"] is None
    assert body["surf_threshold_ft"] is None
    assert body["rain_limit_pct"] is None
    # A high under 0°F is a real (if hardy) limit.
    assert body["min_air_temp_f"] == 0
    assert client.get("/v1/me/preferences").json()["wind_threshold_kt"] is None


def test_patch_rejects_unresolvable_default_location(client: TestClient) -> None:
    resp = client.patch(
        "/v1/me/preferences", json={"default_location_id": "not-a-real-place"}
    )
    assert resp.status_code == 404


def test_patch_accepts_a_real_curated_default_location(client: TestClient) -> None:
    resp = client.patch(
        "/v1/me/preferences", json={"default_location_id": "wrightsville-beach-nc"}
    )
    assert resp.status_code == 200
    assert resp.json()["default_location_id"] == "wrightsville-beach-nc"


def test_patch_rejects_out_of_range_thresholds(client: TestClient) -> None:
    resp = client.patch("/v1/me/preferences", json={"wind_threshold_kt": -5})
    assert resp.status_code == 422


def test_two_users_have_independent_preferences(
    db_state: AppState,
) -> None:
    app.dependency_overrides[get_app_state] = lambda: db_state
    try:
        app.dependency_overrides[require_internal_signature] = lambda: "user-a"
        client_a = TestClient(app)
        client_a.patch("/v1/me/preferences", json={"fishing_style": "surf"})

        app.dependency_overrides[require_internal_signature] = lambda: "user-b"
        client_b = TestClient(app)
        resp_b = client_b.get("/v1/me/preferences")
        assert resp_b.json()["fishing_style"] is None

        app.dependency_overrides[require_internal_signature] = lambda: "user-a"
        resp_a = client_a.get("/v1/me/preferences")
        assert resp_a.json()["fishing_style"] == "surf"
    finally:
        app.dependency_overrides.pop(get_app_state, None)
        app.dependency_overrides.pop(require_internal_signature, None)


def test_get_without_a_session_is_401(db_state: AppState) -> None:
    app.dependency_overrides[get_app_state] = lambda: db_state
    app.dependency_overrides[require_internal_signature] = lambda: None
    try:
        resp = TestClient(app).get("/v1/me/preferences")
        assert resp.status_code == 401
    finally:
        app.dependency_overrides.pop(get_app_state, None)
        app.dependency_overrides.pop(require_internal_signature, None)


def test_patch_without_a_session_is_401(db_state: AppState) -> None:
    app.dependency_overrides[get_app_state] = lambda: db_state
    app.dependency_overrides[require_internal_signature] = lambda: None
    try:
        resp = TestClient(app).patch("/v1/me/preferences", json={"units": "metric"})
        assert resp.status_code == 401
    finally:
        app.dependency_overrides.pop(get_app_state, None)
        app.dependency_overrides.pop(require_internal_signature, None)


def test_missing_database_is_500_not_a_crash() -> None:
    state_without_db = AppState(
        http_client=BoundedHTTPClient(
            transport=httpx.MockTransport(_unexpected_request), max_retries=0
        ),
        coops_tide_cache=StationCatalogCache(),
        coops_watertemp_cache=StationCatalogCache(),
        ndbc_cache=StationCatalogCache(),
        forecast_cache=SnapshotCache(),
        db_sessionmaker=None,
    )
    app.dependency_overrides[get_app_state] = lambda: state_without_db
    app.dependency_overrides[require_internal_signature] = lambda: "user-1"
    try:
        resp = TestClient(app).get("/v1/me/preferences")
        assert resp.status_code == 500
    finally:
        app.dependency_overrides.pop(get_app_state, None)
        app.dependency_overrides.pop(require_internal_signature, None)


def test_fishing_profile_round_trips(client: TestClient) -> None:
    resp = client.patch(
        "/v1/me/preferences",
        json={
            "fishing_types": ["surf", "pier"],
            "fishing_methods": ["trolling", "drifting", "bait"],
            "uses_lures": "sometimes",
            "uses_live_bait": "yes",
            "uses_cut_bait": "no",
            "experience": "beginner",
            "wind_threshold_kt": 15,
            "surf_threshold_ft": 3,
            "profile_completed": True,
        },
    )
    assert resp.status_code == 200, resp.text
    body = client.get("/v1/me/preferences").json()
    assert body["fishing_types"] == ["surf", "pier"]
    assert body["fishing_methods"] == ["trolling", "drifting", "bait"]
    assert body["uses_cut_bait"] == "no"
    assert body["experience"] == "beginner"
    assert body["profile_completed"] is True


def test_profile_completed_null_leaves_it_alone(client: TestClient) -> None:
    client.patch("/v1/me/preferences", json={"profile_completed": True})
    client.patch(
        "/v1/me/preferences", json={"profile_completed": None, "units": "metric"}
    )
    assert client.get("/v1/me/preferences").json()["profile_completed"] is True


@pytest.mark.parametrize(
    "bad",
    [
        {"fishing_types": ["skydiving"]},
        {"fishing_methods": ["dynamite"]},
        {"uses_lures": "maybe"},
        {"experience": "guru"},
    ],
)
def test_invalid_profile_values_are_rejected(
    client: TestClient, bad: dict[str, object]
) -> None:
    assert client.patch("/v1/me/preferences", json=bad).status_code == 422


def test_forecast_layout_round_trips(client: TestClient) -> None:
    layout = {
        "tabs": {"today": ["tides", "when"], "fish": ["biting"]},
        "hidden": ["sky", "cams"],
        "start": "conditions",
        "stats": ["water", "tide", "air", "wind"],
        "folded": ["pressure"],
        "extra_tabs": ["mine-1"],
        "labels": {"mine-1": "Morning check", "fish": "Species"},
        "compact": True,
        "biting_count": 3,
        "biting_photos": False,
        "show_summary": False,
        "show_weather": True,
    }
    resp = client.patch("/v1/me/preferences", json={"forecast_layout": layout})
    assert resp.status_code == 200
    assert resp.json()["forecast_layout"] == layout
    assert client.get("/v1/me/preferences").json()["forecast_layout"] == layout
    # Clearing it resets to the default arrangement.
    resp = client.patch("/v1/me/preferences", json={"forecast_layout": None})
    assert resp.json()["forecast_layout"] is None


def test_forecast_layout_rejects_junk_ids(client: TestClient) -> None:
    for bad in (
        {"tabs": {"today": ["<script>"]}},
        {"hidden": ["x" * 80]},
        {"hidden": ["a"] * 41},
        {"stats": ["water"] * 7},
        {"start": "Bad Tab"},
        {"labels": {"today": "<b>hi</b>"}},
        {"labels": {"today": "x" * 21}},
        {"labels": {"today": "   "}},
        {"extra_tabs": ["a", "b", "c", "d"]},
        {"biting_count": 0},
    ):
        resp = client.patch("/v1/me/preferences", json={"forecast_layout": bad})
        assert resp.status_code == 422, bad


def test_favorite_species_round_trip(client: TestClient) -> None:
    resp = client.patch(
        "/v1/me/preferences", json={"favorite_species": ["cobia", "red-drum"]}
    )
    assert resp.status_code == 200
    assert client.get("/v1/me/preferences").json()["favorite_species"] == [
        "cobia",
        "red-drum",
    ]
    bad = client.patch("/v1/me/preferences", json={"favorite_species": ["<x>"]})
    assert bad.status_code == 422


def test_theme_round_trip_and_rejects_unknown(client: TestClient) -> None:
    resp = client.patch("/v1/me/preferences", json={"theme": "sunset"})
    assert resp.status_code == 200
    assert client.get("/v1/me/preferences").json()["theme"] == "sunset"
    for theme in ("midnight", "storm", "driftwood", "coral-reef", "seagrass"):
        assert (
            client.patch("/v1/me/preferences", json={"theme": theme}).status_code == 200
        )
    # Only the known themes: the value ends up in an HTML attribute.
    for bad in ("neon", "<script>", "dark'"):
        assert (
            client.patch("/v1/me/preferences", json={"theme": bad}).status_code == 422
        )
    # None clears it back to the default.
    client.patch("/v1/me/preferences", json={"theme": None})
    assert client.get("/v1/me/preferences").json()["theme"] is None


def test_rain_and_cold_limits_round_trip(client: TestClient) -> None:
    resp = client.patch(
        "/v1/me/preferences",
        json={"rain_limit_pct": 40, "min_air_temp_f": 45, "tide_preference": "moving"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert (body["rain_limit_pct"], body["min_air_temp_f"]) == (40, 45)
    assert body["tide_preference"] == "moving"
    bad = client.patch("/v1/me/preferences", json={"rain_limit_pct": 140})
    assert bad.status_code == 422
