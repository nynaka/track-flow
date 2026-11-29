from datetime import date, datetime

from pydantic import BaseModel, Field

from app.models.task import Priority, TaskStatus
from app.schemas.comment import TaskCommentRead, WorkItemCommentRead
from app.schemas.file import AttachmentRead, TaskAttachmentRead
from app.schemas.task import TaskAncestor


class PeriodReportSummary(BaseModel):
    task_count: int
    work_item_count: int
    comment_count: int
    attachment_count: int


class PeriodReportWorkItem(BaseModel):
    id: int
    task_id: int
    title: str
    description: str
    priority: Priority
    planned_start_date: date | None = None
    planned_end_date: date | None = None
    actual_start_date: date | None = None
    actual_end_date: date | None = None
    sort_order: int
    match_reasons: list[str] = Field(default_factory=list)
    comments: list[WorkItemCommentRead] = Field(default_factory=list)
    attachments: list[AttachmentRead] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class PeriodReportTask(BaseModel):
    id: int
    parent_id: int | None = None
    title: str
    description: str
    status: TaskStatus
    priority: Priority
    ancestors: list[TaskAncestor] = Field(default_factory=list)
    match_reasons: list[str] = Field(default_factory=list)
    work_items: list[PeriodReportWorkItem] = Field(default_factory=list)
    comments: list[TaskCommentRead] = Field(default_factory=list)
    attachments: list[TaskAttachmentRead] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class PeriodReportResponse(BaseModel):
    date_from: date
    date_to: date
    period_label: str
    summary: PeriodReportSummary
    tasks: list[PeriodReportTask] = Field(default_factory=list)
