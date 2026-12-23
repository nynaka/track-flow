from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, model_validator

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
    tags: list[CommentTag] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportWorkItemCommentRecord(BaseModel):
    id: int
    work_item_id: int
    body: str = Field(min_length=1)
    tags: list[CommentTag] = Field(default_factory=list)
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportFileFolderRecord(BaseModel):
    id: int
    parent_id: int | None = None
    name: str = Field(min_length=1, max_length=255)
    deleted_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportStoredFileRecord(BaseModel):
    id: int
    folder_id: int | None = None
    sha256_hash: str = Field(min_length=64, max_length=64)
    original_filename: str = Field(min_length=1, max_length=255)
    description: str = ""
    content_type: str = "application/octet-stream"
    file_size: int = Field(ge=0)
    deleted_at: datetime | None = None
    created_at: datetime | None = None


class ExportStoredFileVersionRecord(BaseModel):
    id: int
    file_id: int
    version_number: int = Field(ge=1)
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
    deleted_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportNoteRecord(BaseModel):
    id: int
    folder_id: int | None = None
    title: str = Field(min_length=1, max_length=255)
    content: str = ""
    is_favorite: bool = False
    deleted_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportNoteVersionRecord(BaseModel):
    id: int
    note_id: int
    version_number: int = Field(ge=1)
    title: str = Field(min_length=1, max_length=255)
    content: str = ""
    created_at: datetime | None = None


class ExportRetrospectiveRecord(BaseModel):
    id: int
    task_id: int | None = None
    template_id: int | None = None  # Deprecated (1.9 backward compatibility)
    title: str = Field(min_length=1, max_length=255)
    framework: RetrospectiveFramework = RetrospectiveFramework.KPTA
    content: str = ""
    retrospective_date: date | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportRetrospectiveCommentCheckRecord(BaseModel):
    id: int
    retrospective_id: int
    comment_type: CommentSourceType
    comment_id: int
    created_at: datetime | None = None


class ExportRetrospectiveActionRecord(BaseModel):
    id: int
    retrospective_id: int
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    targets: list[ActionTarget] = Field(default_factory=list)
    lesson_registered: bool = False
    risk_registered: bool = False
    checklist_registered: bool = False
    note_reflected: bool = False
    is_completed: bool = False
    lesson_id: int | None = None
    risk_id: int | None = None
    checklist_item_id: int | None = None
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


class ExportChecklistItemRecord(BaseModel):
    id: int
    phase: ChecklistPhase = ChecklistPhase.REQUIREMENTS
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    task_id: int | None = None
    retrospective_id: int | None = None
    sort_order: int = 0
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportAppSettingRecord(BaseModel):
    key: str = Field(min_length=1, max_length=100)
    value: str = ""
    created_at: datetime | None = None
    updated_at: datetime | None = None


class ExportCounts(BaseModel):
    tasks: int = 0
    work_items: int = 0
    task_comments: int = 0
    work_item_comments: int = 0
    file_folders: int = 0
    stored_files: int = 0
    stored_file_versions: int = 0
    work_item_attachments: int = 0
    task_attachments: int = 0
    note_folders: int = 0
    notes: int = 0
    note_versions: int = 0
    retrospectives: int = 0
    retrospective_actions: int = 0
    retrospective_comment_checks: int = 0
    lessons_learned: int = 0
    risks: int = 0
    checklist_items: int = 0
    app_settings: int = 0


class ExportManifest(BaseModel):
    format_version: str = "2.7"
    app: str = "track-flow"
    exported_at: datetime | None = None
    includes_files: bool = False
    counts: ExportCounts = Field(default_factory=ExportCounts)


class ExportData(BaseModel):
    tasks: list[ExportTaskRecord] = []
    work_items: list[ExportWorkItemRecord] = []
    task_comments: list[ExportTaskCommentRecord] = []
    work_item_comments: list[ExportWorkItemCommentRecord] = []
    file_folders: list[ExportFileFolderRecord] = []
    stored_files: list[ExportStoredFileRecord] = []
    stored_file_versions: list[ExportStoredFileVersionRecord] = []
    work_item_attachments: list[ExportAttachmentRecord] = []
    task_attachments: list[ExportTaskAttachmentRecord] = []
    note_folders: list[ExportNoteFolderRecord] = []
    notes: list[ExportNoteRecord] = []
    note_versions: list[ExportNoteVersionRecord] = []
    # Deprecated 1.9 field accepted and ignored for backward compatibility
    retrospective_templates: list[dict[str, Any]] = []
    retrospectives: list[ExportRetrospectiveRecord] = []
    retrospective_actions: list[ExportRetrospectiveActionRecord] = []
    retrospective_comment_checks: list[ExportRetrospectiveCommentCheckRecord] = []
    lessons_learned: list[ExportLessonLearnedRecord] = []
    risks: list[ExportRiskRecord] = []
    checklist_items: list[ExportChecklistItemRecord] = []
    app_settings: list[ExportAppSettingRecord] = []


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
