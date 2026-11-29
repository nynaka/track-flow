"""add description column to stored_files

Revision ID: 0006_add_stored_file_description
Revises: 0005_add_priority
Create Date: 2026-11-29 07:47:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006_add_stored_file_description"
down_revision: str | None = "0005_add_priority"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {col["name"] for col in inspector.get_columns("stored_files")}
    if "description" not in cols:
        with op.batch_alter_table("stored_files") as batch_op:
            batch_op.add_column(
                sa.Column("description", sa.Text(), nullable=False, server_default="")
            )


def downgrade() -> None:
    with op.batch_alter_table("stored_files") as batch_op:
        batch_op.drop_column("description")
