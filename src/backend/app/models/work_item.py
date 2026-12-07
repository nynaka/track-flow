from datetime import date, datetime

from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.task import Priority, utcnow


class WorkItem(Base):
    __tablename__ = "work_items"
    __table_args__ = (
        CheckConstraint(
            "planned_start_date IS NULL OR planned_end_date IS NULL "
            "OR planned_start_date <= planned_end_date",
            name="ck_work_items_planned_dates",
        ),
        CheckConstraint(
            "actual_start_date IS NULL OR actual_end_date IS NULL "
            "OR actual_start_date <= actual_end_date",
            name="ck_work_items_actual_dates",
        ),
        CheckConstraint(
            "priority IN ('highest', 'high', 'normal', 'low')",
            name="ck_work_items_priority",
        ),
        CheckConstraint(
            "progress >= 0 AND progress <= 100",
            name="ck_work_items_progress",
        ),
        Index("idx_work_items_task_id_order", "task_id", "sort_order"),
        Index("idx_work_items_priority", "priority"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    priority: Mapped[str] = mapped_column(
        String(16), nullable=False, default=Priority.NORMAL.value
    )
    planned_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    planned_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    actual_start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    actual_end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    progress: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    task: Mapped["Task"] = relationship("Task", back_populates="work_items")  # noqa: F821
    attachments: Mapped[list["WorkItemAttachment"]] = relationship(  # noqa: F821
        "WorkItemAttachment",
        back_populates="work_item",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="WorkItemAttachment.created_at.desc(), WorkItemAttachment.id.desc()",
    )
    comments: Mapped[list["WorkItemComment"]] = relationship(  # noqa: F821
        "WorkItemComment",
        back_populates="work_item",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="WorkItemComment.created_at.desc(), WorkItemComment.id.desc()",
    )
