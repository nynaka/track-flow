"""add comment tags, kpta actions, comment checks, checklists; drop retrospective templates

Revision ID: 0011_kpta_tags_checklists
Revises: 0010_add_ledgers
Create Date: 2026-12-04 22:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0011_kpta_tags_checklists"
down_revision: str | None = "0010_add_ledgers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    # 1. Add tags column to task_comments and work_item_comments
    if "task_comments" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("task_comments")}
        if "tags" not in cols:
            with op.batch_alter_table("task_comments") as batch_op:
                batch_op.add_column(
                    sa.Column("tags", sa.Text(), nullable=False, server_default="[]")
                )

    if "work_item_comments" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("work_item_comments")}
        if "tags" not in cols:
            with op.batch_alter_table("work_item_comments") as batch_op:
                batch_op.add_column(
                    sa.Column("tags", sa.Text(), nullable=False, server_default="[]")
                )

    # 2. Update retrospectives: drop template_id, deduplicate task_id, add UNIQUE(task_id)
    if "retrospectives" in existing_tables:
        # Ensure at most one retrospective per task_id before adding unique constraint
        rows = bind.execute(
            sa.text(
                "SELECT id, task_id FROM retrospectives "
                "WHERE task_id IS NOT NULL ORDER BY updated_at DESC, id DESC"
            )
        ).fetchall()
        seen_tasks: set[int] = set()
        duplicate_ids: list[int] = []
        for row_id, task_id in rows:
            if task_id in seen_tasks:
                duplicate_ids.append(row_id)
            else:
                seen_tasks.add(task_id)
        for dup_id in duplicate_ids:
            bind.execute(
                sa.text("UPDATE retrospectives SET task_id = NULL WHERE id = :id"),
                {"id": dup_id},
            )

        retro_cols = {c["name"] for c in inspector.get_columns("retrospectives")}
        retro_indexes = {idx["name"] for idx in inspector.get_indexes("retrospectives")}
        retro_uqs = {uq["name"] for uq in inspector.get_unique_constraints("retrospectives")}

        with op.batch_alter_table("retrospectives") as batch_op:
            if "idx_retrospectives_template_id" in retro_indexes:
                batch_op.drop_index("idx_retrospectives_template_id")
            if "template_id" in retro_cols:
                batch_op.drop_column("template_id")
            if "uq_retrospectives_task_id" not in retro_uqs:
                batch_op.create_unique_constraint("uq_retrospectives_task_id", ["task_id"])

    # 3. Drop retrospective_templates
    if "retrospective_templates" in existing_tables:
        op.drop_table("retrospective_templates")

    # 4. Create checklist_items
    if "checklist_items" not in existing_tables:
        op.create_table(
            "checklist_items",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("phase", sa.String(length=64), nullable=False, server_default="requirements"),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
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
            sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.CheckConstraint(
                "phase IN ("
                "'requirements', 'basic_design', 'detailed_design', "
                "'implementation_original', 'implementation_ai', "
                "'automated_test', 'manual_test', 'integration_acceptance_test'"
                ")",
                name="ck_checklist_items_phase",
            ),
        )
        op.create_index("idx_checklist_items_phase", "checklist_items", ["phase"])
        op.create_index("idx_checklist_items_task_id", "checklist_items", ["task_id"])
        op.create_index(
            "idx_checklist_items_retrospective_id", "checklist_items", ["retrospective_id"]
        )

    # 5. Create retrospective_comment_checks
    if "retrospective_comment_checks" not in existing_tables:
        op.create_table(
            "retrospective_comment_checks",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "retrospective_id",
                sa.Integer(),
                sa.ForeignKey("retrospectives.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("comment_type", sa.String(length=32), nullable=False),
            sa.Column("comment_id", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.CheckConstraint(
                "comment_type IN ('task_comment', 'work_item_comment')",
                name="ck_retro_comment_checks_type",
            ),
            sa.UniqueConstraint(
                "retrospective_id",
                "comment_type",
                "comment_id",
                name="uq_retro_comment_checks_unique",
            ),
        )
        op.create_index(
            "idx_retro_comment_checks_retro_id",
            "retrospective_comment_checks",
            ["retrospective_id"],
        )
        op.create_index(
            "idx_retro_comment_checks_comment",
            "retrospective_comment_checks",
            ["comment_type", "comment_id"],
        )

    # 6. Create retrospective_actions
    if "retrospective_actions" not in existing_tables:
        op.create_table(
            "retrospective_actions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column(
                "retrospective_id",
                sa.Integer(),
                sa.ForeignKey("retrospectives.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("title", sa.String(length=255), nullable=False),
            sa.Column("description", sa.Text(), nullable=False, server_default=""),
            sa.Column("targets", sa.Text(), nullable=False, server_default="[]"),
            sa.Column(
                "lesson_registered", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
            sa.Column(
                "risk_registered", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
            sa.Column(
                "checklist_registered", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
            sa.Column(
                "note_reflected", sa.Boolean(), nullable=False, server_default=sa.false()
            ),
            sa.Column(
                "lesson_id",
                sa.Integer(),
                sa.ForeignKey("lessons_learned.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "risk_id",
                sa.Integer(),
                sa.ForeignKey("risks.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column(
                "checklist_item_id",
                sa.Integer(),
                sa.ForeignKey("checklist_items.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        )
        op.create_index(
            "idx_retrospective_actions_retro_id",
            "retrospective_actions",
            ["retrospective_id"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "retrospective_actions" in existing_tables:
        op.drop_index("idx_retrospective_actions_retro_id", table_name="retrospective_actions")
        op.drop_table("retrospective_actions")

    if "retrospective_comment_checks" in existing_tables:
        op.drop_index(
            "idx_retro_comment_checks_comment", table_name="retrospective_comment_checks"
        )
        op.drop_index(
            "idx_retro_comment_checks_retro_id", table_name="retrospective_comment_checks"
        )
        op.drop_table("retrospective_comment_checks")

    if "checklist_items" in existing_tables:
        op.drop_index("idx_checklist_items_retrospective_id", table_name="checklist_items")
        op.drop_index("idx_checklist_items_task_id", table_name="checklist_items")
        op.drop_index("idx_checklist_items_phase", table_name="checklist_items")
        op.drop_table("checklist_items")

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

    if "retrospectives" in existing_tables:
        retro_cols = {c["name"] for c in inspector.get_columns("retrospectives")}
        retro_uqs = {uq["name"] for uq in inspector.get_unique_constraints("retrospectives")}
        with op.batch_alter_table("retrospectives") as batch_op:
            if "uq_retrospectives_task_id" in retro_uqs:
                batch_op.drop_constraint("uq_retrospectives_task_id", type_="unique")
            if "template_id" not in retro_cols:
                batch_op.add_column(
                    sa.Column(
                        "template_id",
                        sa.Integer(),
                        sa.ForeignKey(
                            "retrospective_templates.id",
                            name="fk_retrospectives_template_id",
                            ondelete="SET NULL",
                        ),
                        nullable=True,
                    )
                )
                batch_op.create_index("idx_retrospectives_template_id", ["template_id"])

    if "work_item_comments" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("work_item_comments")}
        if "tags" in cols:
            with op.batch_alter_table("work_item_comments") as batch_op:
                batch_op.drop_column("tags")

    if "task_comments" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("task_comments")}
        if "tags" in cols:
            with op.batch_alter_table("task_comments") as batch_op:
                batch_op.drop_column("tags")
