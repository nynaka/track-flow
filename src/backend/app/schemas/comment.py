from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class CommentCreate(BaseModel):
    body: str = Field(min_length=1)


class CommentUpdate(BaseModel):
    body: str = Field(min_length=1)


class TaskCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    task_id: int
    body: str
    created_at: datetime
    updated_at: datetime


class WorkItemCommentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    work_item_id: int
    body: str
    created_at: datetime
    updated_at: datetime
