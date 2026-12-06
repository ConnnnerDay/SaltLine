"""encrypt catch spots and notes at rest

Seals each catch's spot id (a dropped pin is an exact position) and notes
with AES-256-GCM (`app.infra.field_crypto`), renaming the columns to
`location_sealed`/`notes_sealed` so no code reads a plain value by
accident. Needs `FIELD_ENCRYPTION_KEY_ID`/`FIELD_ENCRYPTION_KEY` when any
catches exist; refuses to run without them rather than leave them
readable.

Revision ID: e8a4c1f6b375
Revises: c3f7a1e9b852
Create Date: 2026-12-06 04:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.domain.catches import catch_context
from app.infra.field_crypto import FieldCipher, is_sealed, keys_from_env

# revision identifiers, used by Alembic.
revision: str = "e8a4c1f6b375"
down_revision: str | None = "c3f7a1e9b852"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_catches = sa.table(
    "catch_entry",
    sa.column("id", sa.Integer),
    sa.column("user_id", sa.String),
    sa.column("location_sealed", sa.String),
    sa.column("notes_sealed", sa.String),
)
_FIELDS = (("location", "location_sealed"), ("notes", "notes_sealed"))


def _cipher_or_fail(bind: sa.engine.Connection) -> FieldCipher | None:
    count = bind.execute(sa.select(sa.func.count()).select_from(_catches)).scalar_one()
    if count == 0:
        return None
    keys = keys_from_env()
    if not keys:
        raise RuntimeError(
            "catch_entry has rows but FIELD_ENCRYPTION_KEY_ID/FIELD_ENCRYPTION_KEY "
            "are not set: set them (see apps/api/README.md) and run the migration again"
        )
    return FieldCipher(keys)


def _rewrite(bind: sa.engine.Connection, cipher: FieldCipher, *, seal: bool) -> None:
    rows = bind.execute(
        sa.select(
            _catches.c.id,
            _catches.c.user_id,
            _catches.c.location_sealed,
            _catches.c.notes_sealed,
        )
    ).all()
    for row in rows:
        values: dict[str, str] = {}
        for field, column in _FIELDS:
            stored = getattr(row, column)
            if stored is None or is_sealed(stored) == seal:
                continue
            context = catch_context(row.user_id, field)
            values[column] = (
                cipher.seal(stored, context=context)
                if seal
                else cipher.open(stored, context=context)
            )
        if values:
            bind.execute(
                _catches.update().where(_catches.c.id == row.id).values(**values)
            )


def upgrade() -> None:
    op.alter_column("catch_entry", "location_id", new_column_name="location_sealed")
    op.alter_column("catch_entry", "notes", new_column_name="notes_sealed")
    bind = op.get_bind()
    cipher = _cipher_or_fail(bind)
    if cipher is not None:
        _rewrite(bind, cipher, seal=True)


def downgrade() -> None:
    bind = op.get_bind()
    cipher = _cipher_or_fail(bind)
    if cipher is not None:
        _rewrite(bind, cipher, seal=False)
    op.alter_column("catch_entry", "notes_sealed", new_column_name="notes")
    op.alter_column("catch_entry", "location_sealed", new_column_name="location_id")
