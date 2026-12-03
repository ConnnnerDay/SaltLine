"""add theme to user_preferences

Revision ID: b2e5d9a7c614
Revises: a1f4c2d8e391
Create Date: 2026-12-03 16:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b2e5d9a7c614"
down_revision: str | None = "a1f4c2d8e391"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("user_preferences", sa.Column("theme", sa.String(), nullable=True))


def downgrade() -> None:
    op.drop_column("user_preferences", "theme")
