"""add is_completed column to retrospective_actions

Revision ID: 0012_add_action_completed
Revises: 0011_kpta_tags_checklists
Create Date: 2026-12-04 22:25:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_add_action_completed"
down_revision: str | None = "0011_kpta_tags_checklists"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "retrospective_actions" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("retrospective_actions")}
        if "is_completed" not in cols:
            with op.batch_alter_table("retrospective_actions") as batch_op:
                batch_op.add_column(
                    sa.Column(
                        "is_completed",
                        sa.Boolean(),
                        nullable=False,
                        server_default=sa.false(),
                    )
                )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "retrospective_actions" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("retrospective_actions")}
        if "is_completed" in cols:
            with op.batch_alter_table("retrospective_actions") as batch_op:
                batch_op.drop_column("is_completed")
