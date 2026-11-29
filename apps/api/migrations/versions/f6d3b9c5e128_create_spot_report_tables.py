"""create spot_report and spot_report_vote tables

Revision ID: f6d3b9c5e128
Revises: e5c2a8b4d017
Create Date: 2026-11-29 03:00:00.000000

"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f6d3b9c5e128"
down_revision: str | None = "e5c2a8b4d017"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "spot_report",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("location_id", sa.String(), nullable=False),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("note", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_spot_report_user_id"), "spot_report", ["user_id"], unique=False
    )
    op.create_index(
        op.f("ix_spot_report_location_id"), "spot_report", ["location_id"], unique=False
    )
    op.create_index(
        op.f("ix_spot_report_expires_at"), "spot_report", ["expires_at"], unique=False
    )
    op.create_table(
        "spot_report_vote",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("report_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("still_there", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["report_id"], ["spot_report.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("report_id", "user_id"),
    )
    op.create_index(
        op.f("ix_spot_report_vote_report_id"),
        "spot_report_vote",
        ["report_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_spot_report_vote_user_id"),
        "spot_report_vote",
        ["user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(op.f("ix_spot_report_vote_user_id"), table_name="spot_report_vote")
    op.drop_index(op.f("ix_spot_report_vote_report_id"), table_name="spot_report_vote")
    op.drop_table("spot_report_vote")
    op.drop_index(op.f("ix_spot_report_expires_at"), table_name="spot_report")
    op.drop_index(op.f("ix_spot_report_location_id"), table_name="spot_report")
    op.drop_index(op.f("ix_spot_report_user_id"), table_name="spot_report")
    op.drop_table("spot_report")
