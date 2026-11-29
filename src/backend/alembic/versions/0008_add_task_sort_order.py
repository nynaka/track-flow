"""add sort_order column to tasks

Revision ID: 0008_add_task_sort_order
Revises: 0007_add_task_archive_state
Create Date: 2026-11-29 13:55:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0008_add_task_sort_order"
down_revision: str | None = "0007_add_task_archive_state"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {col["name"] for col in inspector.get_columns("tasks")}
    if "sort_order" not in cols:
        with op.batch_alter_table("tasks") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "sort_order",
                    sa.Integer(),
                    nullable=False,
                    server_default="0",
                )
            )
            batch_op.create_index("idx_tasks_sort_order", ["sort_order"])


def downgrade() -> None:
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.drop_index("idx_tasks_sort_order")
        batch_op.drop_column("sort_order")
