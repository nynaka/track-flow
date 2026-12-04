from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, Field

from app.models.task import ArchiveState


class SearchEntityType(StrEnum):
    TASK = "task"
    WORK_ITEM = "work_item"
    TASK_COMMENT = "task_comment"
    WORK_ITEM_COMMENT = "work_item_comment"
    TASK_ATTACHMENT = "task_attachment"
    WORK_ITEM_ATTACHMENT = "work_item_attachment"
    STORED_FILE = "stored_file"
    NOTE = "note"
    RETROSPECTIVE = "retrospective"
    LESSON = "lesson"
    RISK = "risk"
    CHECKLIST = "checklist"


class SearchResultItem(BaseModel):
    entity_type: SearchEntityType
    entity_id: int
    title: str
    text: str
    timestamp: datetime
    link: str
    task_id: int | None = None
    task_title: str | None = None
    task_archive_state: ArchiveState | None = None
    work_item_id: int | None = None
    work_item_title: str | None = None
    note_id: int | None = None
    note_title: str | None = None
    file_id: int | None = None
    display_filename: str | None = None


class SearchResponse(BaseModel):
    query: str
    total: int
    items: list[SearchResultItem] = Field(default_factory=list)
