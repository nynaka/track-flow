from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.models.comment import TaskComment, WorkItemComment
from app.models.task import Task
from app.models.work_item import WorkItem
from app.schemas.comment import (
    CommentCreate,
    CommentUpdate,
    TaskCommentRead,
    WorkItemCommentRead,
)


def create_task_comment(db: Session, task_id: int, payload: CommentCreate) -> TaskCommentRead:
    if db.get(Task, task_id) is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )
    comment = TaskComment(task_id=task_id, body=payload.body)
    comment.tags = payload.tags
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return TaskCommentRead.model_validate(comment)


def update_task_comment(db: Session, comment_id: int, payload: CommentUpdate) -> TaskCommentRead:
    comment = db.get(TaskComment, comment_id)
    if comment is None:
        raise AppError(
            status_code=404,
            code="COMMENT_NOT_FOUND",
            message="指定されたコメントが見つかりません。",
            details={"comment_id": comment_id},
        )
    data = payload.model_dump(exclude_unset=True)
    if "body" in data and data["body"] is not None:
        comment.body = data["body"]
    if "tags" in data and data["tags"] is not None:
        comment.tags = payload.tags
    db.commit()
    db.refresh(comment)
    return TaskCommentRead.model_validate(comment)


def delete_task_comment(db: Session, comment_id: int) -> None:
    comment = db.get(TaskComment, comment_id)
    if comment is None:
        raise AppError(
            status_code=404,
            code="COMMENT_NOT_FOUND",
            message="指定されたコメントが見つかりません。",
            details={"comment_id": comment_id},
        )
    db.delete(comment)
    db.commit()


def create_work_item_comment(
    db: Session, work_item_id: int, payload: CommentCreate
) -> WorkItemCommentRead:
    if db.get(WorkItem, work_item_id) is None:
        raise AppError(
            status_code=404,
            code="WORK_ITEM_NOT_FOUND",
            message="指定された作業項目が見つかりません。",
            details={"work_item_id": work_item_id},
        )
    comment = WorkItemComment(work_item_id=work_item_id, body=payload.body)
    comment.tags = payload.tags
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return WorkItemCommentRead.model_validate(comment)


def update_work_item_comment(
    db: Session, comment_id: int, payload: CommentUpdate
) -> WorkItemCommentRead:
    comment = db.get(WorkItemComment, comment_id)
    if comment is None:
        raise AppError(
            status_code=404,
            code="COMMENT_NOT_FOUND",
            message="指定されたコメントが見つかりません。",
            details={"comment_id": comment_id},
        )
    data = payload.model_dump(exclude_unset=True)
    if "body" in data and data["body"] is not None:
        comment.body = data["body"]
    if "tags" in data and data["tags"] is not None:
        comment.tags = payload.tags
    db.commit()
    db.refresh(comment)
    return WorkItemCommentRead.model_validate(comment)


def delete_work_item_comment(db: Session, comment_id: int) -> None:
    comment = db.get(WorkItemComment, comment_id)
    if comment is None:
        raise AppError(
            status_code=404,
            code="COMMENT_NOT_FOUND",
            message="指定されたコメントが見つかりません。",
            details={"comment_id": comment_id},
        )
    db.delete(comment)
    db.commit()
