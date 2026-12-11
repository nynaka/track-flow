"""add is_favorite column to notes

Revision ID: 0016_add_note_is_favorite
Revises: 0015_add_file_folders
Create Date: 2026-12-11 21:50:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0016_add_note_is_favorite"
down_revision: str | None = "0015_add_file_folders"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_columns = {c["name"] for c in inspector.get_columns("notes")}
    if "is_favorite" not in existing_columns:
        with op.batch_alter_table("notes") as batch_op:
            batch_op.add_column(
                sa.Column("is_favorite", sa.Boolean(), nullable=False, server_default=sa.false())
            )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_columns = {c["name"] for c in inspector.get_columns("notes")}
    if "is_favorite" in existing_columns:
        with op.batch_alter_table("notes") as batch_op:
            batch_op.drop_column("is_favorite")
