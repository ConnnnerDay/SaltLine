"""`/v1/me/permits`: the signed-in angler's permits on file (see
`app.domain.permits`), plus `/v1/permits`, the public catalog of permits
that can be added. Same posture as saved locations: every per-user route
needs a real `user_id`, and a row that isn't the caller's is a 404."""

from __future__ import annotations

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AppState, get_db_session, require_authenticated_user_id
from app.api.internal_auth import require_internal_signature
from app.domain.guidance import load_permit_catalog
from app.domain.limits import MAX_PERMITS, ensure_under_cap
from app.domain.permits import (
    CatalogPermit,
    PermitIn,
    PermitOut,
    UserPermit,
    held_permit_ids,
    open_number,
    permit_out,
)
from app.infra.field_crypto import FieldCipher, get_permit_cipher, permit_context

_logger = logging.getLogger(__name__)

router = APIRouter(
    tags=["permits"],
    dependencies=[Depends(require_internal_signature)],
)


def _today() -> datetime:
    return datetime.now(UTC)


@router.get("/v1/permits")
async def list_permit_catalog() -> list[CatalogPermit]:
    return [CatalogPermit.model_validate(p) for p in load_permit_catalog().values()]


@router.get("/v1/me/permits")
async def list_my_permits(
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
    cipher: FieldCipher | None = Depends(get_permit_cipher),  # noqa: B008
) -> list[PermitOut]:
    today = _today().date()
    rows = (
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
    return [permit_out(row, open_number(row, cipher), today) for row in rows]


@router.post("/v1/me/permits", status_code=201)
async def add_permit(
    body: PermitIn,
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
    cipher: FieldCipher | None = Depends(get_permit_cipher),  # noqa: B008
) -> PermitOut:
    # Never store a number in plain text: no key, no save.
    if cipher is None:
        _logger.error(
            "PERMIT_ENCRYPTION_KEY is not configured; refusing to store a permit"
        )
        raise HTTPException(
            status_code=503, detail="permits can't be saved right now: try again later"
        )
    await ensure_under_cap(session, UserPermit, user_id, MAX_PERMITS, "permits")
    row = UserPermit(
        user_id=user_id,
        permit_id=body.permit_id,
        number_sealed=cipher.seal(
            body.number, context=permit_context(user_id, body.permit_id)
        ),
        expires_on=body.expires_on,
        added_at=_today(),
    )
    session.add(row)
    try:
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=409,
            detail="that permit is already on file: remove it to replace it",
        ) from exc
    await session.refresh(row)
    return permit_out(row, body.number, _today().date())


@router.delete("/v1/me/permits/{permit_row_id}", status_code=204)
async def delete_permit(
    permit_row_id: int,
    user_id: str = Depends(require_authenticated_user_id),
    session: AsyncSession = Depends(get_db_session),  # noqa: B008
) -> None:
    row = await session.get(UserPermit, permit_row_id)
    # 404 whether it doesn't exist or isn't this user's: never confirms
    # another angler's row ids.
    if row is None or row.user_id != user_id:
        raise HTTPException(status_code=404, detail="permit not found")
    await session.delete(row)
    await session.commit()


async def load_held_permits(
    user_id: str | None, state: AppState
) -> frozenset[str] | None:
    """The permit ids *user_id* holds today; None when signed out or on
    any failure (the forecast never fails over permits)."""
    if not user_id or state.db_sessionmaker is None:
        return None
    try:
        async with state.db_sessionmaker() as session:
            rows = (
                (
                    await session.execute(
                        select(UserPermit).where(UserPermit.user_id == user_id)
                    )
                )
                .scalars()
                .all()
            )
    except Exception:
        _logger.warning("could not load permits", exc_info=True)
        return None
    return held_permit_ids(list(rows), _today().date())
