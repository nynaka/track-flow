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


class NoteUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=255)
    content: str | None = None
    folder_id: int | None = None


class NoteSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folder_id: int | None
    title: str
    created_at: datetime
    updated_at: datetime


class NoteDetail(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    folder_id: int | None
    title: str
    content: str
    ancestors: list[NoteFolderAncestor] = []
    created_at: datetime
    updated_at: datetime


class NoteTreeResponse(BaseModel):
    folders: list[NoteFolderRead]
    notes: list[NoteSummary]
