"""offshore boat becomes inshore boat in user_preferences

The "Offshore boat" choice is gone: the app is for inshore fishing.
Anyone who chose it is moved to "inshore" (once) in `fishing_types`, and
a legacy `fishing_style` of "offshore" reads "inshore" too.

Revision ID: a7c2e4f8b913
Revises: e5b7d2c9a184
Create Date: 2026-12-14 03:00:00.000000

"""

from __future__ import annotations

import json
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7c2e4f8b913"
down_revision: str | None = "e5b7d2c9a184"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TABLE = "forecast.user_preferences"


def upgrade() -> None:
    bind = op.get_bind()
    rows = bind.execute(
        sa.text(
            f"SELECT user_id, fishing_types FROM {_TABLE} "
            "WHERE CAST(fishing_types AS TEXT) LIKE '%offshore%'"
        )
    ).fetchall()
    for user_id, raw in rows:
        kinds = json.loads(raw) if isinstance(raw, str) else raw
        if not isinstance(kinds, list):
            continue
        fixed: list[str] = []
        for kind in kinds:
            kind = "inshore" if kind == "offshore" else kind
            if kind not in fixed:
                fixed.append(kind)
        bind.execute(
            sa.text(
                f"UPDATE {_TABLE} SET fishing_types = CAST(:kinds AS JSON) "
                "WHERE user_id = :user_id"
            ),
            {"kinds": json.dumps(fixed), "user_id": user_id},
        )
    bind.execute(
        sa.text(
            f"UPDATE {_TABLE} SET fishing_style = 'inshore' "
            "WHERE fishing_style = 'offshore'"
        )
    )


def downgrade() -> None:
    # One-way: who chose "offshore" before isn't kept.
    pass
