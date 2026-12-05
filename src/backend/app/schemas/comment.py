from datetime import UTC, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models.comment import CommentTag


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


class CommentCreate(BaseModel):
    body: str = Field(min_length=1)
    tags: list[CommentTag] = Field(default_factory=list)


class CommentUpdate(BaseModel):
    body: str | None = Field(default=None, min_length=1)
    tags: list[CommentTag] | None = None


class TaskCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    body: str
    tags: list[CommentTag] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at", mode="after")
    @classmethod
    def ensure_utc_tz(cls, v: datetime) -> datetime:
        return _ensure_utc(v)


class WorkItemCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    work_item_id: int
    body: str
    tags: list[CommentTag] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime

    @field_validator("created_at", "updated_at", mode="after")
    @classmethod
    def ensure_utc_tz(cls, v: datetime) -> datetime:
        return _ensure_utc(v)
