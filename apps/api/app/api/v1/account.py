"""`/v1/me` account router (sprint 45, "Privacy and deletion") --
self-service data export and account deletion, the one piece of that
row's acceptance bar buildable without a real product/legal decision.
"Legal pages" (actual Terms of Service/Privacy Policy copy) is a real
legal-review deliverable this session can't supply and doesn't guess
at -- flagged the same way sprint 28's CAPTCHA credentials gap is
flagged, not silently skipped.

Same authentication posture as preferences/saved-locations: every route
requires a real, non-empty `user_id` (`require_authenticated_user_id`),
not just ADR-004's internal signature.

Deliberately returns the literal stored rows, not re-derived data: a
saved location's export entry is its `location_id` and `saved_at`, not
a re-resolved name/state/lat/lng (that's public curated-location data
this service could tell anyone, not personal data this account holds).
`DELETE` removes every row this service holds for the user across both
tables it owns (`user_preferences`, `saved_location`) -- the
`forecast`-schema half of account deletion. `apps/web`'s Better Auth
`deleteUser` hook calls this before removing the `auth`-schema account
row itself, so no orphaned `forecast`-schema data survives a deleted
account.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db_session, require_authenticated_user_id
from app.api.internal_auth import require_internal_signature
from app.domain.alerts import ALERT_TABLE, AlertRule
from app.domain.analytics import AnalyticsEvent
from app.domain.catches import CatchEntry, open_catch_field
from app.domain.location_refs import open_location
from app.domain.permits import UserPermit, open_number
from app.domain.preferences import PreferencesOut, UserPreferences
from app.domain.saved_locations import TABLE as SAVED_TABLE
from app.domain.saved_locations import SavedLocation
from app.domain.spot_reports import SpotReport, SpotReportVote
from app.infra.field_crypto import FieldCipher, get_field_cipher

router = APIRouter(
    prefix="/v1/me",
    tags=["account"],
    dependencies=[Depends(require_internal_signature)],
)


class ExportedSavedLocation(BaseModel):
    location_id: str | None
    saved_at: datetime


class ExportedCatch(BaseModel):
    location_id: str | None
    species: str
    caught_at: datetime
    length_in: float | None
    weight_lb: float | None
    kept: bool
    bait: str | None
    notes: str | None
    conditions: dict[str, Any] | None


class ExportedAlert(BaseModel):
    location_id: str | None
    min_verdict: str
    email: str
    enabled: bool


class ExportedSpotReport(BaseModel):
    location_id: str
    kind: str
    note: str | None
    created_at: datetime
    expires_at: datetime


class ExportedPermit(BaseModel):
    permit_id: str
    number: str | None
    """Decrypted for the owner's own export; None if this server can't
    open it (no key configured)."""
    expires_on: date
    added_at: datetime


class AccountExport(BaseModel):
    preferences: PreferencesOut | None
    """Every preference the profile stores (fishing types, gear, target
    groups, times, tide, layout, favorite fish...), not just the original
    five fields."""
    saved_locations: list[ExportedSavedLocation]
    catches: list[ExportedCatch] = []
    alerts: list[ExportedAlert] = []
    spot_reports: list[ExportedSpotReport] = []
    """Reports this account filed at spots (votes on others' aren't
    exported: they're only a tally)."""
    permits: list[ExportedPermit] = []
    """Permits, tags and licenses on file, with their numbers."""


@router.get("/export")
async def export_account_data(
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
    cipher: FieldCipher | None = Depends(get_field_cipher),  # noqa: B008
) -> AccountExport:
    prefs = await session.get(UserPreferences, user_id)
    saved_rows = (
        (
            await session.execute(
                select(SavedLocation)
                .where(SavedLocation.user_id == user_id)
                .order_by(SavedLocation.saved_at)
            )
        )
        .scalars()
        .all()
    )

    catch_rows = (
        (
            await session.execute(
                select(CatchEntry)
                .where(CatchEntry.user_id == user_id)
                .order_by(CatchEntry.caught_at)
            )
        )
        .scalars()
        .all()
    )

    alert_rows = (
        (await session.execute(select(AlertRule).where(AlertRule.user_id == user_id)))
        .scalars()
        .all()
    )

    report_rows = (
        (
            await session.execute(
                select(SpotReport)
                .where(SpotReport.user_id == user_id)
                .order_by(SpotReport.created_at)
            )
        )
        .scalars()
        .all()
    )

    permit_rows = (
        (
            await session.execute(
                select(UserPermit)
                .where(UserPermit.user_id == user_id)
                .order_by(UserPermit.added_at)
            )
        )
        .scalars()
        .all()
    )

    return AccountExport(
        preferences=(
            PreferencesOut.model_validate(prefs, from_attributes=True)
            if prefs is not None
            else None
        ),
        saved_locations=[
            ExportedSavedLocation(
                location_id=open_location(
                    cipher, SAVED_TABLE, user_id, row.location_sealed
                ),
                saved_at=row.saved_at,
            )
            for row in saved_rows
        ],
        catches=[
            ExportedCatch(
                location_id=open_catch_field(row, "location", cipher),
                species=row.species,
                caught_at=row.caught_at,
                length_in=row.length_in,
                weight_lb=row.weight_lb,
                kept=row.kept,
                bait=row.bait,
                notes=open_catch_field(row, "notes", cipher),
                conditions=row.conditions,
            )
            for row in catch_rows
        ],
        alerts=[
            ExportedAlert(
                location_id=open_location(
                    cipher, ALERT_TABLE, user_id, row.location_sealed
                ),
                min_verdict=row.min_verdict,
                email=row.email,
                enabled=row.enabled,
            )
            for row in alert_rows
        ],
        spot_reports=[
            ExportedSpotReport(
                location_id=row.location_id,
                kind=row.kind,
                note=row.note,
                created_at=row.created_at,
                expires_at=row.expires_at,
            )
            for row in report_rows
        ],
        permits=[
            ExportedPermit(
                permit_id=row.permit_id,
                number=open_number(row, cipher),
                expires_on=row.expires_on,
                added_at=row.added_at,
            )
            for row in permit_rows
        ],
    )


@router.delete("", status_code=204)
async def delete_account_data(
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
) -> None:
    await session.execute(delete(AlertRule).where(AlertRule.user_id == user_id))
    await session.execute(delete(UserPermit).where(UserPermit.user_id == user_id))
    # The account's reports (and every vote on them), and its votes on
    # other anglers' reports.
    own_reports = select(SpotReport.id).where(SpotReport.user_id == user_id)
    await session.execute(
        delete(SpotReportVote).where(SpotReportVote.report_id.in_(own_reports))
    )
    await session.execute(
        delete(SpotReportVote).where(SpotReportVote.user_id == user_id)
    )
    await session.execute(delete(SpotReport).where(SpotReport.user_id == user_id))
    # Analytics events carry the user id; deleting the account removes them.
    await session.execute(
        delete(AnalyticsEvent).where(AnalyticsEvent.user_id == user_id)
    )
    await session.execute(delete(CatchEntry).where(CatchEntry.user_id == user_id))
    await session.execute(delete(SavedLocation).where(SavedLocation.user_id == user_id))
    await session.execute(
        delete(UserPreferences).where(UserPreferences.user_id == user_id)
    )
    await session.commit()
