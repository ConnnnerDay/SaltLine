"""add fog limit, keep-or-release, tackle and sight fishing to user_preferences

Hours the forecast gives visibility under `min_visibility_nm` are left
out of the angler's best window and named; hour by hour, never the day.
`keep_fish` is whether they keep fish to eat (KeepFish values),
`tackle` the heaviest rod and line they usually bring (Tackle values), and
`sight_fishing` whether they sight fish.

Revision ID: e5b7d2c9a184
Revises: c3e8a1d5f942
Create Date: 2026-12-13 23:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5b7d2c9a184"
down_revision: str | None = "c3e8a1d5f942"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "user_preferences", sa.Column("min_visibility_nm", sa.Float(), nullable=True)
    )
    op.add_column(
        "user_preferences", sa.Column("keep_fish", sa.String(), nullable=True)
    )
    op.add_column("user_preferences", sa.Column("tackle", sa.String(), nullable=True))
    op.add_column(
        "user_preferences", sa.Column("sight_fishing", sa.Boolean(), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("user_preferences", "sight_fishing")
    op.drop_column("user_preferences", "tackle")
    op.drop_column("user_preferences", "keep_fish")
    op.drop_column("user_preferences", "min_visibility_nm")
