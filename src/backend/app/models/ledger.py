from datetime import date, datetime
from enum import StrEnum

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.task import Task, utcnow


class RetrospectiveFramework(StrEnum):
    KPT = "kpt"
    KPTA = "kpta"
    OTHER = "other"


class LessonType(StrEnum):
    FAILURE = "failure"
    SUCCESS = "success"
    IMPROVEMENT = "improvement"


class LessonCategory(StrEnum):
    PROCESS = "process"
    TECHNICAL = "technical"
    COMMUNICATION = "communication"
    ESTIMATION = "estimation"
    QUALITY = "quality"
    GENERAL = "general"


class RiskLevel(StrEnum):
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class RiskStatus(StrEnum):
    OPEN = "open"
    MITIGATING = "mitigating"
    OCCURRED = "occurred"
    CLOSED = "closed"


class RetrospectiveTemplate(Base):
    __tablename__ = "retrospective_templates"
    __table_args__ = (
        CheckConstraint(
            "framework IN ('kpt', 'kpta', 'other')",
            name="ck_retrospective_templates_framework",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    framework: Mapped[str] = mapped_column(
        String(32), nullable=False, default=RetrospectiveFramework.KPT.value
    )
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    is_default: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )


class Retrospective(Base):
    __tablename__ = "retrospectives"
    __table_args__ = (
        CheckConstraint(
            "framework IN ('kpt', 'kpta', 'other')",
            name="ck_retrospectives_framework",
        ),
        Index("idx_retrospectives_task_id", "task_id"),
        Index("idx_retrospectives_template_id", "template_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    template_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("retrospective_templates.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    framework: Mapped[str] = mapped_column(
        String(32), nullable=False, default=RetrospectiveFramework.KPT.value
    )
    content: Mapped[str] = mapped_column(Text, nullable=False, default="")
    retrospective_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    task: Mapped[Task | None] = relationship("Task")
    template: Mapped[RetrospectiveTemplate | None] = relationship("RetrospectiveTemplate")


class LessonLearned(Base):
    __tablename__ = "lessons_learned"
    __table_args__ = (
        CheckConstraint(
            "lesson_type IN ('failure', 'success', 'improvement')",
            name="ck_lessons_learned_lesson_type",
        ),
        Index("idx_lessons_learned_task_id", "task_id"),
        Index("idx_lessons_learned_retrospective_id", "retrospective_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    retrospective_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("retrospectives.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(
        String(64), nullable=False, default=LessonCategory.GENERAL.value
    )
    lesson_type: Mapped[str] = mapped_column(
        String(32), nullable=False, default=LessonType.FAILURE.value
    )
    situation: Mapped[str] = mapped_column(Text, nullable=False, default="")
    root_cause: Mapped[str] = mapped_column(Text, nullable=False, default="")
    countermeasure: Mapped[str] = mapped_column(Text, nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    task: Mapped[Task | None] = relationship("Task")
    retrospective: Mapped[Retrospective | None] = relationship("Retrospective")


class Risk(Base):
    __tablename__ = "risks"
    __table_args__ = (
        CheckConstraint(
            "probability IN ('low', 'medium', 'high')",
            name="ck_risks_probability",
        ),
        CheckConstraint(
            "impact IN ('low', 'medium', 'high')",
            name="ck_risks_impact",
        ),
        CheckConstraint(
            "status IN ('open', 'mitigating', 'occurred', 'closed')",
            name="ck_risks_status",
        ),
        Index("idx_risks_task_id", "task_id"),
        Index("idx_risks_status", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    probability: Mapped[str] = mapped_column(
        String(16), nullable=False, default=RiskLevel.MEDIUM.value
    )
    impact: Mapped[str] = mapped_column(
        String(16), nullable=False, default=RiskLevel.MEDIUM.value
    )
    status: Mapped[str] = mapped_column(
        String(32), nullable=False, default=RiskStatus.OPEN.value
    )
    mitigation_plan: Mapped[str] = mapped_column(Text, nullable=False, default="")
    contingency_plan: Mapped[str] = mapped_column(Text, nullable=False, default="")
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    task: Mapped[Task | None] = relationship("Task")
