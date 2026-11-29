"""add task status column

Revision ID: 0002_add_task_status
Revises: 0001_initial_schema
Create Date: 2026-11-28 08:40:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_add_task_status"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.add_column(
            sa.Column(
                "status",
                sa.String(length=32),
                nullable=False,
                server_default="in_progress",
            )
        )
        batch_op.create_check_constraint(
            "ck_tasks_status",
            "status IN ('new', 'in_progress', 'completed', 'on_hold', 'deferred')",
        )
        batch_op.create_index("idx_tasks_status", ["status"])

    with op.batch_alter_table("tasks") as batch_op:
        batch_op.alter_column("status", server_default="new")


def downgrade() -> None:
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.drop_index("idx_tasks_status")
        batch_op.drop_constraint("ck_tasks_status", type_="check")
        batch_op.drop_column("status")
