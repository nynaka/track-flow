from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.work_item import (
    WorkItemCreate,
    WorkItemDetail,
    WorkItemReorder,
    WorkItemScheduleUpdate,
    WorkItemUpdate,
)
from app.services import work_item_service

router = APIRouter(tags=["work-items"])


@router.post(
    "/tasks/{task_id}/work-items",
    response_model=WorkItemDetail,
    status_code=status.HTTP_201_CREATED,
    summary="作業項目追加",
)
def create_work_item(
    task_id: int, payload: WorkItemCreate, db: Session = Depends(get_db)
) -> WorkItemDetail:
    return work_item_service.create_work_item(db, task_id, payload)


@router.patch(
    "/tasks/{task_id}/work-items/reorder",
    response_model=list[WorkItemDetail],
    summary="作業項目表示順序の一括更新（WBSドラッグ並び替え用）",
)
def reorder_work_items(
    task_id: int, payload: WorkItemReorder, db: Session = Depends(get_db)
) -> list[WorkItemDetail]:
    return work_item_service.reorder_work_items(db, task_id, payload)


@router.get("/work-items/{item_id}", response_model=WorkItemDetail, summary="作業項目詳細取得")
def get_work_item(item_id: int, db: Session = Depends(get_db)) -> WorkItemDetail:
    return work_item_service.get_work_item(db, item_id)


@router.patch("/work-items/{item_id}", response_model=WorkItemDetail, summary="作業項目更新")
def update_work_item(
    item_id: int, payload: WorkItemUpdate, db: Session = Depends(get_db)
) -> WorkItemDetail:
    return work_item_service.update_work_item(db, item_id, payload)


@router.patch(
    "/work-items/{item_id}/schedule",
    response_model=WorkItemDetail,
    summary="作業項目予定期間更新（WBSドラッグ/リサイズ用）",
)
def update_work_item_schedule(
    item_id: int, payload: WorkItemScheduleUpdate, db: Session = Depends(get_db)
) -> WorkItemDetail:
    return work_item_service.update_work_item_schedule(db, item_id, payload)


@router.delete(
    "/work-items/{item_id}", status_code=status.HTTP_204_NO_CONTENT, summary="作業項目削除"
)
def delete_work_item(item_id: int, db: Session = Depends(get_db)) -> None:
    work_item_service.delete_work_item(db, item_id)
