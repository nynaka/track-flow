from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.models.comment import CommentTag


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


class WorkItemCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    work_item_id: int
    body: str
    tags: list[CommentTag] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
