"""add task_attachments table

Revision ID: 0004_add_task_attachments
Revises: 0003_add_notes_and_folders
Create Date: 2026-11-28 21:10:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_add_task_attachments"
down_revision: str | None = "0003_add_notes_and_folders"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    existing_tables = set(sa.inspect(bind).get_table_names())

    if "task_attachments" not in existing_tables:
        op.create_table(
            "task_attachments",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "task_id",
                sa.Integer(),
                sa.ForeignKey("tasks.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "file_id",
                sa.Integer(),
                sa.ForeignKey("stored_files.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column("display_filename", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("task_id", "file_id", name="uq_task_attachments_task_file"),
        )
        op.create_index("idx_task_attachments_task_id", "task_attachments", ["task_id"])
        op.create_index("idx_task_attachments_file_id", "task_attachments", ["file_id"])


def downgrade() -> None:
    op.drop_index("idx_task_attachments_file_id", table_name="task_attachments")
    op.drop_index("idx_task_attachments_task_id", table_name="task_attachments")
    op.drop_table("task_attachments")
