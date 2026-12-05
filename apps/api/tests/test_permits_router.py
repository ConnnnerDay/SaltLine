"""Permits on file (`/v1/me/permits`): proof is the permit's number and
expiration date; only the owner ever sees a row; expired permits stop
counting; the rules engine marks permits held and what they allow."""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine

from app.api.deps import AppState, get_app_state
from app.api.internal_auth import require_internal_signature
from app.domain.guidance import regulation_for
from app.domain.permits import UserPermit, held_permit_ids
from app.infra.database import Base, create_sessionmaker
from app.infra.field_crypto import (
    CipherError,
    FieldCipher,
    FieldKey,
    get_permit_cipher,
    permit_context,
)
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


_CIPHER = FieldCipher((FieldKey(key_id="test", key=b"k" * 32),))


@pytest.fixture
def as_user(db_state: AppState) -> Iterator[object]:
    app.dependency_overrides[get_app_state] = lambda: db_state
    app.dependency_overrides[get_permit_cipher] = lambda: _CIPHER

    def sign_in(user: str) -> TestClient:
        app.dependency_overrides[require_internal_signature] = lambda: user
        return TestClient(app)

    try:
        yield sign_in
    finally:
        app.dependency_overrides.pop(get_app_state, None)
        app.dependency_overrides.pop(require_internal_signature, None)
        app.dependency_overrides.pop(get_permit_cipher, None)


def _next_year() -> str:
    return (datetime.now(UTC).date() + timedelta(days=300)).isoformat()


_TAG = {"permit_id": "tx-red-drum-tag", "number": "TX-1234567"}


def test_add_list_and_remove_a_permit(as_user) -> None:  # type: ignore[no-untyped-def]
    client = as_user("angler-a")
    resp = client.post("/v1/me/permits", json=_TAG | {"expires_on": _next_year()})
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body["name"] == "Red Drum Tag" and body["number"] == "TX-1234567"
    assert body["expired"] is False
    assert [p["id"] for p in client.get("/v1/me/permits").json()] == [body["id"]]
    assert client.delete(f"/v1/me/permits/{body['id']}").status_code == 204
    assert client.get("/v1/me/permits").json() == []


def test_other_anglers_never_see_or_remove_your_permits(as_user) -> None:  # type: ignore[no-untyped-def]
    mine = as_user("angler-a").post(
        "/v1/me/permits", json=_TAG | {"expires_on": _next_year()}
    )
    row_id = mine.json()["id"]
    other = as_user("angler-b")
    assert other.get("/v1/me/permits").json() == []
    assert other.delete(f"/v1/me/permits/{row_id}").status_code == 404
    assert len(as_user("angler-a").get("/v1/me/permits").json()) == 1


def test_signed_out_callers_are_refused(as_user) -> None:  # type: ignore[no-untyped-def]
    client = as_user("")
    assert client.get("/v1/me/permits").status_code == 401
    assert (
        client.post(
            "/v1/me/permits", json=_TAG | {"expires_on": _next_year()}
        ).status_code
        == 401
    )


@pytest.mark.parametrize(
    "bad",
    [
        {"permit_id": "made-up-permit"},
        {"number": "ab"},
        {"number": "no digits here"},
        {"number": "<script>1</script>"},
        {"expires_on": "2020-01-01"},
        {"expires_on": "2099-01-01"},
    ],
)
def test_bad_proof_is_rejected(as_user, bad: dict[str, str]) -> None:  # type: ignore[no-untyped-def]
    body = _TAG | {"expires_on": _next_year()} | bad
    assert as_user("angler-a").post("/v1/me/permits", json=body).status_code == 422


def test_the_same_permit_twice_is_a_conflict(as_user) -> None:  # type: ignore[no-untyped-def]
    client = as_user("angler-a")
    body = _TAG | {"expires_on": _next_year()}
    assert client.post("/v1/me/permits", json=body).status_code == 201
    assert client.post("/v1/me/permits", json=body).status_code == 409


def test_catalog_is_public_to_the_app(as_user) -> None:  # type: ignore[no-untyped-def]
    ids = {p["id"] for p in as_user("").get("/v1/permits").json()}
    assert {"tx-red-drum-tag", "nj-striped-bass-bonus", "us-hms-angling"} <= ids


def test_expired_permits_stop_counting() -> None:
    today = date(2026, 12, 1)
    rows = [
        UserPermit(permit_id="tx-red-drum-tag", expires_on=date(2027, 8, 31)),
        UserPermit(permit_id="al-tarpon-tag", expires_on=date(2026, 11, 30)),
    ]
    assert held_permit_ids(rows, today) == {"tx-red-drum-tag"}


def test_rules_mark_permits_held_and_what_they_allow() -> None:
    today = date(2026, 12, 1)
    anon = regulation_for("red-drum", "TX", today)
    assert anon is not None
    assert {(c.id, c.held) for c in anon.permits} >= {("tx-red-drum-tag", None)}
    mine = regulation_for(
        "red-drum", "TX", today, permits=frozenset({"tx-red-drum-tag"})
    )
    assert mine is not None
    tag = next(c for c in mine.permits if c.id == "tx-red-drum-tag")
    assert (
        tag.kind == "unlocks" and tag.held is True and "over 28 in" in (tag.text or "")
    )
    license_ = next(c for c in mine.permits if c.id == "license-TX")
    assert license_.kind == "needed" and license_.held is False


def test_export_includes_permits_and_deletion_removes_them(as_user) -> None:  # type: ignore[no-untyped-def]
    client = as_user("angler-a")
    client.post("/v1/me/permits", json=_TAG | {"expires_on": _next_year()})
    exported = client.get("/v1/me/export").json()
    assert [p["number"] for p in exported["permits"]] == ["TX-1234567"]
    assert client.delete("/v1/me").status_code == 204
    assert client.get("/v1/me/permits").json() == []


async def _stored(db_state: AppState) -> list[UserPermit]:
    assert db_state.db_sessionmaker is not None
    async with db_state.db_sessionmaker() as session:
        return list((await session.execute(select(UserPermit))).scalars().all())


async def test_numbers_are_never_stored_in_plain_text(
    as_user, db_state: AppState
) -> None:  # type: ignore[no-untyped-def]
    client = as_user("angler-a")
    assert (
        client.post(
            "/v1/me/permits", json=_TAG | {"expires_on": _next_year()}
        ).status_code
        == 201
    )
    (row,) = await _stored(db_state)
    assert "1234567" not in row.number_sealed
    assert row.number_sealed.startswith("enc1:test:")
    # The owner still reads it back.
    assert client.get("/v1/me/permits").json()[0]["number"] == "TX-1234567"


async def test_no_key_means_no_save(as_user, db_state: AppState) -> None:  # type: ignore[no-untyped-def]
    client = as_user("angler-a")
    app.dependency_overrides[get_permit_cipher] = lambda: None
    response = client.post("/v1/me/permits", json=_TAG | {"expires_on": _next_year()})
    assert response.status_code == 503
    assert await _stored(db_state) == []


async def test_a_sealed_number_moved_to_another_angler_does_not_open(
    as_user, db_state: AppState
) -> None:  # type: ignore[no-untyped-def]
    as_user("angler-a").post("/v1/me/permits", json=_TAG | {"expires_on": _next_year()})
    (row,) = await _stored(db_state)
    with pytest.raises(CipherError):
        _CIPHER.open(
            row.number_sealed, context=permit_context("angler-b", row.permit_id)
        )
    with pytest.raises(CipherError):
        _CIPHER.open(
            row.number_sealed, context=permit_context(row.user_id, "al-tarpon-tag")
        )


def test_seal_round_trips_and_rejects_tampering() -> None:
    sealed = _CIPHER.seal("FL-998877", context="ctx")
    assert _CIPHER.open(sealed, context="ctx") == "FL-998877"
    # A fresh nonce each time: the same number never seals the same way.
    assert _CIPHER.seal("FL-998877", context="ctx") != sealed
    prefix, key_id, body = sealed.split(":")
    flipped = body[:-2] + ("A" if body[-2] != "A" else "B") + body[-1]
    with pytest.raises(CipherError):
        _CIPHER.open(f"{prefix}:{key_id}:{flipped}", context="ctx")
    with pytest.raises(CipherError):
        _CIPHER.open("FL-998877", context="ctx")


def test_keys_rotate() -> None:
    old = FieldCipher((FieldKey(key_id="old", key=b"o" * 32),))
    sealed = old.seal("TX-1", context="ctx")
    rotated = FieldCipher(
        (FieldKey(key_id="new", key=b"n" * 32), FieldKey(key_id="old", key=b"o" * 32))
    )
    assert rotated.open(sealed, context="ctx") == "TX-1"
    assert rotated.needs_reseal(sealed)
    assert not rotated.needs_reseal(rotated.seal("TX-1", context="ctx"))
