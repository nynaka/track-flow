from datetime import UTC, datetime
from enum import StrEnum

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class TaskStatus(StrEnum):
    NEW = "new"
    IN_PROGRESS = "in_progress"
    COMPLETED = "completed"
    ON_HOLD = "on_hold"
    DEFERRED = "deferred"


class Priority(StrEnum):
    HIGHEST = "highest"
    HIGH = "high"
    NORMAL = "normal"
    LOW = "low"


class ArchiveState(StrEnum):
    ACTIVE = "active"
    ARCHIVE = "archive"
    DEEP_ARCHIVE = "deep_archive"


def utcnow() -> datetime:
    return datetime.now(UTC)


class Task(Base):
    __tablename__ = "tasks"
    __table_args__ = (
        CheckConstraint(
            "status IN ('new', 'in_progress', 'completed', 'on_hold', 'deferred')",
            name="ck_tasks_status",
        ),
        CheckConstraint(
            "priority IN ('highest', 'high', 'normal', 'low')",
            name="ck_tasks_priority",
        ),
        CheckConstraint(
            "archive_state IN ('active', 'archive', 'deep_archive')",
            name="ck_tasks_archive_state",
        ),
        Index("idx_tasks_parent_id", "parent_id"),
        Index("idx_tasks_status", "status"),
        Index("idx_tasks_priority", "priority"),
        Index("idx_tasks_archive_state", "archive_state"),
        Index("idx_tasks_sort_order", "sort_order"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    parent_id: Mapped[int | None] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default=TaskStatus.NEW.value
    )
    priority: Mapped[str] = mapped_column(
        String(16), nullable=False, default=Priority.NORMAL.value
    )
    archive_state: Mapped[str] = mapped_column(
        String(16), nullable=False, default=ArchiveState.ACTIVE.value
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    parent: Mapped["Task | None"] = relationship(
        "Task", remote_side=[id], back_populates="children"
    )
    children: Mapped[list["Task"]] = relationship(
        "Task", back_populates="parent", passive_deletes=True
    )
    work_items: Mapped[list["WorkItem"]] = relationship(  # noqa: F821
        "WorkItem",
        back_populates="task",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="WorkItem.sort_order, WorkItem.id",
    )
    comments: Mapped[list["TaskComment"]] = relationship(  # noqa: F821
        "TaskComment",
        back_populates="task",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="TaskComment.created_at.desc(), TaskComment.id.desc()",
    )
    attachments: Mapped[list["TaskAttachment"]] = relationship(  # noqa: F821
        "TaskAttachment",
        back_populates="task",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="TaskAttachment.created_at.desc(), TaskAttachment.id.desc()",
    )
