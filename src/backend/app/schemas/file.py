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
    new_version_created: bool = False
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
    new_version_created: bool = False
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


class FileFolderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: int | None = None


class FileFolderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: int | None = None


class FileFolderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    parent_id: int | None = None
    name: str
    created_at: datetime
    updated_at: datetime


class FileFolderAncestor(BaseModel):
    id: int
    name: str


class TrashedFileFolderRead(BaseModel):
    id: int
    parent_id: int | None = None
    name: str
    folder_path: str = ""
    deleted_at: datetime
    expires_at: datetime
    created_at: datetime
    updated_at: datetime


class StoredFileRead(BaseModel):
    id: int
    folder_id: int | None = None
    sha256_hash: str
    original_filename: str
    description: str = ""
    content_type: str
    file_size: int
    reference_count: int
    version_count: int = 0
    current_version: int = 1
    is_text: bool = False
    created_at: datetime


class StoredFileUpdate(BaseModel):
    description: str | None = None
    folder_id: int | None = None


class StoredFileDetail(StoredFileRead):
    ancestors: list[FileFolderAncestor] = []
    references: list[FileReferenceRead] = []


class StoredFileUploadRead(StoredFileDetail):
    deduplicated: bool = False
    new_version_created: bool = False


class FileVersionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    file_id: int
    version_number: int
    sha256_hash: str
    original_filename: str
    description: str = ""
    content_type: str
    file_size: int
    is_text: bool = False
    created_at: datetime


class FileTextContentRead(BaseModel):
    is_text: bool
    content: str | None = None
    reason: str | None = None
    file_size: int
    content_type: str


class OrphanCleanupResult(BaseModel):
    deleted_count: int
    freed_bytes: int
    deleted_folders: int = 0


class TrashedFileRead(BaseModel):
    id: int
    folder_id: int | None = None
    folder_path: str = ""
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
    folder_ids: list[int] = Field(default_factory=list)
