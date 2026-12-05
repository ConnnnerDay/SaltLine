"""encrypt permit numbers at rest

Seals every stored permit number with AES-256-GCM
(`app.infra.field_crypto`) and renames `user_permit.number` to
`number_sealed`, so no code path can read a plain-text number by
accident. Needs `PERMIT_ENCRYPTION_KEY_ID`/`PERMIT_ENCRYPTION_KEY` in the
environment when any permits exist; it refuses to run without them rather
than leave numbers readable.

Revision ID: c3f7a1e9b852
Revises: b2e5d9a7c614
Create Date: 2026-12-05 20:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.infra.field_crypto import FieldCipher, is_sealed, keys_from_env, permit_context

# revision identifiers, used by Alembic.
revision: str = "c3f7a1e9b852"
down_revision: str | None = "b2e5d9a7c614"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_permits = sa.table(
    "user_permit",
    sa.column("id", sa.Integer),
    sa.column("user_id", sa.String),
    sa.column("permit_id", sa.String),
    sa.column("number_sealed", sa.String),
)


def _cipher_or_fail(bind: sa.engine.Connection) -> FieldCipher | None:
    count = bind.execute(sa.select(sa.func.count()).select_from(_permits)).scalar_one()
    if count == 0:
        return None
    keys = keys_from_env()
    if not keys:
        raise RuntimeError(
            "user_permit has rows but PERMIT_ENCRYPTION_KEY_ID/PERMIT_ENCRYPTION_KEY "
            "are not set: set them (see apps/api/README.md) and run the migration again"
        )
    return FieldCipher(keys)


def upgrade() -> None:
    op.alter_column("user_permit", "number", new_column_name="number_sealed")
    bind = op.get_bind()
    cipher = _cipher_or_fail(bind)
    if cipher is None:
        return
    rows = bind.execute(
        sa.select(
            _permits.c.id,
            _permits.c.user_id,
            _permits.c.permit_id,
            _permits.c.number_sealed,
        )
    ).all()
    for row in rows:
        if is_sealed(row.number_sealed):
            continue
        bind.execute(
            _permits.update()
            .where(_permits.c.id == row.id)
            .values(
                number_sealed=cipher.seal(
                    row.number_sealed,
                    context=permit_context(row.user_id, row.permit_id),
                )
            )
        )


def downgrade() -> None:
    bind = op.get_bind()
    cipher = _cipher_or_fail(bind)
    if cipher is not None:
        rows = bind.execute(
            sa.select(
                _permits.c.id,
                _permits.c.user_id,
                _permits.c.permit_id,
                _permits.c.number_sealed,
            )
        ).all()
        for row in rows:
            if not is_sealed(row.number_sealed):
                continue
            bind.execute(
                _permits.update()
                .where(_permits.c.id == row.id)
                .values(
                    number_sealed=cipher.open(
                        row.number_sealed,
                        context=permit_context(row.user_id, row.permit_id),
                    )
                )
            )
    op.alter_column("user_permit", "number_sealed", new_column_name="number")
