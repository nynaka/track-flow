"""add note folders and notes tables

Revision ID: 0003_add_notes_and_folders
Revises: 0002_add_task_status
Create Date: 2026-11-28 09:48:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003_add_notes_and_folders"
down_revision: str | None = "0002_add_task_status"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    existing_tables = set(sa.inspect(bind).get_table_names())

    if "note_folders" not in existing_tables:
        op.create_table(
            "note_folders",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "parent_id",
                sa.Integer(),
                sa.ForeignKey("note_folders.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("idx_note_folders_parent_id", "note_folders", ["parent_id"])

    if "notes" not in existing_tables:
        op.create_table(
            "notes",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "folder_id",
                sa.Integer(),
                sa.ForeignKey("note_folders.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("content", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("idx_notes_folder_id", "notes", ["folder_id"])


def downgrade() -> None:
    op.drop_index("idx_notes_folder_id", table_name="notes")
    op.drop_table("notes")
    op.drop_index("idx_note_folders_parent_id", table_name="note_folders")
    op.drop_table("note_folders")
