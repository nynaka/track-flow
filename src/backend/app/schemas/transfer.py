from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.models.ledger import (
    LessonCategory,
    LessonType,
    RetrospectiveFramework,
    RiskLevel,
    RiskStatus,
)
from app.models.task import ArchiveState, Priority, TaskStatus


class ExportTaskRecord(BaseModel):
    id: int
    parent_id: int | None = None
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    status: TaskStatus = TaskStatus.IN_PROGRESS
    priority: Priority = Priority.NORMAL
    archive_state: ArchiveState = ArchiveState.ACTIVE
    sort_order: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportWorkItemRecord(BaseModel):
    id: int
    task_id: int
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    priority: Priority = Priority.NORMAL
    planned_start_date: date | None = None
    planned_end_date: date | None = None
    actual_start_date: date | None = None
    actual_end_date: date | None = None
    progress: int = Field(default=0, ge=0, le=100)
    sort_order: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None

    @model_validator(mode="after")
    def validate_dates(self) -> "ExportWorkItemRecord":
        if (
            self.planned_start_date is not None
            and self.planned_end_date is not None
            and self.planned_start_date > self.planned_end_date
        ):
            raise ValueError("予定期間の開始日が終了日より後です。")
        if (
            self.actual_start_date is not None
            and self.actual_end_date is not None
            and self.actual_start_date > self.actual_end_date
        ):
            raise ValueError("実績期間の開始日が終了日より後です。")
        return self


class ExportTaskCommentRecord(BaseModel):
    id: int
    task_id: int
    body: str = Field(min_length=1)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportWorkItemCommentRecord(BaseModel):
    id: int
    work_item_id: int
    body: str = Field(min_length=1)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportStoredFileRecord(BaseModel):
    id: int
    sha256_hash: str = Field(min_length=64, max_length=64)
    original_filename: str = Field(min_length=1, max_length=255)
    description: str = ""
    content_type: str = "application/octet-stream"
    file_size: int = Field(ge=0)
    created_at: datetime | None = None


class ExportAttachmentRecord(BaseModel):
    id: int
    work_item_id: int
    file_id: int
    display_filename: str = Field(min_length=1, max_length=255)
    description: str = ""
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportTaskAttachmentRecord(BaseModel):
    id: int
    task_id: int
    file_id: int
    display_filename: str = Field(min_length=1, max_length=255)
    description: str = ""
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportNoteFolderRecord(BaseModel):
    id: int
    parent_id: int | None = None
    name: str = Field(min_length=1, max_length=255)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportNoteRecord(BaseModel):
    id: int
    folder_id: int | None = None
    title: str = Field(min_length=1, max_length=255)
    content: str = ""
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportRetrospectiveTemplateRecord(BaseModel):
    id: int
    name: str = Field(min_length=1, max_length=255)
    framework: RetrospectiveFramework = RetrospectiveFramework.KPT
    content: str = ""
    is_default: bool = False
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportRetrospectiveRecord(BaseModel):
    id: int
    task_id: int | None = None
    template_id: int | None = None
    title: str = Field(min_length=1, max_length=255)
    framework: RetrospectiveFramework = RetrospectiveFramework.KPT
    content: str = ""
    retrospective_date: date | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportLessonLearnedRecord(BaseModel):
    id: int
    task_id: int | None = None
    retrospective_id: int | None = None
    title: str = Field(min_length=1, max_length=255)
    category: LessonCategory = LessonCategory.GENERAL
    lesson_type: LessonType = LessonType.FAILURE
    situation: str = ""
    root_cause: str = ""
    countermeasure: str = ""
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportRiskRecord(BaseModel):
    id: int
    task_id: int | None = None
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    probability: RiskLevel = RiskLevel.MEDIUM
    impact: RiskLevel = RiskLevel.MEDIUM
    status: RiskStatus = RiskStatus.OPEN
    mitigation_plan: str = ""
    contingency_plan: str = ""
    due_date: date | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportCounts(BaseModel):
    tasks: int = 0
    work_items: int = 0
    task_comments: int = 0
    work_item_comments: int = 0
    stored_files: int = 0
    work_item_attachments: int = 0
    task_attachments: int = 0
    note_folders: int = 0
    notes: int = 0
    retrospective_templates: int = 0
    retrospectives: int = 0
    lessons_learned: int = 0
    risks: int = 0


class ExportManifest(BaseModel):
    format_version: str = "1.9"
    app: str = "track-flow"
    exported_at: datetime | None = None
    includes_files: bool = False
    counts: ExportCounts = Field(default_factory=ExportCounts)


class ExportData(BaseModel):
    tasks: list[ExportTaskRecord] = []
    work_items: list[ExportWorkItemRecord] = []
    task_comments: list[ExportTaskCommentRecord] = []
    work_item_comments: list[ExportWorkItemCommentRecord] = []
    stored_files: list[ExportStoredFileRecord] = []
    work_item_attachments: list[ExportAttachmentRecord] = []
    task_attachments: list[ExportTaskAttachmentRecord] = []
    note_folders: list[ExportNoteFolderRecord] = []
    notes: list[ExportNoteRecord] = []
    retrospective_templates: list[ExportRetrospectiveTemplateRecord] = []
    retrospectives: list[ExportRetrospectiveRecord] = []
    lessons_learned: list[ExportLessonLearnedRecord] = []
    risks: list[ExportRiskRecord] = []


class ExportBundle(BaseModel):
    manifest: ExportManifest
    data: ExportData


class ImportValidationResult(BaseModel):
    valid: bool
    format_version: str
    includes_files: bool
    counts: ExportCounts
    duplicate_files_count: int = 0
    warnings: list[str] = []
    errors: list[str] = []


class ImportResult(BaseModel):
    mode: Literal["merge", "replace"]
    imported_counts: ExportCounts
    reused_files_count: int = 0
    warnings: list[str] = []
