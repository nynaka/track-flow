from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class NoteFolderCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    parent_id: int | None = None


class NoteFolderUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    parent_id: int | None = None


class NoteFolderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    parent_id: int | None
    name: str
    created_at: datetime
    updated_at: datetime


class NoteFolderAncestor(BaseModel):
    id: int
    name: str


class NoteCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    content: str = ""
    folder_id: int | None = None
    is_favorite: bool = False


class NoteUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    content: str | None = None
    folder_id: int | None = None
    is_favorite: bool | None = None


class NoteSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folder_id: int | None
    title: str
    is_favorite: bool = False
    created_at: datetime
    updated_at: datetime


class NoteDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folder_id: int | None
    title: str
    content: str
    is_favorite: bool = False
    ancestors: list[NoteFolderAncestor] = []
    version_count: int = 0
    created_at: datetime
    updated_at: datetime


class NoteVersionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    note_id: int
    version_number: int
    title: str
    content: str
    created_at: datetime


class NoteTreeResponse(BaseModel):
    folders: list[NoteFolderRead]
    notes: list[NoteSummary]


class TrashedNoteFolderRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    parent_id: int | None
    name: str
    folder_path: str = ""
    deleted_at: datetime
    expires_at: datetime
    created_at: datetime
    updated_at: datetime


class TrashedNoteRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folder_id: int | None
    folder_path: str = ""
    title: str
    content_preview: str = ""
    deleted_at: datetime
    expires_at: datetime
    created_at: datetime
    updated_at: datetime


class NoteTrashResponse(BaseModel):
    retention_days: int
    folders: list[TrashedNoteFolderRead]
    notes: list[TrashedNoteRead]


class NoteTrashPurgeRequest(BaseModel):
    note_ids: list[int] = Field(default_factory=list)
    folder_ids: list[int] = Field(default_factory=list)


class NoteTrashPurgeResult(BaseModel):
    deleted_notes: int
    deleted_folders: int
