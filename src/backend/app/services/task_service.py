from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.exceptions import AppError
from app.models.file import TaskAttachment, WorkItemAttachment
from app.models.task import ArchiveState, Priority, Task, TaskStatus
from app.models.work_item import WorkItem
from app.schemas.comment import TaskCommentRead, WorkItemCommentRead
from app.schemas.file import AttachmentRead, TaskAttachmentRead
from app.schemas.task import (
    TaskAncestor,
    TaskCreate,
    TaskDetail,
    TaskReorder,
    TaskSummary,
    TaskUpdate,
)
from app.schemas.work_item import WorkItemDetail
from app.services.wbs_service import get_wbs_aggregates


def _serialize_attachment(att: WorkItemAttachment) -> AttachmentRead:
    return AttachmentRead(
        id=att.id,
        work_item_id=att.work_item_id,
        file_id=att.file_id,
        display_filename=att.display_filename,
        description=att.description,
        sha256_hash=att.stored_file.sha256_hash,
        content_type=att.stored_file.content_type,
        file_size=att.stored_file.file_size,
        deduplicated=False,
        created_at=att.created_at,
        updated_at=att.updated_at,
    )


def _serialize_task_attachment(att: TaskAttachment) -> TaskAttachmentRead:
    return TaskAttachmentRead(
        id=att.id,
        task_id=att.task_id,
        file_id=att.file_id,
        display_filename=att.display_filename,
        description=att.description,
        sha256_hash=att.stored_file.sha256_hash,
        content_type=att.stored_file.content_type,
        file_size=att.stored_file.file_size,
        deduplicated=False,
        created_at=att.created_at,
        updated_at=att.updated_at,
    )


def serialize_work_item_detail(item: WorkItem) -> WorkItemDetail:
    return WorkItemDetail(
        id=item.id,
        task_id=item.task_id,
        title=item.title,
        description=item.description,
        priority=Priority(item.priority),
        planned_start_date=item.planned_start_date,
        planned_end_date=item.planned_end_date,
        actual_start_date=item.actual_start_date,
        actual_end_date=item.actual_end_date,
        progress=item.progress,
        sort_order=item.sort_order,
        attachment_count=len(item.attachments),
        comment_count=len(item.comments),
        created_at=item.created_at,
        updated_at=item.updated_at,
        attachments=[_serialize_attachment(a) for a in item.attachments],
        comments=[WorkItemCommentRead.model_validate(c) for c in item.comments],
    )


def _validate_parent(db: Session, task_id: int | None, new_parent_id: int | None) -> None:
    if new_parent_id is None:
        return
    if task_id is not None and new_parent_id == task_id:
        raise AppError(
            status_code=400,
            code="CIRCULAR_REFERENCE",
            message="自分自身を親タスクに設定することはできません。",
            details={"task_id": task_id, "parent_id": new_parent_id},
        )
    parent = db.get(Task, new_parent_id)
    if parent is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定された親タスクが見つかりません。",
            details={"parent_id": new_parent_id},
        )
    if task_id is not None:
        visited: set[int] = set()
        curr_id: int | None = parent.parent_id
        while curr_id is not None:
            if curr_id == task_id:
                raise AppError(
                    status_code=400,
                    code="CIRCULAR_REFERENCE",
                    message="子孫タスクを親タスクに設定することはできません（循環参照）。",
                    details={"task_id": task_id, "parent_id": new_parent_id},
                )
            if curr_id in visited:
                break
            visited.add(curr_id)
            curr = db.get(Task, curr_id)
            curr_id = curr.parent_id if curr else None


def list_tasks(
    db: Session,
    q: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    statuses: list[TaskStatus] | None = None,
    exclude_statuses: list[TaskStatus] | None = None,
    archive_states: list[ArchiveState] | None = None,
    include_archived: bool = False,
) -> list[TaskSummary]:
    tasks = db.scalars(select(Task).order_by(Task.sort_order, Task.id)).all()
    task_by_id = {t.id: t for t in tasks}
    aggregates = get_wbs_aggregates(db)

    allowed_statuses = {s.value for s in statuses} if statuses else None
    excluded_statuses = {s.value for s in exclude_statuses} if exclude_statuses else None
    if archive_states is not None:
        allowed_archive_states: set[str] | None = {a.value for a in archive_states}
    elif include_archived:
        allowed_archive_states = None
    else:
        allowed_archive_states = {ArchiveState.ACTIVE.value}
    keyword = q.strip().lower() if q else None
    results: list[TaskSummary] = []
    for task in tasks:
        if allowed_archive_states is not None and task.archive_state not in allowed_archive_states:
            continue
        if allowed_statuses is not None and task.status not in allowed_statuses:
            continue
        if excluded_statuses is not None and task.status in excluded_statuses:
            continue

        agg = aggregates.get(task.id)
        p_start = agg.planned_start_date if agg else None
        p_end = agg.planned_end_date if agg else None
        a_start = agg.actual_start_date if agg else None
        a_end = agg.actual_end_date if agg else None
        agg_progress = agg.progress if agg else None
        wi_count = agg.work_item_count if agg else 0

        if (
            keyword
            and keyword not in task.title.lower()
            and keyword not in task.description.lower()
        ):
            continue

        if date_from is not None:
            latest_end = max([d for d in (p_end, a_end, p_start, a_start) if d], default=None)
            if latest_end is None or latest_end < date_from:
                continue

        if date_to is not None:
            earliest_start = min([d for d in (p_start, a_start, p_end, a_end) if d], default=None)
            if earliest_start is None or earliest_start > date_to:
                continue

        parent_task = task_by_id.get(task.parent_id) if task.parent_id is not None else None
        results.append(
            TaskSummary(
                id=task.id,
                parent_id=task.parent_id,
                parent_title=parent_task.title if parent_task else None,
                parent_status=TaskStatus(parent_task.status) if parent_task else None,
                title=task.title,
                description=task.description,
                status=TaskStatus(task.status),
                priority=Priority(task.priority),
                archive_state=ArchiveState(task.archive_state),
                sort_order=task.sort_order,
                planned_start_date=p_start,
                planned_end_date=p_end,
                actual_start_date=a_start,
                actual_end_date=a_end,
                progress=agg_progress,
                work_item_count=wi_count,
                created_at=task.created_at,
                updated_at=task.updated_at,
            )
        )
    return results


def create_task(db: Session, payload: TaskCreate) -> TaskSummary:
    _validate_parent(db, None, payload.parent_id)
    max_order = db.scalar(select(func.max(Task.sort_order)))
    next_order = (max_order + 1) if max_order is not None else 0
    task = Task(
        title=payload.title,
        description=payload.description,
        parent_id=payload.parent_id,
        status=payload.status.value,
        priority=payload.priority.value,
        archive_state=payload.archive_state.value,
        sort_order=next_order,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    parent_task = db.get(Task, task.parent_id) if task.parent_id is not None else None
    return TaskSummary(
        id=task.id,
        parent_id=task.parent_id,
        parent_title=parent_task.title if parent_task else None,
        parent_status=TaskStatus(parent_task.status) if parent_task else None,
        title=task.title,
        description=task.description,
        status=TaskStatus(task.status),
        priority=Priority(task.priority),
        archive_state=ArchiveState(task.archive_state),
        sort_order=task.sort_order,
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def get_task_detail(db: Session, task_id: int) -> TaskDetail:
    stmt = (
        select(Task)
        .where(Task.id == task_id)
        .options(
            selectinload(Task.children),
            selectinload(Task.comments),
            selectinload(Task.attachments).selectinload(TaskAttachment.stored_file),
            selectinload(Task.work_items).selectinload(WorkItem.comments),
            selectinload(Task.work_items)
            .selectinload(WorkItem.attachments)
            .selectinload(WorkItemAttachment.stored_file),
        )
    )
    task = db.scalars(stmt).first()
    if task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )

    ancestors: list[TaskAncestor] = []
    visited: set[int] = {task.id}
    curr_parent_id = task.parent_id
    while curr_parent_id is not None and curr_parent_id not in visited:
        visited.add(curr_parent_id)
        parent = db.get(Task, curr_parent_id)
        if parent is None:
            break
        ancestors.append(
            TaskAncestor(id=parent.id, title=parent.title, status=TaskStatus(parent.status))
        )
        curr_parent_id = parent.parent_id
    ancestors.reverse()

    return TaskDetail(
        id=task.id,
        parent_id=task.parent_id,
        title=task.title,
        description=task.description,
        status=TaskStatus(task.status),
        priority=Priority(task.priority),
        archive_state=ArchiveState(task.archive_state),
        sort_order=task.sort_order,
        ancestors=ancestors,
        children_ids=[c.id for c in task.children],
        work_items=[serialize_work_item_detail(wi) for wi in task.work_items],
        comments=[TaskCommentRead.model_validate(c) for c in task.comments],
        attachments=[_serialize_task_attachment(a) for a in task.attachments],
        created_at=task.created_at,
        updated_at=task.updated_at,
    )


def update_task(db: Session, task_id: int, payload: TaskUpdate) -> TaskDetail:
    task = db.get(Task, task_id)
    if task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "parent_id" in updates:
        _validate_parent(db, task.id, updates["parent_id"])
        task.parent_id = updates["parent_id"]
    if "title" in updates and updates["title"] is not None:
        task.title = updates["title"]
    if "description" in updates and updates["description"] is not None:
        task.description = updates["description"]
    if "status" in updates and updates["status"] is not None:
        task.status = TaskStatus(updates["status"]).value
    if "priority" in updates and updates["priority"] is not None:
        task.priority = Priority(updates["priority"]).value
    if "archive_state" in updates and updates["archive_state"] is not None:
        task.archive_state = ArchiveState(updates["archive_state"]).value

    db.commit()
    return get_task_detail(db, task_id)


def delete_task(db: Session, task_id: int) -> None:
    task = db.get(Task, task_id)
    if task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )
    db.delete(task)
    db.commit()


def reorder_tasks(db: Session, payload: TaskReorder) -> list[TaskSummary]:
    if len(set(payload.task_ids)) != len(payload.task_ids):
        raise AppError(
            status_code=400,
            code="DUPLICATE_TASK_IDS",
            message="並び替え対象に重複したタスクIDが含まれています。",
        )

    all_tasks = list(db.scalars(select(Task).order_by(Task.sort_order, Task.id)).all())
    by_id = {t.id: t for t in all_tasks}
    missing = [tid for tid in payload.task_ids if tid not in by_id]
    if missing:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"missing_ids": missing},
        )

    target_set = set(payload.task_ids)
    ordered_targets = iter(payload.task_ids)
    rebuilt_ids = [
        next(ordered_targets) if t.id in target_set else t.id for t in all_tasks
    ]
    for idx, tid in enumerate(rebuilt_ids):
        by_id[tid].sort_order = idx

    db.commit()
    return list_tasks(db, include_archived=True)
