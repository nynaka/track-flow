import json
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
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.task import Task, utcnow


class RetrospectiveFramework(StrEnum):
    KPT = "kpt"
    KPTA = "kpta"
    OTHER = "other"


class ActionTarget(StrEnum):
    LESSON = "lesson"
    RISK = "risk"
    CHECKLIST = "checklist"
    KNOWLEDGE = "knowledge"


ACTION_TARGET_ORDER: tuple[ActionTarget, ...] = (
    ActionTarget.LESSON,
    ActionTarget.RISK,
    ActionTarget.CHECKLIST,
    ActionTarget.KNOWLEDGE,
)


def serialize_action_targets(targets: list[ActionTarget] | list[str] | None) -> str:
    if not targets:
        return "[]"
    valid_set = {ActionTarget(t) for t in targets}
    ordered = [t.value for t in ACTION_TARGET_ORDER if t in valid_set]
    return json.dumps(ordered)


def deserialize_action_targets(raw: str | None) -> list[ActionTarget]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except (ValueError, TypeError):
        return []
    if not isinstance(parsed, list):
        return []
    valid_set: set[ActionTarget] = set()
    for item in parsed:
        try:
            valid_set.add(ActionTarget(str(item)))
        except ValueError:
            continue
    return [t for t in ACTION_TARGET_ORDER if t in valid_set]


class CommentSourceType(StrEnum):
    TASK_COMMENT = "task_comment"
    WORK_ITEM_COMMENT = "work_item_comment"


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


class ChecklistPhase(StrEnum):
    REQUIREMENTS = "requirements"
    BASIC_DESIGN = "basic_design"
    DETAILED_DESIGN = "detailed_design"
    IMPLEMENTATION_ORIGINAL = "implementation_original"
    IMPLEMENTATION_AI = "implementation_ai"
    AUTOMATED_TEST = "automated_test"
    MANUAL_TEST = "manual_test"
    INTEGRATION_ACCEPTANCE_TEST = "integration_acceptance_test"


class Retrospective(Base):
    __tablename__ = "retrospectives"
    __table_args__ = (
        CheckConstraint(
            "framework IN ('kpt', 'kpta', 'other')",
            name="ck_retrospectives_framework",
        ),
        UniqueConstraint("task_id", name="uq_retrospectives_task_id"),
        Index("idx_retrospectives_task_id", "task_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    framework: Mapped[str] = mapped_column(
        String(32), nullable=False, default=RetrospectiveFramework.KPTA.value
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
    actions: Mapped[list["RetrospectiveAction"]] = relationship(
        "RetrospectiveAction",
        back_populates="retrospective",
        cascade="all, delete-orphan",
        order_by="RetrospectiveAction.id",
    )
    comment_checks: Mapped[list["RetrospectiveCommentCheck"]] = relationship(
        "RetrospectiveCommentCheck",
        back_populates="retrospective",
        cascade="all, delete-orphan",
    )


class RetrospectiveCommentCheck(Base):
    __tablename__ = "retrospective_comment_checks"
    __table_args__ = (
        CheckConstraint(
            "comment_type IN ('task_comment', 'work_item_comment')",
            name="ck_retro_comment_checks_type",
        ),
        UniqueConstraint(
            "retrospective_id",
            "comment_type",
            "comment_id",
            name="uq_retro_comment_checks_unique",
        ),
        Index("idx_retro_comment_checks_retro_id", "retrospective_id"),
        Index("idx_retro_comment_checks_comment", "comment_type", "comment_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    retrospective_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("retrospectives.id", ondelete="CASCADE"), nullable=False
    )
    comment_type: Mapped[str] = mapped_column(String(32), nullable=False)
    comment_id: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )

    retrospective: Mapped[Retrospective] = relationship(
        "Retrospective", back_populates="comment_checks"
    )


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


class ChecklistItem(Base):
    __tablename__ = "checklist_items"
    __table_args__ = (
        CheckConstraint(
            "phase IN ("
            "'requirements', 'basic_design', 'detailed_design', "
            "'implementation_original', 'implementation_ai', "
            "'automated_test', 'manual_test', 'integration_acceptance_test'"
            ")",
            name="ck_checklist_items_phase",
        ),
        Index("idx_checklist_items_phase", "phase"),
        Index("idx_checklist_items_task_id", "task_id"),
        Index("idx_checklist_items_retrospective_id", "retrospective_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    phase: Mapped[str] = mapped_column(
        String(64), nullable=False, default=ChecklistPhase.REQUIREMENTS.value
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    task_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    retrospective_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("retrospectives.id", ondelete="SET NULL"), nullable=True
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    task: Mapped[Task | None] = relationship("Task")
    retrospective: Mapped[Retrospective | None] = relationship("Retrospective")


class RetrospectiveAction(Base):
    __tablename__ = "retrospective_actions"
    __table_args__ = (
        Index("idx_retrospective_actions_retro_id", "retrospective_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    retrospective_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("retrospectives.id", ondelete="CASCADE"), nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    targets_json: Mapped[str] = mapped_column("targets", Text, nullable=False, default="[]")
    lesson_registered: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    risk_registered: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    checklist_registered: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    note_reflected: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    is_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    lesson_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("lessons_learned.id", ondelete="SET NULL"), nullable=True
    )
    risk_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("risks.id", ondelete="SET NULL"), nullable=True
    )
    checklist_item_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("checklist_items.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    retrospective: Mapped[Retrospective] = relationship(
        "Retrospective", back_populates="actions"
    )
    lesson: Mapped[LessonLearned | None] = relationship("LessonLearned")
    risk: Mapped[Risk | None] = relationship("Risk")
    checklist_item: Mapped[ChecklistItem | None] = relationship("ChecklistItem")

    @property
    def targets(self) -> list[ActionTarget]:
        return deserialize_action_targets(self.targets_json)

    @targets.setter
    def targets(self, value: list[ActionTarget] | list[str] | None) -> None:
        self.targets_json = serialize_action_targets(value)
