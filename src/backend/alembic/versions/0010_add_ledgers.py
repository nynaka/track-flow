"""add ledger tables (retrospectives, templates, lessons learned, risks)

Revision ID: 0010_add_ledgers
Revises: 0009_add_work_item_progress
Create Date: 2026-12-03 21:56:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0010_add_ledgers"
down_revision: str | None = "0009_add_work_item_progress"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    existing_tables = set(sa.inspect(bind).get_table_names())

    if "retrospective_templates" not in existing_tables:
        op.create_table(
            "retrospective_templates",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("framework", sa.String(length=32), nullable=False, server_default="kpt"),
            sa.Column("content", sa.Text(), nullable=False, server_default=""),
            sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.CheckConstraint(
                "framework IN ('kpt', 'kpta', 'other')",
                name="ck_retrospective_templates_framework",
            ),
        )

    if "retrospectives" not in existing_tables:
        op.create_table(
            "retrospectives",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "task_id",
                sa.Integer(),
                sa.ForeignKey("tasks.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "template_id",
                sa.Integer(),
                sa.ForeignKey("retrospective_templates.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("framework", sa.String(length=32), nullable=False, server_default="kpt"),
            sa.Column("content", sa.Text(), nullable=False, server_default=""),
            sa.Column("retrospective_date", sa.Date(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.CheckConstraint(
                "framework IN ('kpt', 'kpta', 'other')",
                name="ck_retrospectives_framework",
            ),
        )
        op.create_index("idx_retrospectives_task_id", "retrospectives", ["task_id"])
        op.create_index("idx_retrospectives_template_id", "retrospectives", ["template_id"])

    if "lessons_learned" not in existing_tables:
        op.create_table(
            "lessons_learned",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "task_id",
                sa.Integer(),
                sa.ForeignKey("tasks.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "retrospective_id",
                sa.Integer(),
                sa.ForeignKey("retrospectives.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("category", sa.String(length=64), nullable=False, server_default="general"),
            sa.Column(
                "lesson_type", sa.String(length=32), nullable=False, server_default="failure"
            ),
            sa.Column("situation", sa.Text(), nullable=False, server_default=""),
            sa.Column("root_cause", sa.Text(), nullable=False, server_default=""),
            sa.Column("countermeasure", sa.Text(), nullable=False, server_default=""),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.CheckConstraint(
                "lesson_type IN ('failure', 'success', 'improvement')",
                name="ck_lessons_learned_lesson_type",
            ),
        )
        op.create_index("idx_lessons_learned_task_id", "lessons_learned", ["task_id"])
        op.create_index(
            "idx_lessons_learned_retrospective_id", "lessons_learned", ["retrospective_id"]
        )

    if "risks" not in existing_tables:
        op.create_table(
            "risks",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "task_id",
                sa.Integer(),
                sa.ForeignKey("tasks.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("probability", sa.String(length=16), nullable=False, server_default="medium"),
            sa.Column("impact", sa.String(length=16), nullable=False, server_default="medium"),
            sa.Column("status", sa.String(length=32), nullable=False, server_default="open"),
            sa.Column("mitigation_plan", sa.Text(), nullable=False, server_default=""),
            sa.Column("contingency_plan", sa.Text(), nullable=False, server_default=""),
            sa.Column("due_date", sa.Date(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.CheckConstraint(
                "probability IN ('low', 'medium', 'high')",
                name="ck_risks_probability",
            ),
            sa.CheckConstraint(
                "impact IN ('low', 'medium', 'high')",
                name="ck_risks_impact",
            ),
            sa.CheckConstraint(
                "status IN ('open', 'mitigating', 'occurred', 'closed')",
                name="ck_risks_status",
            ),
        )
        op.create_index("idx_risks_task_id", "risks", ["task_id"])
        op.create_index("idx_risks_status", "risks", ["status"])


def downgrade() -> None:
    bind = op.get_bind()
    existing_tables = set(sa.inspect(bind).get_table_names())

    if "risks" in existing_tables:
        op.drop_index("idx_risks_status", table_name="risks")
        op.drop_index("idx_risks_task_id", table_name="risks")
        op.drop_table("risks")

    if "lessons_learned" in existing_tables:
        op.drop_index("idx_lessons_learned_retrospective_id", table_name="lessons_learned")
        op.drop_index("idx_lessons_learned_task_id", table_name="lessons_learned")
        op.drop_table("lessons_learned")

    if "retrospectives" in existing_tables:
        op.drop_index("idx_retrospectives_template_id", table_name="retrospectives")
        op.drop_index("idx_retrospectives_task_id", table_name="retrospectives")
        op.drop_table("retrospectives")

    if "retrospective_templates" in existing_tables:
        op.drop_table("retrospective_templates")
