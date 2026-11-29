"""Angler reports: what's happening at a spot that no data feed knows
about. Dredging or beach renourishment, a closed pier or ramp, a
tournament, weed or debris, dirty water, sharks or jellyfish.

Anyone signed in can file one for a spot and see the spot's active
reports; nobody sees who filed what. Each report lapses on its own after
a while that fits its kind (a tournament is over in days, dredging runs
for weeks). Other anglers can say "still there", which keeps it up, or
"cleared", and a report enough people call cleared is hidden.

Abuse ceilings (`app.domain.limits`): five new reports per account per
day, twenty active at once, one active report per account, spot and
kind. A report taken down lapses at once and loses its note but still
counts toward the day; lapsed reports are purged after a week. Notes are
short, plain text, cleaned of control and direction-override characters,
and may not carry links.

Same ownership model as the catch log: rows keyed by Better Auth's
opaque `user_id`, removed by account deletion and included in export.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import datetime, timedelta
from enum import Enum

from pydantic import BaseModel, Field, field_validator
from sqlalchemy import DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.infra.database import Base


class ReportKind(str, Enum):
    DREDGING = "dredging"
    CLOSURE = "closure"
    EVENT = "event"
    CROWDED = "crowded"
    DEBRIS = "debris"
    WATER = "water"
    WILDLIFE = "wildlife"
    OTHER = "other"


REPORT_KINDS: dict[ReportKind, tuple[str, timedelta]] = {
    ReportKind.DREDGING: ("Dredging or beach renourishment", timedelta(days=21)),
    ReportKind.CLOSURE: ("Pier, beach or ramp closed", timedelta(days=7)),
    ReportKind.EVENT: ("Tournament or event", timedelta(days=3)),
    ReportKind.CROWDED: ("Crowded or heavy boat traffic", timedelta(days=1)),
    ReportKind.DEBRIS: ("Weed, debris or sargassum", timedelta(days=3)),
    ReportKind.WATER: ("Dirty or discolored water", timedelta(days=3)),
    ReportKind.WILDLIFE: ("Sharks, jellyfish or other hazard", timedelta(days=2)),
    ReportKind.OTHER: ("Something else", timedelta(days=3)),
}
"""Each kind's label and how long a report of it stays up."""

MAX_NEW_PER_DAY = 5
MAX_ACTIVE = 20
NOTE_MAX = 200
CLEARED_TO_HIDE = 2
"""A report is hidden once this many other anglers call it cleared (and
they outnumber those saying it's still there)."""


class SpotReport(Base):
    __tablename__ = "spot_report"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[str] = mapped_column(String, index=True)
    location_id: Mapped[str] = mapped_column(String, index=True)
    kind: Mapped[str] = mapped_column(String)
    note: Mapped[str | None] = mapped_column(String, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class SpotReportVote(Base):
    __tablename__ = "spot_report_vote"
    __table_args__ = (UniqueConstraint("report_id", "user_id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    report_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("spot_report.id", ondelete="CASCADE"), index=True
    )
    user_id: Mapped[str] = mapped_column(String, index=True)
    still_there: Mapped[bool] = mapped_column()
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


# Control, zero-width and bidirectional-override characters: they hide or
# reorder text and have no place in a short note.
_INVISIBLE = {"Cc", "Cf", "Co", "Cs"}
_LINK = re.compile(
    r"(?:https?://|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|co|us|ly|gg|xyz|app|info|biz)\b)",
    re.IGNORECASE,
)


def clean_note(value: str | None) -> str | None:
    """*value* as a single line of plain text, or None when nothing is
    left. Raises ValueError for links (spam)."""
    if value is None:
        return None
    text = "".join(
        " " if char in "\n\r\t" else char
        for char in unicodedata.normalize("NFKC", value)
        if char in "\n\r\t" or unicodedata.category(char) not in _INVISIBLE
    )
    text = " ".join(text.split())
    if _LINK.search(text):
        raise ValueError("links aren't allowed in reports")
    return text or None


class SpotReportIn(BaseModel):
    kind: ReportKind
    note: str | None = Field(default=None, max_length=NOTE_MAX * 2)

    @field_validator("note")
    @classmethod
    def _clean(cls, value: str | None) -> str | None:
        cleaned = clean_note(value)
        if cleaned is not None and len(cleaned) > NOTE_MAX:
            raise ValueError(f"keep it under {NOTE_MAX} characters")
        return cleaned


class VoteIn(BaseModel):
    still_there: bool


class SpotReportOut(BaseModel):
    """A report as any angler sees it: no reporter identity."""

    id: int
    kind: ReportKind
    label: str
    note: str | None
    created_at: datetime
    expires_at: datetime
    still_there: int
    cleared: int
    mine: bool
    """Filed by the angler asking (they can take it down)."""
    my_vote: bool | None
    """The asking angler's vote: True still there, False cleared."""


def is_hidden(still_there: int, cleared: int) -> bool:
    return cleared >= CLEARED_TO_HIDE and cleared > still_there
