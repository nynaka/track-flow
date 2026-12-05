"""add note_versions table for note version history

Revision ID: 0014_add_note_versions
Revises: 0013_add_trash_deleted_at
Create Date: 2026-12-05 07:55:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0014_add_note_versions"
down_revision: str | None = "0013_add_trash_deleted_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "note_versions" not in existing_tables:
        op.create_table(
            "note_versions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "note_id",
                sa.Integer(),
                sa.ForeignKey("notes.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("version_number", sa.Integer(), nullable=False),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("content", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("note_id", "version_number", name="uq_note_versions_note_ver"),
        )
        op.create_index("idx_note_versions_note_id", "note_versions", ["note_id"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "note_versions" in existing_tables:
        existing_indexes = {idx["name"] for idx in inspector.get_indexes("note_versions")}
        if "idx_note_versions_note_id" in existing_indexes:
            op.drop_index("idx_note_versions_note_id", table_name="note_versions")
        op.drop_table("note_versions")
