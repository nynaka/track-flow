from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.task import Priority
from app.schemas.comment import WorkItemCommentRead
from app.schemas.file import AttachmentRead


def _validate_date_pair(start: date | None, end: date | None, label: str) -> None:
    if start is not None and end is not None and start > end:
        raise ValueError(f"{label}の開始日は終了日以前である必要があります。")


class WorkItemCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    priority: Priority = Priority.NORMAL
    planned_start_date: date | None = None
    planned_end_date: date | None = None
    actual_start_date: date | None = None
    actual_end_date: date | None = None
    progress: int = Field(default=0, ge=0, le=100)
    sort_order: int | None = None

    @model_validator(mode="after")
    def validate_dates(self) -> "WorkItemCreate":
        _validate_date_pair(self.planned_start_date, self.planned_end_date, "予定期間")
        _validate_date_pair(self.actual_start_date, self.actual_end_date, "実績期間")
        return self


class WorkItemUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    priority: Priority | None = None
    planned_start_date: date | None = None
    planned_end_date: date | None = None
    actual_start_date: date | None = None
    actual_end_date: date | None = None
    progress: int | None = Field(default=None, ge=0, le=100)
    sort_order: int | None = None


class WorkItemReorder(BaseModel):
    work_item_ids: list[int]


class WorkItemScheduleUpdate(BaseModel):
    planned_start_date: date | None = None
    planned_end_date: date | None = None

    @model_validator(mode="after")
    def validate_dates(self) -> "WorkItemScheduleUpdate":
        _validate_date_pair(self.planned_start_date, self.planned_end_date, "予定期間")
        return self


class WorkItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    title: str
    description: str
    priority: Priority
    planned_start_date: date | None
    planned_end_date: date | None
    actual_start_date: date | None
    actual_end_date: date | None
    progress: int = 0
    sort_order: int
    attachment_count: int = 0
    comment_count: int = 0
    created_at: datetime
    updated_at: datetime


class WorkItemDetail(WorkItemRead):
    attachments: list[AttachmentRead] = []
    comments: list[WorkItemCommentRead] = []
