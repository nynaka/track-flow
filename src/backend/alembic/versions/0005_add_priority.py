"""add priority columns to tasks and work_items

Revision ID: 0005_add_priority
Revises: 0004_add_task_attachments
Create Date: 2026-11-29 07:10:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_add_priority"
down_revision: str | None = "0004_add_task_attachments"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PRIORITY_CHECK = "priority IN ('highest', 'high', 'normal', 'low')"


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)

    task_cols = {col["name"] for col in inspector.get_columns("tasks")}
    if "priority" not in task_cols:
        with op.batch_alter_table("tasks") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "priority",
                    sa.String(length=16),
                    nullable=False,
                    server_default="normal",
                )
            )
            batch_op.create_check_constraint("ck_tasks_priority", PRIORITY_CHECK)
            batch_op.create_index("idx_tasks_priority", ["priority"])

    wi_cols = {col["name"] for col in inspector.get_columns("work_items")}
    if "priority" not in wi_cols:
        with op.batch_alter_table("work_items") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "priority",
                    sa.String(length=16),
                    nullable=False,
                    server_default="normal",
                )
            )
            batch_op.create_check_constraint("ck_work_items_priority", PRIORITY_CHECK)
            batch_op.create_index("idx_work_items_priority", ["priority"])


def downgrade() -> None:
    with op.batch_alter_table("work_items") as batch_op:
        batch_op.drop_index("idx_work_items_priority")
        batch_op.drop_constraint("ck_work_items_priority", type_="check")
        batch_op.drop_column("priority")

    with op.batch_alter_table("tasks") as batch_op:
        batch_op.drop_index("idx_tasks_priority")
        batch_op.drop_constraint("ck_tasks_priority", type_="check")
        batch_op.drop_column("priority")
