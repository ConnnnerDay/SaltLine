"""add fishing_methods to user_preferences

How someone fishes (bottom, float, casting, jigging, trolling, drifting),
alongside where (fishing_types): it picks the rigs and knots they see.

Revision ID: a9c4e2f7b513
Revises: f1b7d3e9a246
Create Date: 2026-12-06 16:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a9c4e2f7b513"
down_revision: str | None = "f1b7d3e9a246"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "user_preferences", sa.Column("fishing_methods", sa.JSON(), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("user_preferences", "fishing_methods")
