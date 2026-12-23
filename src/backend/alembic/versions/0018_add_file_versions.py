"""add stored_file_versions table and relax stored_files hash uniqueness

Revision ID: 0018_add_file_versions
Revises: 0017_add_app_settings
Create Date: 2026-12-23 22:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018_add_file_versions"
down_revision: str | None = "0017_add_app_settings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "stored_file_versions" not in existing_tables:
        op.create_table(
            "stored_file_versions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "file_id",
                sa.Integer(),
                sa.ForeignKey("stored_files.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("version_number", sa.Integer(), nullable=False),
            sa.Column("sha256_hash", sa.String(length=64), nullable=False),
            sa.Column("stored_path", sa.String(length=255), nullable=False),
            sa.Column("original_filename", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("content_type", sa.String(length=128), nullable=False),
            sa.Column("file_size", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint(
                "file_id", "version_number", name="uq_stored_file_versions_file_ver"
            ),
        )
        op.create_index("idx_stored_file_versions_file_id", "stored_file_versions", ["file_id"])
        op.create_index(
            "idx_stored_file_versions_stored_path", "stored_file_versions", ["stored_path"]
        )

    if "stored_files" in existing_tables:
        unique_constraints = inspector.get_unique_constraints("stored_files")
        has_unique_hash = any(
            set(uc.get("column_names") or []) == {"sha256_hash"} for uc in unique_constraints
        )
        has_unique_path = any(
            set(uc.get("column_names") or []) == {"stored_path"} for uc in unique_constraints
        )
        if has_unique_hash or has_unique_path:
            # Rebuild stored_files without unique constraints on sha256_hash / stored_path
            # so versioned files and restorations can share content-addressable blobs safely.
            naming_convention = {
                "uq": "uq_%(table_name)s_%(column_0_name)s",
            }
            with op.batch_alter_table(
                "stored_files",
                recreate="always",
                naming_convention=naming_convention,
            ) as batch_op:
                for uc in unique_constraints:
                    cols = set(uc.get("column_names") or [])
                    if cols == {"sha256_hash"}:
                        batch_op.drop_constraint(
                            uc.get("name") or "uq_stored_files_sha256_hash",
                            type_="unique",
                        )
                    elif cols == {"stored_path"}:
                        batch_op.drop_constraint(
                            uc.get("name") or "uq_stored_files_stored_path",
                            type_="unique",
                        )

        # Re-inspect indexes after potential batch rebuild
        inspector = sa.inspect(bind)
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("stored_files")}
        if "idx_stored_files_sha256_hash" not in existing_indexes:
            op.create_index("idx_stored_files_sha256_hash", "stored_files", ["sha256_hash"])
        if "idx_stored_files_stored_path" not in existing_indexes:
            op.create_index("idx_stored_files_stored_path", "stored_files", ["stored_path"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "stored_file_versions" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("stored_file_versions")}
        if "idx_stored_file_versions_stored_path" in existing_indexes:
            op.drop_index("idx_stored_file_versions_stored_path", table_name="stored_file_versions")
        if "idx_stored_file_versions_file_id" in existing_indexes:
            op.drop_index("idx_stored_file_versions_file_id", table_name="stored_file_versions")
        op.drop_table("stored_file_versions")

    if "stored_files" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("stored_files")}
        if "idx_stored_files_stored_path" in existing_indexes:
            op.drop_index("idx_stored_files_stored_path", table_name="stored_files")
        if "idx_stored_files_sha256_hash" in existing_indexes:
            op.drop_index("idx_stored_files_sha256_hash", table_name="stored_files")
