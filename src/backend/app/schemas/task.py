from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.task import ArchiveState, Priority, TaskStatus
from app.schemas.comment import TaskCommentRead
from app.schemas.file import TaskAttachmentRead
from app.schemas.work_item import WorkItemDetail


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    parent_id: int | None = None
    status: TaskStatus = TaskStatus.NEW
    priority: Priority = Priority.NORMAL
    archive_state: ArchiveState = ArchiveState.ACTIVE


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    parent_id: int | None = None
    status: TaskStatus | None = None
    priority: Priority | None = None
    archive_state: ArchiveState | None = None


class TaskSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    parent_id: int | None
    parent_title: str | None = None
    parent_status: TaskStatus | None = None
    title: str
    description: str
    status: TaskStatus
    priority: Priority
    archive_state: ArchiveState = ArchiveState.ACTIVE
    sort_order: int = 0
    planned_start_date: date | None = None
    planned_end_date: date | None = None
    actual_start_date: date | None = None
    actual_end_date: date | None = None
    progress: int | None = None
    work_item_count: int = 0
    created_at: datetime
    updated_at: datetime


class TaskAncestor(BaseModel):
    id: int
    title: str
    status: TaskStatus


class TaskDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    parent_id: int | None
    title: str
    description: str
    status: TaskStatus
    priority: Priority
    archive_state: ArchiveState = ArchiveState.ACTIVE
    sort_order: int = 0
    ancestors: list[TaskAncestor] = []
    children_ids: list[int] = []
    work_items: list[WorkItemDetail] = []
    comments: list[TaskCommentRead] = []
    attachments: list[TaskAttachmentRead] = []
    created_at: datetime
    updated_at: datetime


class TaskZipImportResult(BaseModel):
    root_task_id: int
    root_task_title: str
    imported_tasks: int
    imported_work_items: int
    imported_comments: int
    imported_attachments: int
    reused_files: int
    warnings: list[str] = Field(default_factory=list)


class TaskReorder(BaseModel):
    task_ids: list[int] = Field(min_length=1)
