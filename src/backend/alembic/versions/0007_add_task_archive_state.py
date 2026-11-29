"""add archive_state column to tasks

Revision ID: 0007_add_task_archive_state
Revises: 0006_add_stored_file_description
Create Date: 2026-11-29 13:31:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0007_add_task_archive_state"
down_revision: str | None = "0006_add_stored_file_description"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ARCHIVE_STATE_CHECK = "archive_state IN ('active', 'archive', 'deep_archive')"


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {col["name"] for col in inspector.get_columns("tasks")}
    if "archive_state" not in cols:
        with op.batch_alter_table("tasks") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "archive_state",
                    sa.String(length=16),
                    nullable=False,
                    server_default="active",
                )
            )
            batch_op.create_check_constraint("ck_tasks_archive_state", ARCHIVE_STATE_CHECK)
            batch_op.create_index("idx_tasks_archive_state", ["archive_state"])


def downgrade() -> None:
    with op.batch_alter_table("tasks") as batch_op:
        batch_op.drop_index("idx_tasks_archive_state")
        batch_op.drop_constraint("ck_tasks_archive_state", type_="check")
        batch_op.drop_column("archive_state")
