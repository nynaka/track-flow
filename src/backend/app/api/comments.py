from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.comment import (
    CommentCreate,
    CommentUpdate,
    TaskCommentRead,
    WorkItemCommentRead,
)
from app.services import comment_service

router = APIRouter(tags=["comments"])


@router.post(
    "/tasks/{task_id}/comments",
    response_model=TaskCommentRead,
    status_code=status.HTTP_201_CREATED,
    summary="タスクコメント追加",
)
def create_task_comment(
    task_id: int, payload: CommentCreate, db: Session = Depends(get_db)
) -> TaskCommentRead:
    return comment_service.create_task_comment(db, task_id, payload)


@router.patch(
    "/task-comments/{comment_id}", response_model=TaskCommentRead, summary="タスクコメント修正"
)
def update_task_comment(
    comment_id: int, payload: CommentUpdate, db: Session = Depends(get_db)
) -> TaskCommentRead:
    return comment_service.update_task_comment(db, comment_id, payload)


@router.delete(
    "/task-comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="タスクコメント削除",
)
def delete_task_comment(comment_id: int, db: Session = Depends(get_db)) -> None:
    comment_service.delete_task_comment(db, comment_id)


@router.post(
    "/work-items/{item_id}/comments",
    response_model=WorkItemCommentRead,
    status_code=status.HTTP_201_CREATED,
    summary="作業項目コメント追加",
)
def create_work_item_comment(
    item_id: int, payload: CommentCreate, db: Session = Depends(get_db)
) -> WorkItemCommentRead:
    return comment_service.create_work_item_comment(db, item_id, payload)


@router.patch(
    "/work-item-comments/{comment_id}",
    response_model=WorkItemCommentRead,
    summary="作業項目コメント修正",
)
def update_work_item_comment(
    comment_id: int, payload: CommentUpdate, db: Session = Depends(get_db)
) -> WorkItemCommentRead:
    return comment_service.update_work_item_comment(db, comment_id, payload)


@router.delete(
    "/work-item-comments/{comment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="作業項目コメント削除",
)
def delete_work_item_comment(comment_id: int, db: Session = Depends(get_db)) -> None:
    comment_service.delete_work_item_comment(db, comment_id)
