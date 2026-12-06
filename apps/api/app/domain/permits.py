"""Permits on file: the permits, tags, stamps and licenses an angler adds
to their profile, each with its number and expiration date as proof, so
their rules show the limits a permit allows (Texas's red drum tag, New
Jersey's striped bass bonus permit) and mark the ones a rule requires as
on file or still needed.

Same ownership model as saved locations and the catch log: rows keyed by
Better Auth's opaque `user_id` (ADR-006), only ever readable by that user,
included in account export and removed by account deletion. A permit
number identifies a person, so it's never logged, never stored in plain
text (it's sealed with AES-256-GCM under a key that lives only in the
API's environment, see `app.infra.field_crypto`) and never leaves the
owner's own requests; the forecast and fish pages only ever learn which
permit *ids* are held, never the numbers.

What we check: that the permit exists in our catalog, that the number
looks like a permit number, and that it hasn't expired (an expired permit
stops counting on its expiration date). What we can't: whether the state
actually issued that number -- no state offers a public lookup -- so the
app always tells anglers to carry the license or tag itself.
"""

from __future__ import annotations

import logging
import re
from datetime import UTC, date, datetime, timedelta

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import Date, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.domain.guidance import load_permit_catalog
from app.infra.database import Base
from app.infra.field_crypto import (
    CipherError,
    CipherUnavailable,
    FieldCipher,
    permit_context,
)

_logger = logging.getLogger(__name__)

MAX_PERMIT_YEARS = 5
"""No license, tag or permit we list runs longer than this; lifetime
licenses have no date and are entered as this far out."""

_NUMBER = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 \-]{2,29}$")


class UserPermit(Base):
    __tablename__ = "user_permit"
    __table_args__ = (UniqueConstraint("user_id", "permit_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, index=True)
    permit_id: Mapped[str] = mapped_column(String)
    number_sealed: Mapped[str] = mapped_column(String)
    """The permit number, encrypted (`app.infra.field_crypto`): never the
    number itself."""
    expires_on: Mapped[date] = mapped_column(Date)
    added_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PermitIn(BaseModel):
    permit_id: str = Field(min_length=1, max_length=64)
    number: str = Field(min_length=3, max_length=30)
    """The number printed on the license, tag or permit."""
    expires_on: date

    @field_validator("permit_id")
    @classmethod
    def _known(cls, value: str) -> str:
        if value not in load_permit_catalog():
            raise ValueError("unknown permit")
        return value

    @field_validator("number")
    @classmethod
    def _looks_like_a_number(cls, value: str) -> str:
        value = value.strip()
        if not _NUMBER.match(value) or not re.search(r"\d", value):
            raise ValueError(
                "enter the number printed on it (letters, digits, spaces or dashes)"
            )
        return value

    @field_validator("expires_on")
    @classmethod
    def _current(cls, value: date) -> date:
        today = datetime.now(UTC).date()
        if value < today:
            raise ValueError("this one has already expired")
        if value > today + timedelta(days=366 * MAX_PERMIT_YEARS):
            raise ValueError("expiration date is too far out")
        return value


class PermitOut(BaseModel):
    id: int
    permit_id: str
    name: str
    issuer: str
    url: str
    states: list[str]
    number: str | None
    """None when it can't be decrypted (no key configured on this server)."""
    expires_on: date
    expired: bool
    added_at: datetime


class CatalogPermit(BaseModel):
    id: str
    name: str
    issuer: str
    url: str
    states: list[str]


def held_permit_ids(rows: list[UserPermit], today: date) -> frozenset[str]:
    """The permits in *rows* that still count on *today*."""
    return frozenset(row.permit_id for row in rows if row.expires_on >= today)


def permit_out(row: UserPermit, number: str | None, today: date) -> PermitOut:
    permit = load_permit_catalog().get(row.permit_id) or {}
    return PermitOut(
        id=row.id,
        permit_id=row.permit_id,
        name=permit.get("name", row.permit_id),
        issuer=permit.get("issuer", ""),
        url=permit.get("url", ""),
        states=permit.get("states", []),
        number=number,
        expires_on=row.expires_on,
        expired=row.expires_on < today,
        added_at=row.added_at,
    )


def open_number(row: UserPermit, cipher: FieldCipher | None) -> str | None:
    """*row*'s permit number, or None when it can't be opened here. Never
    logs the value."""
    if cipher is None:
        return None
    try:
        return cipher.open(
            row.number_sealed, context=permit_context(row.user_id, row.permit_id)
        )
    except (CipherError, CipherUnavailable):
        _logger.warning("could not open permit number for row %s", row.id)
        return None
