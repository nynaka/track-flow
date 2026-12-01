"""add progress column to work_items

Revision ID: 0009_add_work_item_progress
Revises: 0008_add_task_sort_order
Create Date: 2026-12-01 21:38:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0009_add_work_item_progress"
down_revision: str | None = "0008_add_task_sort_order"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {col["name"] for col in inspector.get_columns("work_items")}
    if "progress" not in cols:
        with op.batch_alter_table("work_items") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "progress",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                )
            )
            batch_op.create_check_constraint(
                "ck_work_items_progress",
                "progress >= 0 AND progress <= 100",
            )


def downgrade() -> None:
    with op.batch_alter_table("work_items") as batch_op:
        batch_op.drop_constraint("ck_work_items_progress", type_="check")
        batch_op.drop_column("progress")
