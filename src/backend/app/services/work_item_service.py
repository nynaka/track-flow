from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.exceptions import AppError
from app.models.file import WorkItemAttachment
from app.models.task import Priority, Task
from app.models.work_item import WorkItem
from app.schemas.work_item import (
    WorkItemCreate,
    WorkItemDetail,
    WorkItemReorder,
    WorkItemScheduleUpdate,
    WorkItemUpdate,
)
from app.services.task_service import serialize_work_item_detail


def _check_dates(start: date | None, end: date | None, label: str) -> None:
    if start is not None and end is not None and start > end:
        raise AppError(
            status_code=400,
            code="INVALID_DATE_RANGE",
            message=f"{label}の開始日は終了日以前である必要があります。",
            details={"start": str(start), "end": str(end)},
        )


def _load_work_item(db: Session, item_id: int) -> WorkItem:
    stmt = (
        select(WorkItem)
        .where(WorkItem.id == item_id)
        .options(
            selectinload(WorkItem.comments),
            selectinload(WorkItem.attachments).selectinload(WorkItemAttachment.stored_file),
        )
    )
    item = db.scalars(stmt).first()
    if item is None:
        raise AppError(
            status_code=404,
            code="WORK_ITEM_NOT_FOUND",
            message="指定された作業項目が見つかりません。",
            details={"work_item_id": item_id},
        )
    return item


def create_work_item(db: Session, task_id: int, payload: WorkItemCreate) -> WorkItemDetail:
    task = db.get(Task, task_id)
    if task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )
    _check_dates(payload.planned_start_date, payload.planned_end_date, "予定期間")
    _check_dates(payload.actual_start_date, payload.actual_end_date, "実績期間")

    sort_order = payload.sort_order
    if sort_order is None:
        max_order = db.scalar(
            select(func.coalesce(func.max(WorkItem.sort_order), -1)).where(
                WorkItem.task_id == task_id
            )
        )
        sort_order = int(max_order) + 1

    initial_progress = 100 if payload.actual_end_date is not None else payload.progress
    item = WorkItem(
        task_id=task_id,
        title=payload.title,
        description=payload.description,
        priority=payload.priority.value,
        planned_start_date=payload.planned_start_date,
        planned_end_date=payload.planned_end_date,
        actual_start_date=payload.actual_start_date,
        actual_end_date=payload.actual_end_date,
        progress=initial_progress,
        sort_order=sort_order,
    )
    db.add(item)
    db.commit()
    return serialize_work_item_detail(_load_work_item(db, item.id))


def get_work_item(db: Session, item_id: int) -> WorkItemDetail:
    return serialize_work_item_detail(_load_work_item(db, item_id))


def update_work_item(db: Session, item_id: int, payload: WorkItemUpdate) -> WorkItemDetail:
    item = _load_work_item(db, item_id)
    updates = payload.model_dump(exclude_unset=True)

    new_p_start = updates.get("planned_start_date", item.planned_start_date)
    new_p_end = updates.get("planned_end_date", item.planned_end_date)
    new_a_start = updates.get("actual_start_date", item.actual_start_date)
    new_a_end = updates.get("actual_end_date", item.actual_end_date)

    _check_dates(new_p_start, new_p_end, "予定期間")
    _check_dates(new_a_start, new_a_end, "実績期間")

    for field, value in updates.items():
        if field == "priority":
            if value is not None:
                item.priority = Priority(value).value
            continue
        if field == "progress":
            if value is not None:
                item.progress = int(value)
            continue
        setattr(item, field, value)

    if item.actual_end_date is not None:
        item.progress = 100

    db.commit()
    return serialize_work_item_detail(_load_work_item(db, item_id))


def reorder_work_items(
    db: Session, task_id: int, payload: WorkItemReorder
) -> list[WorkItemDetail]:
    task = db.get(Task, task_id)
    if task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )

    stmt = (
        select(WorkItem)
        .where(WorkItem.task_id == task_id)
        .options(
            selectinload(WorkItem.comments),
            selectinload(WorkItem.attachments).selectinload(WorkItemAttachment.stored_file),
        )
    )
    items = db.scalars(stmt).all()
    items_by_id = {wi.id: wi for wi in items}
    requested_ids = payload.work_item_ids

    if len(requested_ids) != len(set(requested_ids)) or set(requested_ids) != set(
        items_by_id.keys()
    ):
        raise AppError(
            status_code=400,
            code="INVALID_REORDER_IDS",
            message="並び替え対象の作業項目ID一覧が不正です。",
            details={"task_id": task_id, "work_item_ids": requested_ids},
        )

    for order_idx, wi_id in enumerate(requested_ids):
        items_by_id[wi_id].sort_order = order_idx

    db.commit()
    ordered = [items_by_id[wi_id] for wi_id in requested_ids]
    return [serialize_work_item_detail(wi) for wi in ordered]


def update_work_item_schedule(
    db: Session, item_id: int, payload: WorkItemScheduleUpdate
) -> WorkItemDetail:
    item = _load_work_item(db, item_id)
    _check_dates(payload.planned_start_date, payload.planned_end_date, "予定期間")
    item.planned_start_date = payload.planned_start_date
    item.planned_end_date = payload.planned_end_date
    db.commit()
    return serialize_work_item_detail(_load_work_item(db, item_id))


def delete_work_item(db: Session, item_id: int) -> None:
    item = db.get(WorkItem, item_id)
    if item is None:
        raise AppError(
            status_code=404,
            code="WORK_ITEM_NOT_FOUND",
            message="指定された作業項目が見つかりません。",
            details={"work_item_id": item_id},
        )
    db.delete(item)
    db.commit()
