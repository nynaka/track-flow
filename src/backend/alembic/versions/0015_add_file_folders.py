"""add file_folders table and stored_files.folder_id

Revision ID: 0015_add_file_folders
Revises: 0014_add_note_versions
Create Date: 2026-12-05 10:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015_add_file_folders"
down_revision: str | None = "0014_add_note_versions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "file_folders" not in existing_tables:
        op.create_table(
            "file_folders",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "parent_id",
                sa.Integer(),
                sa.ForeignKey("file_folders.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index("idx_file_folders_parent_id", "file_folders", ["parent_id"])
        op.create_index("idx_file_folders_deleted_at", "file_folders", ["deleted_at"])

    if "stored_files" in existing_tables:
        cols = {col["name"] for col in inspector.get_columns("stored_files")}
        if "folder_id" not in cols:
            with op.batch_alter_table("stored_files") as batch_op:
                batch_op.add_column(
                    sa.Column("folder_id", sa.Integer(), nullable=True),
                )
                batch_op.create_foreign_key(
                    "fk_stored_files_folder_id_file_folders",
                    "file_folders",
                    ["folder_id"],
                    ["id"],
                    ondelete="SET NULL",
                )
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("stored_files")}
        if "idx_stored_files_folder_id" not in existing_indexes:
            op.create_index("idx_stored_files_folder_id", "stored_files", ["folder_id"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "stored_files" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("stored_files")}
        if "idx_stored_files_folder_id" in existing_indexes:
            op.drop_index("idx_stored_files_folder_id", table_name="stored_files")
        cols = {col["name"] for col in inspector.get_columns("stored_files")}
        if "folder_id" in cols:
            with op.batch_alter_table("stored_files") as batch_op:
                batch_op.drop_column("folder_id")

    if "file_folders" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("file_folders")}
        if "idx_file_folders_deleted_at" in existing_indexes:
            op.drop_index("idx_file_folders_deleted_at", table_name="file_folders")
        if "idx_file_folders_parent_id" in existing_indexes:
            op.drop_index("idx_file_folders_parent_id", table_name="file_folders")
        op.drop_table("file_folders")
