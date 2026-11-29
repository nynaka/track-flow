from datetime import date
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from app.models.comment import TaskComment, WorkItemComment
from app.models.file import StoredFile, WorkItemAttachment
from app.models.task import Task
from app.models.work_item import WorkItem
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session


def test_sqlite_pragmas_enabled(db_session: Session) -> None:
    fk = db_session.execute(text("PRAGMA foreign_keys;")).scalar_one()
    journal_mode = db_session.execute(text("PRAGMA journal_mode;")).scalar_one()
    assert fk == 1
    assert str(journal_mode).lower() == "wal"


def test_task_parent_delete_sets_child_parent_null(db_session: Session) -> None:
    parent = Task(title="Parent Task", description="Parent desc")
    db_session.add(parent)
    db_session.flush()

    child = Task(title="Child Task", parent_id=parent.id)
    db_session.add(child)
    db_session.commit()

    db_session.delete(parent)
    db_session.commit()
    db_session.expire_all()

    refreshed_child = db_session.get(Task, child.id)
    assert refreshed_child is not None
    assert refreshed_child.parent_id is None


def test_work_item_date_check_constraints(db_session: Session) -> None:
    task = Task(title="Task")
    db_session.add(task)
    db_session.flush()

    invalid_planned = WorkItem(
        task_id=task.id,
        title="Bad Planned",
        planned_start_date=date(2026, 5, 10),
        planned_end_date=date(2026, 5, 1),
    )
    db_session.add(invalid_planned)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    task = Task(title="Task 2")
    db_session.add(task)
    db_session.flush()
    invalid_actual = WorkItem(
        task_id=task.id,
        title="Bad Actual",
        actual_start_date=date(2026, 6, 10),
        actual_end_date=date(2026, 6, 1),
    )
    db_session.add(invalid_actual)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_attachment_unique_and_restrict_constraints(db_session: Session) -> None:
    task = Task(title="Task")
    db_session.add(task)
    db_session.flush()
    item = WorkItem(task_id=task.id, title="Item")
    db_session.add(item)
    stored = StoredFile(
        sha256_hash="a" * 64,
        stored_path="aa/aa/" + "a" * 64,
        original_filename="doc.pdf",
        content_type="application/pdf",
        file_size=123,
    )
    db_session.add(stored)
    db_session.flush()

    att1 = WorkItemAttachment(
        work_item_id=item.id,
        file_id=stored.id,
        display_filename="doc.pdf",
        description="First",
    )
    db_session.add(att1)
    db_session.commit()

    # Duplicate (work_item_id, file_id) must raise IntegrityError
    att_dup = WorkItemAttachment(
        work_item_id=item.id,
        file_id=stored.id,
        display_filename="doc-copy.pdf",
        description="Dup",
    )
    db_session.add(att_dup)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    # Deleting referenced stored_file must be restricted at DB level
    stored_reloaded = db_session.get(StoredFile, stored.id)
    assert stored_reloaded is not None
    db_session.delete(stored_reloaded)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_comments_cascade_delete(db_session: Session) -> None:
    task = Task(title="Task")
    db_session.add(task)
    db_session.flush()
    item = WorkItem(task_id=task.id, title="Item")
    db_session.add(item)
    db_session.flush()

    tc = TaskComment(task_id=task.id, body="Task comment")
    wc = WorkItemComment(work_item_id=item.id, body="Item comment")
    db_session.add_all([tc, wc])
    db_session.commit()

    tc_id, wc_id, item_id = tc.id, wc.id, item.id
    db_session.delete(task)
    db_session.commit()

    assert db_session.get(TaskComment, tc_id) is None
    assert db_session.get(WorkItemComment, wc_id) is None
    assert db_session.get(WorkItem, item_id) is None


def test_alembic_batch_migration_preserves_child_rows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Regression test: batch_alter_table on tasks must not CASCADE-delete work_items/comments."""
    db_path = tmp_path / "migration_preserve.db"
    db_url = f"sqlite:///{db_path}"
    monkeypatch.setenv("TRACK_FLOW_DATABASE_URL", db_url)

    from app.core.config import get_settings

    get_settings.cache_clear()
    try:
        alembic_ini = Path(__file__).resolve().parents[2] / "src" / "backend" / "alembic.ini"
        alembic_cfg = Config(str(alembic_ini))

        # Upgrade to revision right before 0005_add_priority
        command.upgrade(alembic_cfg, "0004_add_task_attachments")

        # Seed parent task + child work_item + comments + file + attachments
        engine = create_engine(db_url)
        now = "2026-11-28 12:00:00"
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO tasks (id, title, description, status, created_at, updated_at) "
                    "VALUES (1, 'Keep Me', 'Desc', 'in_progress', :now, :now)"
                ),
                {"now": now},
            )
            conn.execute(
                text(
                    "INSERT INTO work_items "
                    "(id, task_id, title, description, sort_order, created_at, updated_at) "
                    "VALUES (10, 1, 'Important WI', 'Body', 0, :now, :now)"
                ),
                {"now": now},
            )
            conn.execute(
                text(
                    "INSERT INTO task_comments (id, task_id, body, created_at, updated_at) "
                    "VALUES (20, 1, 'Task note', :now, :now)"
                ),
                {"now": now},
            )
            conn.execute(
                text(
                    "INSERT INTO work_item_comments "
                    "(id, work_item_id, body, created_at, updated_at) "
                    "VALUES (30, 10, 'WI note', :now, :now)"
                ),
                {"now": now},
            )
            conn.execute(
                text(
                    "INSERT INTO stored_files "
                    "(id, sha256_hash, stored_path, original_filename, content_type, "
                    "file_size, created_at) "
                    "VALUES (40, :h, 'aa/aa/h', 'doc.pdf', 'application/pdf', 100, :now)"
                ),
                {"h": "a" * 64, "now": now},
            )
            conn.execute(
                text(
                    "INSERT INTO work_item_attachments "
                    "(id, work_item_id, file_id, display_filename, description, "
                    "created_at, updated_at) "
                    "VALUES (50, 10, 40, 'doc.pdf', 'desc', :now, :now)"
                ),
                {"now": now},
            )
            conn.execute(
                text(
                    "INSERT INTO task_attachments "
                    "(id, task_id, file_id, display_filename, description, created_at, updated_at) "
                    "VALUES (60, 1, 40, 'doc.pdf', 'desc', :now, :now)"
                ),
                {"now": now},
            )
        engine.dispose()

        # Run 0005_add_priority upgrade
        command.upgrade(alembic_cfg, "head")

        # Verify every single child row survived with priority='normal'
        engine = create_engine(db_url)
        with engine.connect() as conn:
            assert conn.execute(text("SELECT id, priority FROM tasks")).fetchall() == [
                (1, "normal")
            ]
            assert conn.execute(
                text("SELECT id, task_id, title, priority FROM work_items")
            ).fetchall() == [(10, 1, "Important WI", "normal")]
            assert conn.execute(text("SELECT count(*) FROM task_comments")).scalar_one() == 1
            assert conn.execute(text("SELECT count(*) FROM work_item_comments")).scalar_one() == 1
            assert (
                conn.execute(text("SELECT count(*) FROM work_item_attachments")).scalar_one() == 1
            )
            assert conn.execute(text("SELECT count(*) FROM task_attachments")).scalar_one() == 1
        engine.dispose()
    finally:
        get_settings.cache_clear()
