"""create user_permit table

Revision ID: a1f4c2d8e391
Revises: f6d3b9c5e128
Create Date: 2026-12-01 03:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a1f4c2d8e391"
down_revision: str | None = "f6d3b9c5e128"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_permit",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("permit_id", sa.String(), nullable=False),
        sa.Column("number", sa.String(), nullable=False),
        sa.Column("expires_on", sa.Date(), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "permit_id"),
    )
    op.create_index(
        op.f("ix_user_permit_user_id"), "user_permit", ["user_id"], unique=False
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_user_permit_user_id"), table_name="user_permit")
    op.drop_table("user_permit")
