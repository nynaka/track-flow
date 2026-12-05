"""add deleted_at column to note_folders, notes, and stored_files for trash support

Revision ID: 0013_add_trash_deleted_at
Revises: 0012_add_action_completed
Create Date: 2026-12-05 07:35:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0013_add_trash_deleted_at"
down_revision: str | None = "0012_add_action_completed"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TARGETS: tuple[tuple[str, str], ...] = (
    ("note_folders", "idx_note_folders_deleted_at"),
    ("notes", "idx_notes_deleted_at"),
    ("stored_files", "idx_stored_files_deleted_at"),
)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    for table_name, index_name in _TARGETS:
        if table_name not in existing_tables:
            continue
        cols = {c["name"] for c in inspector.get_columns(table_name)}
        if "deleted_at" not in cols:
            with op.batch_alter_table(table_name) as batch_op:
                batch_op.add_column(
                    sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True)
                )
        existing_indexes = {idx["name"] for idx in inspector.get_indexes(table_name)}
        if index_name not in existing_indexes:
            op.create_index(index_name, table_name, ["deleted_at"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    for table_name, index_name in _TARGETS:
        if table_name not in existing_tables:
            continue
        existing_indexes = {idx["name"] for idx in inspector.get_indexes(table_name)}
        if index_name in existing_indexes:
            op.drop_index(index_name, table_name=table_name)
        cols = {c["name"] for c in inspector.get_columns(table_name)}
        if "deleted_at" in cols:
            with op.batch_alter_table(table_name) as batch_op:
                batch_op.drop_column("deleted_at")
