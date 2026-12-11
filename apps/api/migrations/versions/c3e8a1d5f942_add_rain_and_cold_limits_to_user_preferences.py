"""add rain and cold comfort limits to user_preferences

Comfort limits beyond wind and surf (the rain chance that rules a day
out, the coldest daytime high someone fishes in), and whether they
usually keep fish to eat.

Revision ID: c3e8a1d5f942
Revises: a9c4e2f7b513
Create Date: 2026-12-11 18:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3e8a1d5f942"
down_revision: str | None = "a9c4e2f7b513"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "user_preferences", sa.Column("rain_limit_pct", sa.Integer(), nullable=True)
    )
    op.add_column(
        "user_preferences", sa.Column("min_air_temp_f", sa.Float(), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("user_preferences", "min_air_temp_f")
    op.drop_column("user_preferences", "rain_limit_pct")
