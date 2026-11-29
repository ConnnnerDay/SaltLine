"""Angler reports (`app.domain.spot_reports`): a spot's active reports,
filing one, voting "still there" or "cleared", and taking down your own.

Signed-in only (ADR-004's internal signature plus a real `user_id`).
Reports never carry who filed them; "mine" is only ever about the angler
asking. Another angler's report can't be deleted, and a missing or
expired one is a 404 either way.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import (
    AppState,
    get_app_state,
    get_db_session,
    require_authenticated_user_id,
    resolve_location_id,
)
from app.api.internal_auth import require_internal_signature
from app.domain.spot_reports import (
    MAX_ACTIVE,
    MAX_NEW_PER_DAY,
    REPORT_KINDS,
    ReportKind,
    SpotReport,
    SpotReportIn,
    SpotReportOut,
    SpotReportVote,
    VoteIn,
    is_hidden,
)

router = APIRouter(
    tags=["spot reports"],
    dependencies=[Depends(require_internal_signature)],
)


async def _tallies(
    session: AsyncSession, report_ids: list[int]
) -> dict[int, tuple[int, int]]:
    """{report id: (still there, cleared)}."""
    if not report_ids:
        return {}
    rows = await session.execute(
        select(SpotReportVote.report_id, SpotReportVote.still_there, func.count())
        .where(SpotReportVote.report_id.in_(report_ids))
        .group_by(SpotReportVote.report_id, SpotReportVote.still_there)
    )
    tallies = {report_id: [0, 0] for report_id in report_ids}
    for report_id, still_there, count in rows:
        tallies[report_id][0 if still_there else 1] += count
    return {key: (value[0], value[1]) for key, value in tallies.items()}


def _out(
    row: SpotReport, tally: tuple[int, int], user_id: str, my_vote: bool | None
) -> SpotReportOut:
    kind = ReportKind(row.kind)
    return SpotReportOut(
        id=row.id,
        kind=kind,
        label=REPORT_KINDS[kind][0],
        note=row.note,
        created_at=row.created_at,
        expires_at=row.expires_at,
        still_there=tally[0],
        cleared=tally[1],
        mine=row.user_id == user_id,
        my_vote=my_vote,
    )


def _aware(moment: datetime) -> datetime:
    """Postgres returns aware timestamps, SQLite (tests) naive UTC ones."""
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


async def _active_report(session: AsyncSession, report_id: int) -> SpotReport:
    row = await session.get(SpotReport, report_id)
    if row is None or _aware(row.expires_at) <= datetime.now(UTC):
        raise HTTPException(status_code=404, detail="report not found")
    return row


# Lapsed reports are kept this long (they count toward the daily limit
# and show in the author's export), then purged.
_KEEP_LAPSED = timedelta(days=7)


async def _purge_lapsed(session: AsyncSession, now: datetime) -> None:
    lapsed = select(SpotReport.id).where(SpotReport.expires_at < now - _KEEP_LAPSED)
    await session.execute(
        delete(SpotReportVote).where(SpotReportVote.report_id.in_(lapsed))
    )
    await session.execute(
        delete(SpotReport).where(SpotReport.expires_at < now - _KEEP_LAPSED)
    )


@router.get("/v1/locations/{location_id}/reports")
async def list_reports(
    location_id: str,
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
) -> list[SpotReportOut]:
    now = datetime.now(UTC)
    rows = (
        (
            await session.execute(
                select(SpotReport)
                .where(SpotReport.location_id == location_id)
                .where(SpotReport.expires_at > now)
                .order_by(SpotReport.created_at.desc())
                .limit(50)
            )
        )
        .scalars()
        .all()
    )
    ids = [row.id for row in rows]
    tallies = await _tallies(session, ids)
    mine = {
        report_id: still_there
        for report_id, still_there in await session.execute(
            select(SpotReportVote.report_id, SpotReportVote.still_there)
            .where(SpotReportVote.report_id.in_(ids))
            .where(SpotReportVote.user_id == user_id)
        )
    }
    return [
        _out(row, tallies[row.id], user_id, mine.get(row.id))
        for row in rows
        if not is_hidden(*tallies[row.id])
    ]


@router.post("/v1/locations/{location_id}/reports", status_code=201)
async def file_report(
    location_id: str,
    body: SpotReportIn,
    user_id: str = Depends(require_authenticated_user_id),
    state: AppState = Depends(get_app_state),  # noqa: B008
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
) -> SpotReportOut:
    # A real spot (curated, or a valid coastal point), not any string.
    await resolve_location_id(location_id, state)
    now = datetime.now(UTC)
    await _purge_lapsed(session, now)
    recent = await session.scalar(
        select(func.count())
        .select_from(SpotReport)
        .where(SpotReport.user_id == user_id)
        .where(SpotReport.created_at > now - timedelta(days=1))
    )
    if (recent or 0) >= MAX_NEW_PER_DAY:
        raise HTTPException(
            status_code=429, detail=f"limit reached: {MAX_NEW_PER_DAY} reports a day"
        )
    active = await session.scalar(
        select(func.count())
        .select_from(SpotReport)
        .where(SpotReport.user_id == user_id)
        .where(SpotReport.expires_at > now)
    )
    if (active or 0) >= MAX_ACTIVE:
        raise HTTPException(
            status_code=403, detail=f"limit reached: {MAX_ACTIVE} active reports"
        )
    duplicate = await session.scalar(
        select(SpotReport.id)
        .where(SpotReport.user_id == user_id)
        .where(SpotReport.location_id == location_id)
        .where(SpotReport.kind == body.kind.value)
        .where(SpotReport.expires_at > now)
    )
    if duplicate is not None:
        raise HTTPException(status_code=409, detail="you already reported this here")
    row = SpotReport(
        user_id=user_id,
        location_id=location_id,
        kind=body.kind.value,
        note=body.note,
        created_at=now,
        expires_at=now + REPORT_KINDS[body.kind][1],
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return _out(row, (0, 0), user_id, None)


@router.post("/v1/reports/{report_id}/vote")
async def vote_on_report(
    report_id: int,
    body: VoteIn,
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
) -> SpotReportOut:
    """ "Still there" keeps the report up for another full stretch of its
    kind; "cleared" counts toward hiding it. One vote per angler (a new
    one replaces the old); not on your own report."""
    row = await _active_report(session, report_id)
    if row.user_id == user_id:
        raise HTTPException(status_code=409, detail="you can't vote on your own report")
    now = datetime.now(UTC)
    existing = await session.scalar(
        select(SpotReportVote)
        .where(SpotReportVote.report_id == report_id)
        .where(SpotReportVote.user_id == user_id)
    )
    if existing is None:
        session.add(
            SpotReportVote(
                report_id=report_id,
                user_id=user_id,
                still_there=body.still_there,
                created_at=now,
            )
        )
    else:
        existing.still_there = body.still_there
        existing.created_at = now
    if body.still_there:
        row.expires_at = max(
            _aware(row.expires_at), now + REPORT_KINDS[ReportKind(row.kind)][1]
        )
    await session.commit()
    tally = (await _tallies(session, [report_id]))[report_id]
    return _out(row, tally, user_id, body.still_there)


@router.delete("/v1/reports/{report_id}", status_code=204)
async def delete_report(
    report_id: int,
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
) -> None:
    row = await session.get(SpotReport, report_id)
    # Someone else's report is "not found", never "forbidden".
    if row is None or row.user_id != user_id:
        raise HTTPException(status_code=404, detail="report not found")
    # Taken down, not erased: it lapses now and its note is gone, but it
    # still counts toward today's limit (else post-delete-repost would
    # dodge it). Old lapsed reports are purged when new ones are filed.
    await session.execute(
        delete(SpotReportVote).where(SpotReportVote.report_id == report_id)
    )
    row.expires_at = min(_aware(row.expires_at), datetime.now(UTC))
    row.note = None
    await session.commit()
