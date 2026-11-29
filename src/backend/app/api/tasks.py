from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.models.task import ArchiveState, TaskStatus
from app.schemas.task import (
    TaskCreate,
    TaskDetail,
    TaskReorder,
    TaskSummary,
    TaskUpdate,
    TaskZipImportResult,
)
from app.services import task_export_service, task_service

router = APIRouter(prefix="/tasks", tags=["tasks"])


@router.get("", response_model=list[TaskSummary], summary="タスク一覧取得（WBS集約含む）")
def list_tasks(
    q: str | None = Query(default=None, description="キーワード検索"),
    date_from: date | None = Query(default=None, description="期間フィルタ開始日"),
    date_to: date | None = Query(default=None, description="期間フィルタ終了日"),
    statuses: list[TaskStatus] | None = Query(
        default=None, alias="status", description="表示対象ステータス（複数指定可）"
    ),
    exclude_statuses: list[TaskStatus] | None = Query(
        default=None, alias="exclude_status", description="除外ステータス（複数指定可）"
    ),
    archive_states: list[ArchiveState] | None = Query(
        default=None,
        alias="archive_state",
        description="表示対象アーカイブ状態（未指定時は active のみ）",
    ),
    include_archived: bool = Query(
        default=False,
        description="Archive / Deep Archive を含めて全件取得する場合は true",
    ),
    db: Session = Depends(get_db),
) -> list[TaskSummary]:
    return task_service.list_tasks(
        db,
        q=q,
        date_from=date_from,
        date_to=date_to,
        statuses=statuses,
        exclude_statuses=exclude_statuses,
        archive_states=archive_states,
        include_archived=include_archived,
    )


@router.post(
    "",
    response_model=TaskSummary,
    status_code=status.HTTP_201_CREATED,
    summary="タスク新規作成",
)
def create_task(payload: TaskCreate, db: Session = Depends(get_db)) -> TaskSummary:
    return task_service.create_task(db, payload)


@router.post(
    "/import",
    response_model=TaskZipImportResult,
    status_code=status.HTTP_201_CREATED,
    summary="タスク個別エクスポート ZIP からのインポート",
)
async def import_task_zip(
    file: UploadFile = File(...),
    parent_id: int | None = Form(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TaskZipImportResult:
    raw_bytes = await file.read()
    return task_export_service.import_task_from_zip(
        db=db,
        settings=settings,
        zip_bytes=raw_bytes,
        parent_id=parent_id,
    )


@router.patch(
    "/reorder",
    response_model=list[TaskSummary],
    summary="タスク表示順序の一括更新（WBS・カンバンボード並び替え用）",
)
def reorder_tasks(payload: TaskReorder, db: Session = Depends(get_db)) -> list[TaskSummary]:
    return task_service.reorder_tasks(db, payload)


@router.get("/{task_id}", response_model=TaskDetail, summary="タスク詳細取得")
def get_task(task_id: int, db: Session = Depends(get_db)) -> TaskDetail:
    return task_service.get_task_detail(db, task_id)


@router.patch("/{task_id}", response_model=TaskDetail, summary="タスク更新")
def update_task(task_id: int, payload: TaskUpdate, db: Session = Depends(get_db)) -> TaskDetail:
    return task_service.update_task(db, task_id, payload)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT, summary="タスク削除")
def delete_task(task_id: int, db: Session = Depends(get_db)) -> None:
    task_service.delete_task(db, task_id)


@router.get("/{task_id}/export", summary="タスク個別ZIPエクスポート（子タスク・WBS・添付含む）")
def export_task(
    task_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    zip_bytes, filename = task_export_service.build_task_export_zip(db, settings, task_id)
    encoded = quote(filename)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={
            "Content-Disposition": (
                f'attachment; filename="task-{task_id}.zip"; filename*=UTF-8\'\'{encoded}'
            ),
        },
    )
