from pathlib import Path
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
    FileFolderCreate,
    FileFolderRead,
    FileFolderUpdate,
    FileTextContentRead,
    FileTrashPurgeRequest,
    FileVersionRead,
    OrphanCleanupResult,
    StoredFileDetail,
    StoredFileRead,
    StoredFileUpdate,
    StoredFileUploadRead,
    TaskAttachmentRead,
    TrashedFileFolderRead,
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
    unassigned_only: bool = Query(default=False, description="フォルダ未割当てファイルのみ表示"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[StoredFileRead]:
    return file_service.list_files(
        db,
        q=q,
        content_type=content_type,
        orphans_only=orphans_only,
        unassigned_only=unassigned_only,
        settings=settings,
    )


@router.post(
    "/files",
    response_model=StoredFileUploadRead,
    status_code=status.HTTP_201_CREATED,
    summary="ファイル管理への直接ファイルアップロード",
)
async def upload_file(
    file: UploadFile = File(...),
    description: str = Form(default=""),
    folder_id: int | None = Form(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> StoredFileUploadRead:
    return await file_service.upload_stored_file(
        db, settings, file, description=description, folder_id=folder_id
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


@router.get(
    "/file-folders",
    response_model=list[FileFolderRead],
    summary="ファイル管理フォルダ一覧",
)
def list_file_folders(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[FileFolderRead]:
    return file_service.list_file_folders(db, settings=settings)


@router.post(
    "/file-folders",
    response_model=FileFolderRead,
    status_code=status.HTTP_201_CREATED,
    summary="ファイル管理フォルダ作成",
)
def create_file_folder(
    payload: FileFolderCreate,
    db: Session = Depends(get_db),
) -> FileFolderRead:
    return file_service.create_file_folder(db, payload)


@router.get(
    "/file-folders/trash",
    response_model=list[TrashedFileFolderRead],
    summary="ゴミ箱ファイルフォルダ一覧",
)
def list_trashed_file_folders(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> list[TrashedFileFolderRead]:
    return file_service.list_trashed_file_folders(db, settings)


@router.patch(
    "/file-folders/{folder_id}",
    response_model=FileFolderRead,
    summary="ファイル管理フォルダ名・親フォルダ更新",
)
def update_file_folder(
    folder_id: int,
    payload: FileFolderUpdate,
    db: Session = Depends(get_db),
) -> FileFolderRead:
    return file_service.update_file_folder(db, folder_id, payload)


@router.delete(
    "/file-folders/{folder_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="ファイル管理フォルダをゴミ箱へ移動",
)
def delete_file_folder(
    folder_id: int,
    force: bool = Query(default=False, description="配下の参照リンクも解除してゴミ箱へ移動"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    file_service.delete_file_folder(db, settings, folder_id, force=force)


@router.post(
    "/file-folders/{folder_id}/restore",
    response_model=FileFolderRead,
    summary="ゴミ箱からファイル管理フォルダを復元",
)
def restore_file_folder(
    folder_id: int,
    db: Session = Depends(get_db),
) -> FileFolderRead:
    return file_service.restore_file_folder(db, folder_id)


@router.delete(
    "/file-folders/{folder_id}/permanent",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="ゴミ箱のファイル管理フォルダを永続削除",
)
def permanently_delete_file_folder(
    folder_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> None:
    file_service.permanently_delete_file_folder(db, settings, folder_id)


@router.get("/files/{file_id}", response_model=StoredFileDetail, summary="ファイル詳細・参照元一覧")
def get_file_detail(file_id: int, db: Session = Depends(get_db)) -> StoredFileDetail:
    return file_service.get_file_detail(db, file_id)


@router.patch(
    "/files/{file_id}",
    response_model=StoredFileDetail,
    summary="アップロード済みファイルの説明・フォルダ更新",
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


@router.get(
    "/files/{file_id}/versions",
    response_model=list[FileVersionRead],
    summary="ファイルの過去バージョン一覧",
)
def list_file_versions(
    file_id: int,
    db: Session = Depends(get_db),
) -> list[FileVersionRead]:
    return file_service.list_file_versions(db, file_id)


@router.get(
    "/files/{file_id}/text",
    response_model=FileTextContentRead,
    summary="最新バージョンファイルのテキスト内容取得（差分比較用）",
)
def get_file_text(
    file_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> FileTextContentRead:
    return file_service.get_file_text_content(db, settings, file_id)


@router.get(
    "/files/{file_id}/versions/{version_id}/text",
    response_model=FileTextContentRead,
    summary="過去バージョンファイルのテキスト内容取得（差分比較用）",
)
def get_file_version_text(
    file_id: int,
    version_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> FileTextContentRead:
    return file_service.get_file_version_text_content(db, settings, file_id, version_id)


@router.get(
    "/files/{file_id}/versions/{version_id}/download",
    summary="過去バージョンファイルのダウンロード",
)
def download_file_version(
    file_id: int,
    version_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    ver, full_path = file_service.get_file_version_for_download(db, settings, file_id, version_id)
    raw_path = Path(ver.original_filename)
    versioned_name = file_service.sanitize_filename(
        f"{raw_path.stem}_v{ver.version_number}{raw_path.suffix}"
    )
    encoded_name = quote(versioned_name)
    return FileResponse(
        path=full_path,
        media_type=ver.content_type or "application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{encoded_name}",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post(
    "/files/{file_id}/versions/{version_id}/restore",
    response_model=StoredFileDetail,
    summary="過去バージョンを最新版として復元",
)
def restore_file_version(
    file_id: int,
    version_id: int,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> StoredFileDetail:
    return file_service.restore_file_version(db, settings, file_id, version_id)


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
