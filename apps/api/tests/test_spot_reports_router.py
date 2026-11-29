"""Angler reports (`/v1/locations/{id}/reports`, `/v1/reports/{id}`).
Same ephemeral-SQLite and dependency-override setup as the catch log's
router tests, with the signed-in angler switchable per request."""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine

from app.api.deps import AppState, get_app_state
from app.api.internal_auth import require_internal_signature
from app.domain.spot_reports import clean_note
from app.infra.database import Base, create_sessionmaker
from app.infra.http_client import BoundedHTTPClient
from app.infra.snapshot_cache import SnapshotCache
from app.main import app
from app.providers.stations import StationCatalogCache

_SPOT = "/v1/locations/wrightsville-beach-nc/reports"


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


class _Who:
    user = "alice"


@pytest.fixture
def client(db_state: AppState) -> Iterator[TestClient]:
    _Who.user = "alice"
    app.dependency_overrides[get_app_state] = lambda: db_state
    app.dependency_overrides[require_internal_signature] = lambda: _Who.user
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_app_state, None)
        app.dependency_overrides.pop(require_internal_signature, None)


def _as(user: str) -> None:
    _Who.user = user


def test_file_and_list_a_report_without_saying_who(client: TestClient) -> None:
    resp = client.post(
        _SPOT, json={"kind": "dredging", "note": "Dredge pipe on the beach"}
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["label"] == "Dredging or beach renourishment"
    assert body["mine"] is True
    created = datetime.fromisoformat(body["created_at"])
    expires = datetime.fromisoformat(body["expires_at"])
    assert expires - created == timedelta(days=21)

    _as("bob")
    listed = client.get(_SPOT).json()
    assert len(listed) == 1
    assert listed[0]["mine"] is False
    assert "user_id" not in listed[0] and "alice" not in str(listed[0])


def test_signed_out_is_refused(client: TestClient) -> None:
    _as("")
    assert client.get(_SPOT).status_code == 401
    assert client.post(_SPOT, json={"kind": "event"}).status_code == 401


def test_unknown_spots_and_bad_input_are_refused(client: TestClient) -> None:
    assert client.post(
        "/v1/locations/nowhere/reports", json={"kind": "event"}
    ).status_code in (404, 422)
    assert client.post(_SPOT, json={"kind": "aliens"}).status_code == 422
    assert (
        client.post(_SPOT, json={"kind": "other", "note": "x" * 201}).status_code == 422
    )
    spam = client.post(
        _SPOT, json={"kind": "other", "note": "cheap bait at bit.ly/xyz"}
    )
    assert spam.status_code == 422


def test_note_cleaning() -> None:
    rtl, zero_width = chr(0x202E), chr(0x200B)  # bidi override, zero-width space
    note = f"  Pier\nclosed{rtl}   for repairs{zero_width} "
    assert clean_note(note) == "Pier closed for repairs"
    assert clean_note("   ") is None
    with pytest.raises(ValueError):
        clean_note("see https://example.com")
    with pytest.raises(ValueError):
        clean_note("www.spam.example")


def test_one_active_report_per_kind_and_daily_limit(client: TestClient) -> None:
    assert client.post(_SPOT, json={"kind": "event"}).status_code == 201
    assert client.post(_SPOT, json={"kind": "event"}).status_code == 409
    for kind in ("closure", "debris", "water", "wildlife"):
        assert client.post(_SPOT, json={"kind": kind}).status_code == 201
    # Five today: the sixth waits until tomorrow.
    assert client.post(_SPOT, json={"kind": "other"}).status_code == 429


def test_votes_keep_a_report_up_or_hide_it(client: TestClient) -> None:
    report = client.post(_SPOT, json={"kind": "debris"}).json()
    vote = f"/v1/reports/{report['id']}/vote"
    # Not on your own report.
    assert client.post(vote, json={"still_there": True}).status_code == 409

    _as("bob")
    kept = client.post(vote, json={"still_there": True}).json()
    assert kept["still_there"] == 1 and kept["my_vote"] is True
    # Changing your mind replaces the vote, it doesn't add one.
    changed = client.post(vote, json={"still_there": False}).json()
    assert (changed["still_there"], changed["cleared"]) == (0, 1)
    assert len(client.get(_SPOT).json()) == 1  # one "cleared" isn't enough

    _as("carol")
    client.post(vote, json={"still_there": False})
    assert client.get(_SPOT).json() == []  # two say it's gone


def test_only_the_author_can_take_a_report_down(client: TestClient) -> None:
    report = client.post(_SPOT, json={"kind": "closure"}).json()
    _as("bob")
    assert client.delete(f"/v1/reports/{report['id']}").status_code == 404
    _as("alice")
    assert client.delete(f"/v1/reports/{report['id']}").status_code == 204
    assert client.get(_SPOT).json() == []


def test_account_deletion_and_export_cover_reports(client: TestClient) -> None:
    report = client.post(_SPOT, json={"kind": "water", "note": "Brown water"}).json()
    exported = client.get("/v1/me/export").json()
    assert exported["spot_reports"][0]["note"] == "Brown water"
    _as("bob")
    client.post(f"/v1/reports/{report['id']}/vote", json={"still_there": True})
    _as("alice")
    assert client.delete("/v1/me").status_code == 204
    _as("bob")
    assert client.get(_SPOT).json() == []


def test_taking_reports_down_doesnt_reset_the_daily_limit(client: TestClient) -> None:
    ids = [
        client.post(_SPOT, json={"kind": kind}).json()["id"]
        for kind in ("closure", "debris", "water", "wildlife", "event")
    ]
    for report_id in ids:
        assert client.delete(f"/v1/reports/{report_id}").status_code == 204
    assert client.get(_SPOT).json() == []
    # Five filed today, even if they're gone: the sixth waits.
    assert client.post(_SPOT, json={"kind": "other"}).status_code == 429
