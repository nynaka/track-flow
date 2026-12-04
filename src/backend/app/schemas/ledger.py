from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.comment import CommentTag
from app.models.ledger import (
    ActionTarget,
    ChecklistPhase,
    CommentSourceType,
    LessonCategory,
    LessonType,
    RetrospectiveFramework,
    RiskLevel,
    RiskStatus,
)


# ---------------------------------------------------------------------------
# Retrospectives (1 per task, KPTA)
# ---------------------------------------------------------------------------
class RetrospectiveCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    task_id: int | None = None
    framework: RetrospectiveFramework = RetrospectiveFramework.KPTA
    content: str = ""
    retrospective_date: date | None = None


class RetrospectiveUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    task_id: int | None = None
    framework: RetrospectiveFramework | None = None
    content: str | None = None
    retrospective_date: date | None = None


class RetrospectiveActionCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    targets: list[ActionTarget] = Field(default_factory=list)


class RetrospectiveActionUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    targets: list[ActionTarget] | None = None


class RetrospectiveActionFlagsUpdate(BaseModel):
    lesson_registered: bool | None = None
    risk_registered: bool | None = None
    checklist_registered: bool | None = None
    note_reflected: bool | None = None
    is_completed: bool | None = None


class RetrospectiveActionRead(BaseModel):
    id: int
    retrospective_id: int
    retrospective_title: str
    task_id: int | None = None
    task_title: str | None = None
    title: str
    description: str
    targets: list[ActionTarget] = Field(default_factory=list)
    lesson_registered: bool
    risk_registered: bool
    checklist_registered: bool
    note_reflected: bool
    is_completed: bool = False
    lesson_id: int | None = None
    risk_id: int | None = None
    checklist_item_id: int | None = None
    created_at: datetime
    updated_at: datetime


class RetrospectiveRead(BaseModel):
    id: int
    task_id: int | None
    task_title: str | None = None
    title: str
    framework: RetrospectiveFramework
    content: str
    retrospective_date: date | None
    actions_count: int = 0
    created_at: datetime
    updated_at: datetime


class CheckedRetrospectiveRef(BaseModel):
    retrospective_id: int
    task_id: int | None = None
    task_title: str | None = None


class KptCommentItem(BaseModel):
    comment_type: CommentSourceType
    comment_id: int
    task_id: int
    task_title: str
    is_descendant: bool
    work_item_id: int | None = None
    work_item_title: str | None = None
    body: str
    tags: list[CommentTag] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    checked_in_current: bool = False
    checked_in_descendants: list[CheckedRetrospectiveRef] = Field(default_factory=list)


class RetrospectiveCommentCheckToggle(BaseModel):
    comment_type: CommentSourceType
    comment_id: int
    checked: bool


class RetrospectiveCommentCheckRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    retrospective_id: int
    comment_type: CommentSourceType
    comment_id: int
    checked: bool


class TaskRetrospectiveBoardRead(BaseModel):
    task_id: int
    task_title: str
    retrospective: RetrospectiveRead | None = None
    kpt_comments: list[KptCommentItem] = Field(default_factory=list)
    actions: list[RetrospectiveActionRead] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Lessons Learned
# ---------------------------------------------------------------------------
class LessonLearnedCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    task_id: int | None = None
    retrospective_id: int | None = None
    source_action_id: int | None = None
    category: LessonCategory = LessonCategory.GENERAL
    lesson_type: LessonType = LessonType.FAILURE
    situation: str = ""
    root_cause: str = ""
    countermeasure: str = ""


class LessonLearnedUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    task_id: int | None = None
    retrospective_id: int | None = None
    category: LessonCategory | None = None
    lesson_type: LessonType | None = None
    situation: str | None = None
    root_cause: str | None = None
    countermeasure: str | None = None


class LessonLearnedRead(BaseModel):
    id: int
    task_id: int | None
    task_title: str | None = None
    retrospective_id: int | None
    retrospective_title: str | None = None
    title: str
    category: LessonCategory
    lesson_type: LessonType
    situation: str
    root_cause: str
    countermeasure: str
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Risks
# ---------------------------------------------------------------------------
class RiskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    task_id: int | None = None
    source_action_id: int | None = None
    description: str = ""
    probability: RiskLevel = RiskLevel.MEDIUM
    impact: RiskLevel = RiskLevel.MEDIUM
    status: RiskStatus = RiskStatus.OPEN
    mitigation_plan: str = ""
    contingency_plan: str = ""
    due_date: date | None = None


class RiskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    task_id: int | None = None
    description: str | None = None
    probability: RiskLevel | None = None
    impact: RiskLevel | None = None
    status: RiskStatus | None = None
    mitigation_plan: str | None = None
    contingency_plan: str | None = None
    due_date: date | None = None


class RiskRead(BaseModel):
    id: int
    task_id: int | None
    task_title: str | None = None
    title: str
    description: str
    probability: RiskLevel
    impact: RiskLevel
    status: RiskStatus
    mitigation_plan: str
    contingency_plan: str
    due_date: date | None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Checklists (Phase-based)
# ---------------------------------------------------------------------------
class ChecklistItemCreate(BaseModel):
    phase: ChecklistPhase
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    task_id: int | None = None
    retrospective_id: int | None = None
    source_action_id: int | None = None
    sort_order: int = 0


class ChecklistItemUpdate(BaseModel):
    phase: ChecklistPhase | None = None
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    task_id: int | None = None
    retrospective_id: int | None = None
    sort_order: int | None = None


class ChecklistItemRead(BaseModel):
    id: int
    phase: ChecklistPhase
    title: str
    description: str
    task_id: int | None
    task_title: str | None = None
    retrospective_id: int | None
    retrospective_title: str | None = None
    sort_order: int
    created_at: datetime
    updated_at: datetime
