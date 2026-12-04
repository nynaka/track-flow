import json
from datetime import datetime
from enum import StrEnum

from sqlalchemy import DateTime, ForeignKey, Index, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base
from app.models.task import utcnow


class CommentTag(StrEnum):
    KEEP = "keep"
    PROBLEM = "problem"
    TRY = "try"
    KNOWLEDGE = "knowledge"


COMMENT_TAG_ORDER: tuple[CommentTag, ...] = (
    CommentTag.KEEP,
    CommentTag.PROBLEM,
    CommentTag.TRY,
    CommentTag.KNOWLEDGE,
)


def serialize_comment_tags(tags: list[CommentTag] | list[str] | None) -> str:
    if not tags:
        return "[]"
    valid_set = {CommentTag(t) for t in tags}
    ordered = [t.value for t in COMMENT_TAG_ORDER if t in valid_set]
    return json.dumps(ordered)


def deserialize_comment_tags(raw: str | None) -> list[CommentTag]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except (ValueError, TypeError):
        return []
    if not isinstance(parsed, list):
        return []
    valid_set: set[CommentTag] = set()
    for item in parsed:
        try:
            valid_set.add(CommentTag(str(item)))
        except ValueError:
            continue
    return [t for t in COMMENT_TAG_ORDER if t in valid_set]


class TaskComment(Base):
    __tablename__ = "task_comments"
    __table_args__ = (Index("idx_task_comments_task_created", "task_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=False,
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    tags_json: Mapped[str] = mapped_column("tags", Text, nullable=False, default="[]")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    task: Mapped["Task"] = relationship("Task", back_populates="comments")  # noqa: F821

    @property
    def tags(self) -> list[CommentTag]:
        return deserialize_comment_tags(self.tags_json)

    @tags.setter
    def tags(self, value: list[CommentTag] | list[str] | None) -> None:
        self.tags_json = serialize_comment_tags(value)


class WorkItemComment(Base):
    __tablename__ = "work_item_comments"
    __table_args__ = (Index("idx_work_item_comments_item_created", "work_item_id", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    work_item_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("work_items.id", ondelete="CASCADE"),
        nullable=False,
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)
    tags_json: Mapped[str] = mapped_column("tags", Text, nullable=False, default="[]")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    work_item: Mapped["WorkItem"] = relationship(  # noqa: F821
        "WorkItem", back_populates="comments"
    )

    @property
    def tags(self) -> list[CommentTag]:
        return deserialize_comment_tags(self.tags_json)

    @tags.setter
    def tags(self, value: list[CommentTag] | list[str] | None) -> None:
        self.tags_json = serialize_comment_tags(value)
