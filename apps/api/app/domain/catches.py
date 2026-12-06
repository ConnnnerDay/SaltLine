"""Catch log (restored from the original app at the product owner's
request): a user's own record of what they caught, where and when, with
the conditions at that spot when it was logged -- the legacy "catch log w/
condition snapshot".

Same ownership model as saved locations: rows keyed by Better Auth's
opaque `user_id` (ADR-006), only ever readable by that user, included in
account export and removed by account deletion (sprint 45).

Where a catch was made and the angler's notes are sealed at rest
(`app.infra.field_crypto`): an angler's spots are their own, and a
dropped pin (`pt_<lat>_<lng>`) is an exact position. A database dump or
backup alone shows neither. Each sealed value is bound to its owner and
field, so it won't open on another account's row.

The conditions snapshot is best-effort: it comes from the forecast cache
or a fresh assemble at log time, and is `None` when neither is available
-- a catch is never refused because upstream weather data is down.
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import JSON, Boolean, DateTime, Float, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from app.infra.database import Base
from app.infra.field_crypto import CipherError, CipherUnavailable, FieldCipher

_logger = logging.getLogger(__name__)


class CatchEntry(Base):
    __tablename__ = "catch_entry"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, index=True)
    location_sealed: Mapped[str] = mapped_column(String)
    """The spot id, sealed (`seal_catch_field`)."""
    species: Mapped[str] = mapped_column(String)
    caught_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    length_in: Mapped[float | None] = mapped_column(Float, nullable=True)
    weight_lb: Mapped[float | None] = mapped_column(Float, nullable=True)
    kept: Mapped[bool] = mapped_column(Boolean, default=False)
    bait: Mapped[str | None] = mapped_column(String, nullable=True)
    notes_sealed: Mapped[str | None] = mapped_column(String, nullable=True)
    """The angler's notes, sealed (`seal_catch_field`)."""
    conditions: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class CatchIn(BaseModel):
    location_id: str = Field(min_length=1, max_length=64)
    species: str = Field(min_length=1, max_length=80)
    caught_at: datetime
    length_in: float | None = Field(default=None, gt=0, le=120)
    weight_lb: float | None = Field(default=None, gt=0, le=500)
    kept: bool = False
    bait: str | None = Field(default=None, max_length=120)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator("species")
    @classmethod
    def _species_not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("species is required")
        return value.strip()

    @field_validator("caught_at")
    @classmethod
    def _caught_at_plausible(cls, value: datetime) -> datetime:
        moment = value if value.tzinfo else value.replace(tzinfo=UTC)
        now = datetime.now(UTC)
        # A little slack for device clocks; a catch can't be from tomorrow.
        if moment > now + CATCH_FUTURE_SLACK:
            raise ValueError("caught_at is in the future")
        if moment < EARLIEST_CATCH:
            raise ValueError("caught_at is too far in the past")
        return value


CATCH_FUTURE_SLACK = timedelta(hours=1)
EARLIEST_CATCH = datetime(2000, 1, 1, tzinfo=UTC)
SNAPSHOT_WINDOW = timedelta(hours=12)
"""Today's forecast describes a catch only this close to now; an older
(back-logged) catch gets no conditions rather than today's."""


class CatchConditions(BaseModel):
    """What the forecast said at the spot when the catch was logged."""

    water_temp_f: float | None = None
    water_temp_is_fallback: bool | None = None
    wind_range_kt: list[float] | None = None
    wind_direction: str | None = None
    wave_range_ft: list[float] | None = None
    verdict: str | None = None
    score: int | None = None
    # At the moment of the catch (older catches lack these):
    tide: str | None = None  # "incoming" | "outgoing"
    moon_phase: str | None = None
    solunar: str | None = None  # "major" | "minor" | None (outside both)


class CatchOut(BaseModel):
    id: int
    location_id: str | None
    """None when the sealed spot can't be opened (no key configured)."""
    location_name: str
    timezone: str | None = None
    """The spot's IANA time zone, so a catch shows in local time there."""
    species: str
    caught_at: datetime
    length_in: float | None
    weight_lb: float | None
    kept: bool
    bait: str | None
    notes: str | None
    conditions: CatchConditions | None
    created_at: datetime


def conditions_snapshot(
    envelope_conditions: dict[str, Any] | None,
    tides: dict[str, Any] | None = None,
    caught_at: datetime | None = None,
) -> CatchConditions | None:
    """Pick the few decision-relevant fields out of a forecast envelope's
    `conditions` payload (`app.domain.assembly.ForecastConditions`), plus
    -- given the envelope's `tides` and the catch time -- the tide
    direction, moon phase and solunar period at that moment, which the
    catch log's "your patterns" view groups catches by."""
    if not envelope_conditions:
        return None
    water = envelope_conditions.get("water_temperature") or {}
    score = envelope_conditions.get("score") or {}
    solunar = envelope_conditions.get("solunar") or {}
    return CatchConditions(
        water_temp_f=water.get("value"),
        water_temp_is_fallback=water.get("is_fallback"),
        wind_range_kt=envelope_conditions.get("wind_range_kt"),
        wind_direction=envelope_conditions.get("wind_direction"),
        wave_range_ft=envelope_conditions.get("wave_range_ft"),
        verdict=score.get("verdict"),
        score=score.get("score"),
        tide=_tide_at(tides, caught_at),
        moon_phase=solunar.get("moon_phase") if _same_day(solunar, caught_at) else None,
        solunar=_solunar_at(solunar, caught_at)
        if _same_day(solunar, caught_at)
        else None,
    )


def _when(value: Any) -> datetime | None:
    try:
        moment = datetime.fromisoformat(str(value))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def _tide_at(tides: dict[str, Any] | None, moment: datetime | None) -> str | None:
    """Incoming when the next predicted extreme after *moment* is a high,
    outgoing when it's a low. Only when the predictions bracket *moment*
    (one before, one after): a catch logged days later falls outside the
    forecast's tide window and gets no tide rather than a wrong one."""
    if not tides or moment is None:
        return None
    times = sorted(
        (when, prediction.get("kind"))
        for prediction in tides.get("predictions", [])
        if (when := _when(prediction.get("time"))) is not None
    )
    before = [entry for entry in times if entry[0] <= moment]
    after = [entry for entry in times if entry[0] > moment]
    if not before or not after:
        return None
    return "incoming" if after[0][1] == "high" else "outgoing"


def _same_day(solunar: dict[str, Any], moment: datetime | None) -> bool:
    """Whether *moment* falls within the day the solunar periods describe
    (from 6 hours before the first period to 6 hours after the last), so
    a backdated catch doesn't get today's moon."""
    if moment is None:
        return False
    bounds = [
        when
        for kind in ("major", "minor")
        for period in solunar.get(f"{kind}_periods", [])
        for key in ("start", "end")
        if (when := _when(period.get(key))) is not None
    ]
    if not bounds:
        return False
    return (
        min(bounds) - timedelta(hours=6) <= moment <= max(bounds) + timedelta(hours=6)
    )


def _solunar_at(solunar: dict[str, Any], moment: datetime | None) -> str | None:
    if moment is None:
        return None
    for kind in ("major", "minor"):
        for period in solunar.get(f"{kind}_periods", []):
            start, end = _when(period.get("start")), _when(period.get("end"))
            if start and end and start <= moment <= end:
                return kind
    return None


def catch_context(user_id: str, field: str) -> str:
    """Associated data tying a sealed catch field to its owner and field."""
    return f"catch_entry:{user_id}:{field}"


def seal_catch_field(cipher: FieldCipher, user_id: str, field: str, value: str) -> str:
    return cipher.seal(value, context=catch_context(user_id, field))


def open_catch_field(
    row: CatchEntry, field: str, cipher: FieldCipher | None
) -> str | None:
    """*row*'s sealed *field* (``location`` or ``notes``), or None when it's
    empty or can't be opened here. Never logs the value."""
    stored = row.location_sealed if field == "location" else row.notes_sealed
    if stored is None or cipher is None:
        return None
    try:
        return cipher.open(stored, context=catch_context(row.user_id, field))
    except (CipherError, CipherUnavailable):
        _logger.warning("could not open catch %s for row %s", field, row.id)
        return None
