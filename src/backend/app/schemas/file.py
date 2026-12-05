from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class AttachmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    work_item_id: int
    file_id: int
    display_filename: str
    description: str
    sha256_hash: str
    content_type: str
    file_size: int
    deduplicated: bool = False
    created_at: datetime
    updated_at: datetime


class TaskAttachmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    file_id: int
    display_filename: str
    description: str
    sha256_hash: str
    content_type: str
    file_size: int
    deduplicated: bool = False
    created_at: datetime
    updated_at: datetime


class AttachmentLinkRequest(BaseModel):
    file_id: int
    display_filename: str | None = Field(default=None, max_length=255)
    description: str = ""


class AttachmentUpdate(BaseModel):
    display_filename: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None


class FileReferenceRead(BaseModel):
    attachment_id: int
    target_type: Literal["task", "work_item"] = "work_item"
    work_item_id: int | None = None
    work_item_title: str | None = None
    task_id: int
    task_title: str
    display_filename: str
    description: str


class StoredFileRead(BaseModel):
    id: int
    sha256_hash: str
    original_filename: str
    description: str = ""
    content_type: str
    file_size: int
    reference_count: int
    created_at: datetime


class StoredFileUpdate(BaseModel):
    description: str | None = None


class StoredFileDetail(StoredFileRead):
    references: list[FileReferenceRead] = []


class OrphanCleanupResult(BaseModel):
    deleted_count: int
    freed_bytes: int


class TrashedFileRead(BaseModel):
    id: int
    sha256_hash: str
    original_filename: str
    description: str = ""
    content_type: str
    file_size: int
    created_at: datetime
    deleted_at: datetime
    expires_at: datetime


class FileTrashPurgeRequest(BaseModel):
    file_ids: list[int] = Field(default_factory=list)
