from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.ledger import (
    LessonCategory,
    LessonType,
    RetrospectiveFramework,
    RiskLevel,
    RiskStatus,
)


# ---------------------------------------------------------------------------
# Retrospective Templates
# ---------------------------------------------------------------------------
class RetrospectiveTemplateCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    framework: RetrospectiveFramework = RetrospectiveFramework.KPT
    content: str = ""
    is_default: bool = False


class RetrospectiveTemplateUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    framework: RetrospectiveFramework | None = None
    content: str | None = None
    is_default: bool | None = None


class RetrospectiveTemplateRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    framework: RetrospectiveFramework
    content: str
    is_default: bool
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Retrospectives
# ---------------------------------------------------------------------------
class RetrospectiveCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    task_id: int | None = None
    template_id: int | None = None
    framework: RetrospectiveFramework | None = None
    content: str | None = None
    retrospective_date: date | None = None


class RetrospectiveUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    task_id: int | None = None
    template_id: int | None = None
    framework: RetrospectiveFramework | None = None
    content: str | None = None
    retrospective_date: date | None = None


class RetrospectiveRead(BaseModel):
    id: int
    task_id: int | None
    task_title: str | None = None
    template_id: int | None
    template_name: str | None = None
    title: str
    framework: RetrospectiveFramework
    content: str
    retrospective_date: date | None
    created_at: datetime
    updated_at: datetime


# ---------------------------------------------------------------------------
# Lessons Learned
# ---------------------------------------------------------------------------
class LessonLearnedCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    task_id: int | None = None
    retrospective_id: int | None = None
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
