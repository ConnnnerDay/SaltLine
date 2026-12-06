"""encrypt saved spots, alert spots and the home spot at rest

A dropped pin (`pt_<lat>_<lng>`) is an exact position, and a saved or home
spot says where someone fishes or lives. Seals the location id in
`saved_location`, `alert_rule` and `user_preferences` with AES-256-GCM
(`app.domain.location_refs`). Saved spots and alerts are one per user per
spot: their unique constraint moves to `location_index`, a keyed
fingerprint, so the database still enforces it without reading the spot.

Needs `FIELD_ENCRYPTION_KEY_ID`/`FIELD_ENCRYPTION_KEY` when any of these
rows exist; refuses to run without them rather than leave spots readable.

Revision ID: f1b7d3e9a246
Revises: e8a4c1f6b375
Create Date: 2026-12-06 05:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.domain.alerts import ALERT_TABLE
from app.domain.location_refs import open_location, seal_location
from app.domain.preferences import PREFS_TABLE
from app.domain.saved_locations import TABLE as SAVED_TABLE
from app.infra.field_crypto import FieldCipher, is_sealed, keys_from_env

# revision identifiers, used by Alembic.
revision: str = "f1b7d3e9a246"
down_revision: str | None = "e8a4c1f6b375"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_INDEXED = (SAVED_TABLE, ALERT_TABLE)


def _cipher_or_fail(bind: sa.engine.Connection) -> FieldCipher | None:
    total = sum(
        bind.execute(sa.text(f"SELECT count(*) FROM {table}")).scalar_one()
        for table in (SAVED_TABLE, ALERT_TABLE, PREFS_TABLE)
    )
    if total == 0:
        return None
    keys = keys_from_env()
    if not keys:
        raise RuntimeError(
            "saved spots, alerts or preferences exist but FIELD_ENCRYPTION_KEY_ID/"
            "FIELD_ENCRYPTION_KEY are not set: set them (see apps/api/README.md) and "
            "run the migration again"
        )
    return FieldCipher(keys)


def upgrade() -> None:
    bind = op.get_bind()
    cipher = _cipher_or_fail(bind)

    for table in _INDEXED:
        op.drop_constraint(f"{table}_user_id_location_id_key", table, type_="unique")
        op.alter_column(table, "location_id", new_column_name="location_sealed")
        op.add_column(table, sa.Column("location_index", sa.String(), nullable=True))
        if cipher is not None:
            rows = bind.execute(
                sa.text(f"SELECT id, user_id, location_sealed FROM {table}")
            ).all()
            for row in rows:
                if is_sealed(row.location_sealed):
                    continue
                sealed, index = seal_location(
                    cipher, table, row.user_id, row.location_sealed
                )
                bind.execute(
                    sa.text(
                        f"UPDATE {table} SET location_sealed = :s, location_index = :i "
                        "WHERE id = :id"
                    ),
                    {"s": sealed, "i": index, "id": row.id},
                )
        op.alter_column(table, "location_index", nullable=False)
        op.create_unique_constraint(
            f"{table}_user_id_location_index_key", table, ["user_id", "location_index"]
        )

    op.alter_column(
        PREFS_TABLE, "default_location_id", new_column_name="default_location_sealed"
    )
    if cipher is not None:
        rows = bind.execute(
            sa.text(
                f"SELECT user_id, default_location_sealed FROM {PREFS_TABLE} "
                "WHERE default_location_sealed IS NOT NULL"
            )
        ).all()
        for row in rows:
            if is_sealed(row.default_location_sealed):
                continue
            sealed, _ = seal_location(
                cipher, PREFS_TABLE, row.user_id, row.default_location_sealed
            )
            bind.execute(
                sa.text(
                    f"UPDATE {PREFS_TABLE} SET default_location_sealed = :s "
                    "WHERE user_id = :u"
                ),
                {"s": sealed, "u": row.user_id},
            )


def downgrade() -> None:
    bind = op.get_bind()
    cipher = _cipher_or_fail(bind)

    if cipher is not None:
        rows = bind.execute(
            sa.text(
                f"SELECT user_id, default_location_sealed FROM {PREFS_TABLE} "
                "WHERE default_location_sealed IS NOT NULL"
            )
        ).all()
        for row in rows:
            opened = open_location(
                cipher, PREFS_TABLE, row.user_id, row.default_location_sealed
            )
            bind.execute(
                sa.text(
                    f"UPDATE {PREFS_TABLE} SET default_location_sealed = :s "
                    "WHERE user_id = :u"
                ),
                {"s": opened, "u": row.user_id},
            )
    op.alter_column(
        PREFS_TABLE, "default_location_sealed", new_column_name="default_location_id"
    )

    for table in _INDEXED:
        op.drop_constraint(f"{table}_user_id_location_index_key", table, type_="unique")
        if cipher is not None:
            rows = bind.execute(
                sa.text(f"SELECT id, user_id, location_sealed FROM {table}")
            ).all()
            for row in rows:
                opened = open_location(cipher, table, row.user_id, row.location_sealed)
                if opened is None:
                    raise RuntimeError(f"can't open {table} row {row.id} to downgrade")
                bind.execute(
                    sa.text(f"UPDATE {table} SET location_sealed = :s WHERE id = :id"),
                    {"s": opened, "id": row.id},
                )
        op.drop_column(table, "location_index")
        op.alter_column(table, "location_sealed", new_column_name="location_id")
        op.create_unique_constraint(
            f"{table}_user_id_location_id_key", table, ["user_id", "location_id"]
        )
