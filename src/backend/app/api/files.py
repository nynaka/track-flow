from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.file import (
    AttachmentLinkRequest,
    AttachmentRead,
    AttachmentUpdate,
    FileTrashPurgeRequest,
    OrphanCleanupResult,
    StoredFileDetail,
    StoredFileRead,
    StoredFileUpdate,
    TaskAttachmentRead,
    TrashedFileRead,
)
from app.services import file_service

router = APIRouter(tags=["files"])


@router.post(
    "/work-items/{item_id}/attachments",
    response_model=AttachmentRead,
    status_code=status.HTTP_201_CREATED,
    summary="ファイルアップロード＆添付リンク作成",
)
async def upload_attachment(
    item_id: int,
    file: UploadFile = File(...),
    description: str = Form(default=""),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AttachmentRead:
    return await file_service.upload_attachment(db, settings, item_id, file, description)


@router.post(
    "/work-items/{item_id}/attachments/link",
    response_model=AttachmentRead,
    status_code=status.HTTP_201_CREATED,
    summary="既存ファイルを作業項目へリンク",
)
def link_attachment(
    item_id: int,
    payload: AttachmentLinkRequest,
    db: Session = Depends(get_db),
) -> AttachmentRead:
    return file_service.link_existing_file(db, item_id, payload)


@router.patch(
    "/attachments/{attachment_id}",
    response_model=AttachmentRead,
    summary="添付リンクの説明・表示ファイル名更新",
)
def update_attachment(
    attachment_id: int,
    payload: AttachmentUpdate,
    db: Session = Depends(get_db),
) -> AttachmentRead:
    return file_service.update_attachment(db, attachment_id, payload)


@router.delete(
    "/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="作業項目からの添付リンク解除",
)
def unlink_attachment(attachment_id: int, db: Session = Depends(get_db)) -> None:
    file_service.unlink_attachment(db, attachment_id)


@router.post(
    "/tasks/{task_id}/attachments",
    response_model=TaskAttachmentRead,
    status_code=status.HTTP_201_CREATED,
    summary="タスクへのファイルアップロード＆添付リンク作成",
)
async def upload_task_attachment(
    task_id: int,
    file: UploadFile = File(...),
    description: str = Form(default=""),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> TaskAttachmentRead:
    return await file_service.upload_task_attachment(db, settings, task_id, file, description)


@router.post(
    "/tasks/{task_id}/attachments/link",
    response_model=TaskAttachmentRead,
    status_code=status.HTTP_201_CREATED,
    summary="既存ファイルをタスクへリンク",
)
def link_task_attachment(
    task_id: int,
    payload: AttachmentLinkRequest,
    db: Session = Depends(get_db),
) -> TaskAttachmentRead:
    return file_service.link_existing_file_to_task(db, task_id, payload)


@router.patch(
    "/task-attachments/{attachment_id}",
    response_model=TaskAttachmentRead,
    summary="タスク添付リンクの説明・表示ファイル名更新",
)
def update_task_attachment(
    attachment_id: int,
    payload: AttachmentUpdate,
    db: Session = Depends(get_db),
) -> TaskAttachmentRead:
    return file_service.update_task_attachment(db, attachment_id, payload)


@router.delete(
    "/task-attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="タスクからの添付リンク解除",
)
def unlink_task_attachment(attachment_id: int, db: Session = Depends(get_db)) -> None:
    file_service.unlink_task_attachment(db, attachment_id)


@router.get("/files", response_model=list[StoredFileRead], summary="アップロード済みファイル一覧")
def list_files(
    q: str | None = Query(default=None, description="ファイル名・ハッシュ検索"),
    content_type: str | None = Query(default=None, description="MIMEプレフィックスフィルタ"),
    orphans_only: bool = Query(default=False, description="未参照ファイルのみ表示"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[StoredFileRead]:
    return file_service.list_files(
        db, q=q, content_type=content_type, orphans_only=orphans_only, settings=settings
    )


@router.get("/files/trash", response_model=list[TrashedFileRead], summary="ゴミ箱ファイル一覧")
def list_file_trash(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[TrashedFileRead]:
    return file_service.list_trashed_files(db, settings)


@router.post(
    "/files/trash/purge",
    response_model=OrphanCleanupResult,
    summary="ゴミ箱のファイルを選択して永続削除",
)
def purge_file_trash(
    payload: FileTrashPurgeRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrphanCleanupResult:
    return file_service.purge_file_trash(db, settings, payload)


@router.delete(
    "/files/orphans",
    response_model=OrphanCleanupResult,
    summary="未参照ファイルを一括でゴミ箱へ移動",
)
def cleanup_orphans(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> OrphanCleanupResult:
    return file_service.cleanup_orphan_files(db, settings)


@router.get("/files/{file_id}", response_model=StoredFileDetail, summary="ファイル詳細・参照元一覧")
def get_file_detail(file_id: int, db: Session = Depends(get_db)) -> StoredFileDetail:
    return file_service.get_file_detail(db, file_id)


@router.patch(
    "/files/{file_id}",
    response_model=StoredFileDetail,
    summary="アップロード済みファイルの説明更新",
)
def update_file(
    file_id: int,
    payload: StoredFileUpdate,
    db: Session = Depends(get_db),
) -> StoredFileDetail:
    return file_service.update_file(db, file_id, payload)


@router.get("/files/{file_id}/download", summary="ファイルダウンロード")
def download_file(
    file_id: int,
    filename: str | None = Query(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    stored, full_path = file_service.get_file_for_download(db, settings, file_id)
    dl_name = file_service.sanitize_filename(filename or stored.original_filename)
    encoded_name = quote(dl_name)
    return FileResponse(
        path=full_path,
        media_type=stored.content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{encoded_name}",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.delete(
    "/files/{file_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="ファイルをゴミ箱へ移動",
)
def delete_file(
    file_id: int,
    force: bool = Query(default=False, description="参照リンクごと解除してゴミ箱へ移動"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    file_service.delete_file(db, settings, file_id, force=force)


@router.post(
    "/files/{file_id}/restore",
    response_model=StoredFileDetail,
    summary="ゴミ箱からファイルを復元",
)
def restore_file(file_id: int, db: Session = Depends(get_db)) -> StoredFileDetail:
    return file_service.restore_file(db, file_id)


@router.delete(
    "/files/{file_id}/permanent",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="ゴミ箱のファイルを永続削除",
)
def permanently_delete_file(
    file_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    file_service.permanently_delete_file(db, settings, file_id)
