import hashlib
import os
import shutil
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.exceptions import AppError
from app.models.file import FileFolder, StoredFile, TaskAttachment, WorkItemAttachment
from app.models.task import Task, utcnow
from app.models.work_item import WorkItem
from app.schemas.file import (
    AttachmentLinkRequest,
    AttachmentRead,
    AttachmentUpdate,
    FileFolderAncestor,
    FileFolderCreate,
    FileFolderRead,
    FileFolderUpdate,
    FileReferenceRead,
    FileTrashPurgeRequest,
    OrphanCleanupResult,
    StoredFileDetail,
    StoredFileRead,
    StoredFileUpdate,
    StoredFileUploadRead,
    TaskAttachmentRead,
    TrashedFileFolderRead,
    TrashedFileRead,
)

CHUNK_SIZE = 1024 * 1024  # 1MB
TRASH_RETENTION_DAYS = 90


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _collect_descendant_file_folder_ids(db: Session, root_folder_id: int) -> list[int]:
    all_folders = db.scalars(select(FileFolder)).all()
    children_map: dict[int | None, list[int]] = {}
    for f in all_folders:
        children_map.setdefault(f.parent_id, []).append(f.id)

    result: list[int] = []
    stack = [root_folder_id]
    visited: set[int] = set()
    while stack:
        curr = stack.pop()
        if curr in visited:
            continue
        visited.add(curr)
        result.append(curr)
        for child_id in children_map.get(curr, []):
            stack.append(child_id)
    return result


def _validate_file_folder_parent(
    db: Session, folder_id: int | None, new_parent_id: int | None
) -> None:
    if new_parent_id is None:
        return
    if folder_id is not None and new_parent_id == folder_id:
        raise AppError(
            status_code=400,
            code="CIRCULAR_REFERENCE",
            message="自分自身を親フォルダに設定することはできません。",
            details={"folder_id": folder_id, "parent_id": new_parent_id},
        )
    parent = db.get(FileFolder, new_parent_id)
    if parent is None or parent.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_FOLDER_NOT_FOUND",
            message="指定された親フォルダが見つかりません。",
            details={"parent_id": new_parent_id},
        )
    if folder_id is not None:
        visited: set[int] = set()
        curr_id: int | None = parent.parent_id
        while curr_id is not None:
            if curr_id == folder_id:
                raise AppError(
                    status_code=400,
                    code="CIRCULAR_REFERENCE",
                    message="子孫フォルダを親フォルダに設定することはできません（循環参照）。",
                    details={"folder_id": folder_id, "parent_id": new_parent_id},
                )
            if curr_id in visited:
                break
            visited.add(curr_id)
            curr = db.get(FileFolder, curr_id)
            curr_id = curr.parent_id if curr else None


def _build_file_folder_ancestors(
    db: Session, folder_id: int | None, include_trashed: bool = False
) -> list[FileFolderAncestor]:
    ancestors: list[FileFolderAncestor] = []
    visited: set[int] = set()
    curr_id = folder_id
    while curr_id is not None and curr_id not in visited:
        visited.add(curr_id)
        folder = db.get(FileFolder, curr_id)
        if folder is None or (not include_trashed and folder.deleted_at is not None):
            break
        ancestors.append(FileFolderAncestor(id=folder.id, name=folder.name))
        curr_id = folder.parent_id
    ancestors.reverse()
    return ancestors


def purge_expired_file_trash(db: Session, settings: Settings) -> OrphanCleanupResult:
    cutoff = utcnow() - timedelta(days=TRASH_RETENTION_DAYS)
    trashed = db.scalars(
        select(StoredFile)
        .where(StoredFile.deleted_at.is_not(None))
        .options(
            selectinload(StoredFile.attachments),
            selectinload(StoredFile.task_attachments),
        )
    ).all()
    expired_folders = [
        f
        for f in db.scalars(select(FileFolder).where(FileFolder.deleted_at.is_not(None))).all()
        if f.deleted_at is not None and _ensure_utc(f.deleted_at) <= cutoff
    ]

    deleted_count = 0
    freed_bytes = 0
    paths_to_remove: list[Path] = []
    for stored in trashed:
        if stored.deleted_at is None or _ensure_utc(stored.deleted_at) > cutoff:
            continue
        for att in list(stored.attachments):
            db.delete(att)
        for task_att in list(stored.task_attachments):
            db.delete(task_att)
        deleted_count += 1
        freed_bytes += stored.file_size
        paths_to_remove.append(settings.upload_dir / stored.stored_path)
        db.delete(stored)

    expired_folder_ids = {f.id for f in expired_folders}
    if expired_folder_ids:
        for child_folder in db.scalars(
            select(FileFolder).where(FileFolder.parent_id.in_(expired_folder_ids))
        ).all():
            if child_folder.id not in expired_folder_ids:
                child_folder.parent_id = None
        for child_file in db.scalars(
            select(StoredFile).where(StoredFile.folder_id.in_(expired_folder_ids))
        ).all():
            if child_file.deleted_at is None or _ensure_utc(child_file.deleted_at) > cutoff:
                child_file.folder_id = None
        db.flush()

    deleted_folders = 0
    for folder in expired_folders:
        if db.get(FileFolder, folder.id) is not None:
            db.delete(folder)
            deleted_folders += 1

    if deleted_count > 0 or deleted_folders > 0:
        db.commit()
        for path in paths_to_remove:
            path.unlink(missing_ok=True)
    return OrphanCleanupResult(
        deleted_count=deleted_count,
        freed_bytes=freed_bytes,
        deleted_folders=deleted_folders,
    )


def compute_relative_storage_path(sha256_hash: str) -> str:
    return f"{sha256_hash[:2]}/{sha256_hash[2:4]}/{sha256_hash}"


def sanitize_filename(raw_name: str | None) -> str:
    if not raw_name:
        return "unnamed"
    cleaned = Path(raw_name.replace("\\", "/")).name.strip()
    return cleaned[:255] or "unnamed"


def _to_attachment_read(
    att: WorkItemAttachment, stored: StoredFile, deduplicated: bool = False
) -> AttachmentRead:
    return AttachmentRead(
        id=att.id,
        work_item_id=att.work_item_id,
        file_id=att.file_id,
        display_filename=att.display_filename,
        description=att.description,
        sha256_hash=stored.sha256_hash,
        content_type=stored.content_type,
        file_size=stored.file_size,
        deduplicated=deduplicated,
        created_at=att.created_at,
        updated_at=att.updated_at,
    )


def _to_task_attachment_read(
    att: TaskAttachment, stored: StoredFile, deduplicated: bool = False
) -> TaskAttachmentRead:
    return TaskAttachmentRead(
        id=att.id,
        task_id=att.task_id,
        file_id=att.file_id,
        display_filename=att.display_filename,
        description=att.description,
        sha256_hash=stored.sha256_hash,
        content_type=stored.content_type,
        file_size=stored.file_size,
        deduplicated=deduplicated,
        created_at=att.created_at,
        updated_at=att.updated_at,
    )


async def _stream_upload_to_temp(
    settings: Settings, file: UploadFile
) -> tuple[Path, str, int, str, str]:
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    tmp_dir = settings.upload_dir / ".tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    hasher = hashlib.sha256()
    total_size = 0
    fd, tmp_path_str = tempfile.mkstemp(dir=tmp_dir, prefix="upload_")
    tmp_path = Path(tmp_path_str)

    try:
        with os.fdopen(fd, "wb") as out_f:
            while True:
                chunk = await file.read(CHUNK_SIZE)
                if not chunk:
                    break
                total_size += len(chunk)
                if total_size > settings.max_upload_size_bytes:
                    raise AppError(
                        status_code=413,
                        code="FILE_TOO_LARGE",
                        message="ファイルサイズが上限を超えています。",
                        details={
                            "max_bytes": settings.max_upload_size_bytes,
                            "received_bytes": total_size,
                        },
                    )
                hasher.update(chunk)
                out_f.write(chunk)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise

    sha256_hash = hasher.hexdigest()
    display_name = sanitize_filename(file.filename)
    content_type = file.content_type or "application/octet-stream"
    return tmp_path, sha256_hash, total_size, display_name, content_type


def _persist_new_stored_file(
    db: Session,
    settings: Settings,
    tmp_path: Path,
    sha256_hash: str,
    total_size: int,
    display_name: str,
    content_type: str,
    description: str = "",
    folder_id: int | None = None,
) -> tuple[StoredFile, bool]:
    rel_path = compute_relative_storage_path(sha256_hash)
    dest_path = settings.upload_dir / rel_path
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if not dest_path.exists():
        shutil.move(str(tmp_path), str(dest_path))
    else:
        tmp_path.unlink(missing_ok=True)

    stored = StoredFile(
        folder_id=folder_id,
        sha256_hash=sha256_hash,
        stored_path=rel_path,
        original_filename=display_name,
        description=description,
        content_type=content_type,
        file_size=total_size,
    )
    deduplicated = False
    try:
        db.add(stored)
        db.flush()
    except IntegrityError:
        db.rollback()
        stored = db.scalars(
            select(StoredFile).where(StoredFile.sha256_hash == sha256_hash)
        ).one()
        deduplicated = True
    return stored, deduplicated


async def upload_stored_file(
    db: Session,
    settings: Settings,
    file: UploadFile,
    description: str = "",
    folder_id: int | None = None,
) -> StoredFileUploadRead:
    if folder_id is not None:
        folder = db.get(FileFolder, folder_id)
        if folder is None or folder.deleted_at is not None:
            raise AppError(
                status_code=404,
                code="FILE_FOLDER_NOT_FOUND",
                message="指定されたフォルダが見つかりません。",
                details={"folder_id": folder_id},
            )

    tmp_path, sha256_hash, total_size, display_name, content_type = await _stream_upload_to_temp(
        settings, file
    )

    try:
        existing_file = db.scalars(
            select(StoredFile).where(StoredFile.sha256_hash == sha256_hash)
        ).first()

        if existing_file is not None:
            tmp_path.unlink(missing_ok=True)
            was_trashed = existing_file.deleted_at is not None
            if was_trashed:
                existing_file.deleted_at = None
                existing_file.folder_id = folder_id
                if description:
                    existing_file.description = description
            else:
                if existing_file.folder_id is None and folder_id is not None:
                    existing_file.folder_id = folder_id
                if not existing_file.description and description:
                    existing_file.description = description
            db.commit()
            detail = get_file_detail(db, existing_file.id)
            return StoredFileUploadRead(**detail.model_dump(), deduplicated=True)

        stored, deduplicated = _persist_new_stored_file(
            db,
            settings,
            tmp_path,
            sha256_hash,
            total_size,
            display_name,
            content_type,
            description,
            folder_id=folder_id,
        )
        db.commit()
        detail = get_file_detail(db, stored.id)
        return StoredFileUploadRead(**detail.model_dump(), deduplicated=deduplicated)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


async def upload_attachment(
    db: Session,
    settings: Settings,
    work_item_id: int,
    file: UploadFile,
    description: str = "",
) -> AttachmentRead:
    work_item = db.get(WorkItem, work_item_id)
    if work_item is None:
        raise AppError(
            status_code=404,
            code="WORK_ITEM_NOT_FOUND",
            message="指定された作業項目が見つかりません。",
            details={"work_item_id": work_item_id},
        )

    tmp_path, sha256_hash, total_size, display_name, content_type = await _stream_upload_to_temp(
        settings, file
    )

    try:
        existing_file = db.scalars(
            select(StoredFile).where(StoredFile.sha256_hash == sha256_hash)
        ).first()

        if existing_file is not None:
            tmp_path.unlink(missing_ok=True)
            if existing_file.deleted_at is not None:
                existing_file.deleted_at = None
            dup = db.scalars(
                select(WorkItemAttachment).where(
                    WorkItemAttachment.work_item_id == work_item_id,
                    WorkItemAttachment.file_id == existing_file.id,
                )
            ).first()
            if dup is not None:
                raise AppError(
                    status_code=409,
                    code="DUPLICATE_ATTACHMENT",
                    message="同一のファイルが既にこの作業項目に添付されています。",
                    details={"work_item_id": work_item_id, "sha256_hash": sha256_hash},
                )
            att = WorkItemAttachment(
                work_item_id=work_item_id,
                file_id=existing_file.id,
                display_filename=display_name,
                description=description,
            )
            db.add(att)
            db.commit()
            db.refresh(att)
            return _to_attachment_read(att, existing_file, deduplicated=True)

        stored, deduplicated = _persist_new_stored_file(
            db, settings, tmp_path, sha256_hash, total_size, display_name, content_type, description
        )
        att = WorkItemAttachment(
            work_item_id=work_item_id,
            file_id=stored.id,
            display_filename=display_name,
            description=description,
        )
        try:
            db.add(att)
            db.commit()
            db.refresh(att)
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                status_code=409,
                code="DUPLICATE_ATTACHMENT",
                message="同一のファイルが既にこの作業項目に添付されています。",
                details={"work_item_id": work_item_id, "sha256_hash": sha256_hash},
            ) from exc
        return _to_attachment_read(att, stored, deduplicated=deduplicated)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


async def upload_task_attachment(
    db: Session,
    settings: Settings,
    task_id: int,
    file: UploadFile,
    description: str = "",
) -> TaskAttachmentRead:
    task = db.get(Task, task_id)
    if task is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )

    tmp_path, sha256_hash, total_size, display_name, content_type = await _stream_upload_to_temp(
        settings, file
    )

    try:
        existing_file = db.scalars(
            select(StoredFile).where(StoredFile.sha256_hash == sha256_hash)
        ).first()

        if existing_file is not None:
            tmp_path.unlink(missing_ok=True)
            if existing_file.deleted_at is not None:
                existing_file.deleted_at = None
            dup = db.scalars(
                select(TaskAttachment).where(
                    TaskAttachment.task_id == task_id,
                    TaskAttachment.file_id == existing_file.id,
                )
            ).first()
            if dup is not None:
                raise AppError(
                    status_code=409,
                    code="DUPLICATE_ATTACHMENT",
                    message="同一のファイルが既にこのタスクに添付されています。",
                    details={"task_id": task_id, "sha256_hash": sha256_hash},
                )
            att = TaskAttachment(
                task_id=task_id,
                file_id=existing_file.id,
                display_filename=display_name,
                description=description,
            )
            db.add(att)
            db.commit()
            db.refresh(att)
            return _to_task_attachment_read(att, existing_file, deduplicated=True)

        stored, deduplicated = _persist_new_stored_file(
            db, settings, tmp_path, sha256_hash, total_size, display_name, content_type, description
        )
        att = TaskAttachment(
            task_id=task_id,
            file_id=stored.id,
            display_filename=display_name,
            description=description,
        )
        try:
            db.add(att)
            db.commit()
            db.refresh(att)
        except IntegrityError as exc:
            db.rollback()
            raise AppError(
                status_code=409,
                code="DUPLICATE_ATTACHMENT",
                message="同一のファイルが既にこのタスクに添付されています。",
                details={"task_id": task_id, "sha256_hash": sha256_hash},
            ) from exc
        return _to_task_attachment_read(att, stored, deduplicated=deduplicated)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def link_existing_file(
    db: Session, work_item_id: int, payload: AttachmentLinkRequest
) -> AttachmentRead:
    if db.get(WorkItem, work_item_id) is None:
        raise AppError(
            status_code=404,
            code="WORK_ITEM_NOT_FOUND",
            message="指定された作業項目が見つかりません。",
            details={"work_item_id": work_item_id},
        )
    stored = db.get(StoredFile, payload.file_id)
    if stored is None or stored.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": payload.file_id},
        )

    existing = db.scalars(
        select(WorkItemAttachment).where(
            WorkItemAttachment.work_item_id == work_item_id,
            WorkItemAttachment.file_id == stored.id,
        )
    ).first()
    if existing is not None:
        raise AppError(
            status_code=409,
            code="DUPLICATE_ATTACHMENT",
            message="同一のファイルが既にこの作業項目に添付されています。",
            details={"work_item_id": work_item_id, "file_id": stored.id},
        )

    display_name = (
        sanitize_filename(payload.display_filename)
        if payload.display_filename
        else stored.original_filename
    )
    att = WorkItemAttachment(
        work_item_id=work_item_id,
        file_id=stored.id,
        display_filename=display_name,
        description=payload.description,
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    return _to_attachment_read(att, stored, deduplicated=True)


def link_existing_file_to_task(
    db: Session, task_id: int, payload: AttachmentLinkRequest
) -> TaskAttachmentRead:
    if db.get(Task, task_id) is None:
        raise AppError(
            status_code=404,
            code="TASK_NOT_FOUND",
            message="指定されたタスクが見つかりません。",
            details={"task_id": task_id},
        )
    stored = db.get(StoredFile, payload.file_id)
    if stored is None or stored.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": payload.file_id},
        )

    existing = db.scalars(
        select(TaskAttachment).where(
            TaskAttachment.task_id == task_id,
            TaskAttachment.file_id == stored.id,
        )
    ).first()
    if existing is not None:
        raise AppError(
            status_code=409,
            code="DUPLICATE_ATTACHMENT",
            message="同一のファイルが既にこのタスクに添付されています。",
            details={"task_id": task_id, "file_id": stored.id},
        )

    display_name = (
        sanitize_filename(payload.display_filename)
        if payload.display_filename
        else stored.original_filename
    )
    att = TaskAttachment(
        task_id=task_id,
        file_id=stored.id,
        display_filename=display_name,
        description=payload.description,
    )
    db.add(att)
    db.commit()
    db.refresh(att)
    return _to_task_attachment_read(att, stored, deduplicated=True)


def update_attachment(db: Session, attachment_id: int, payload: AttachmentUpdate) -> AttachmentRead:
    att = db.scalars(
        select(WorkItemAttachment)
        .where(WorkItemAttachment.id == attachment_id)
        .options(selectinload(WorkItemAttachment.stored_file))
    ).first()
    if att is None:
        raise AppError(
            status_code=404,
            code="ATTACHMENT_NOT_FOUND",
            message="指定された添付リンクが見つかりません。",
            details={"attachment_id": attachment_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "display_filename" in updates and updates["display_filename"] is not None:
        att.display_filename = sanitize_filename(updates["display_filename"])
    if "description" in updates and updates["description"] is not None:
        att.description = updates["description"]
    db.commit()
    db.refresh(att)
    return _to_attachment_read(att, att.stored_file, deduplicated=False)


def update_task_attachment(
    db: Session, attachment_id: int, payload: AttachmentUpdate
) -> TaskAttachmentRead:
    att = db.scalars(
        select(TaskAttachment)
        .where(TaskAttachment.id == attachment_id)
        .options(selectinload(TaskAttachment.stored_file))
    ).first()
    if att is None:
        raise AppError(
            status_code=404,
            code="ATTACHMENT_NOT_FOUND",
            message="指定された添付リンクが見つかりません。",
            details={"attachment_id": attachment_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "display_filename" in updates and updates["display_filename"] is not None:
        att.display_filename = sanitize_filename(updates["display_filename"])
    if "description" in updates and updates["description"] is not None:
        att.description = updates["description"]
    db.commit()
    db.refresh(att)
    return _to_task_attachment_read(att, att.stored_file, deduplicated=False)


def unlink_attachment(db: Session, attachment_id: int) -> None:
    att = db.get(WorkItemAttachment, attachment_id)
    if att is None:
        raise AppError(
            status_code=404,
            code="ATTACHMENT_NOT_FOUND",
            message="指定された添付リンクが見つかりません。",
            details={"attachment_id": attachment_id},
        )
    db.delete(att)
    db.commit()


def unlink_task_attachment(db: Session, attachment_id: int) -> None:
    att = db.get(TaskAttachment, attachment_id)
    if att is None:
        raise AppError(
            status_code=404,
            code="ATTACHMENT_NOT_FOUND",
            message="指定された添付リンクが見つかりません。",
            details={"attachment_id": attachment_id},
        )
    db.delete(att)
    db.commit()


def list_files(
    db: Session,
    q: str | None = None,
    content_type: str | None = None,
    orphans_only: bool = False,
    unassigned_only: bool = False,
    settings: Settings | None = None,
) -> list[StoredFileRead]:
    if settings is not None:
        purge_expired_file_trash(db, settings)
    wi_ref_subq = (
        select(
            WorkItemAttachment.file_id,
            func.count(WorkItemAttachment.id).label("wi_ref_count"),
        )
        .group_by(WorkItemAttachment.file_id)
        .subquery()
    )
    task_ref_subq = (
        select(
            TaskAttachment.file_id,
            func.count(TaskAttachment.id).label("task_ref_count"),
        )
        .group_by(TaskAttachment.file_id)
        .subquery()
    )
    total_refs = func.coalesce(wi_ref_subq.c.wi_ref_count, 0) + func.coalesce(
        task_ref_subq.c.task_ref_count, 0
    )
    stmt = (
        select(
            StoredFile,
            total_refs.label("ref_count"),
        )
        .outerjoin(wi_ref_subq, StoredFile.id == wi_ref_subq.c.file_id)
        .outerjoin(task_ref_subq, StoredFile.id == task_ref_subq.c.file_id)
        .where(StoredFile.deleted_at.is_(None))
        .order_by(StoredFile.created_at.desc(), StoredFile.id.desc())
    )
    rows = db.execute(stmt).all()
    keyword = q.strip().lower() if q else None
    mime_filter = content_type.strip().lower() if content_type else None

    results: list[StoredFileRead] = []
    for stored, ref_count in rows:
        count_int = int(ref_count)
        if orphans_only and count_int > 0:
            continue
        if unassigned_only and stored.folder_id is not None:
            continue
        if keyword and (
            keyword not in stored.original_filename.lower()
            and keyword not in stored.sha256_hash.lower()
            and keyword not in stored.description.lower()
        ):
            continue
        if mime_filter and not stored.content_type.lower().startswith(mime_filter):
            continue
        results.append(
            StoredFileRead(
                id=stored.id,
                folder_id=stored.folder_id,
                sha256_hash=stored.sha256_hash,
                original_filename=stored.original_filename,
                description=stored.description,
                content_type=stored.content_type,
                file_size=stored.file_size,
                reference_count=count_int,
                created_at=stored.created_at,
            )
        )
    return results


def update_file(db: Session, file_id: int, payload: StoredFileUpdate) -> StoredFileDetail:
    stored = db.get(StoredFile, file_id)
    if stored is None or stored.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "description" in updates and updates["description"] is not None:
        stored.description = updates["description"]
    if "folder_id" in updates:
        new_folder_id = updates["folder_id"]
        if new_folder_id is not None:
            folder = db.get(FileFolder, new_folder_id)
            if folder is None or folder.deleted_at is not None:
                raise AppError(
                    status_code=404,
                    code="FILE_FOLDER_NOT_FOUND",
                    message="指定されたフォルダが見つかりません。",
                    details={"folder_id": new_folder_id},
                )
        stored.folder_id = new_folder_id
    db.commit()
    return get_file_detail(db, file_id)


def get_file_detail(db: Session, file_id: int) -> StoredFileDetail:
    stored = db.scalars(
        select(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.deleted_at.is_(None))
        .options(
            selectinload(StoredFile.attachments)
            .selectinload(WorkItemAttachment.work_item)
            .selectinload(WorkItem.task),
            selectinload(StoredFile.task_attachments).selectinload(TaskAttachment.task),
        )
    ).first()
    if stored is None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    references: list[FileReferenceRead] = [
        FileReferenceRead(
            attachment_id=att.id,
            target_type="task",
            work_item_id=None,
            work_item_title=None,
            task_id=att.task_id,
            task_title=att.task.title,
            display_filename=att.display_filename,
            description=att.description,
        )
        for att in stored.task_attachments
    ]
    references.extend(
        FileReferenceRead(
            attachment_id=att.id,
            target_type="work_item",
            work_item_id=att.work_item_id,
            work_item_title=att.work_item.title,
            task_id=att.work_item.task_id,
            task_title=att.work_item.task.title,
            display_filename=att.display_filename,
            description=att.description,
        )
        for att in stored.attachments
    )
    return StoredFileDetail(
        id=stored.id,
        folder_id=stored.folder_id,
        sha256_hash=stored.sha256_hash,
        original_filename=stored.original_filename,
        description=stored.description,
        content_type=stored.content_type,
        file_size=stored.file_size,
        reference_count=len(references),
        created_at=stored.created_at,
        ancestors=_build_file_folder_ancestors(db, stored.folder_id),
        references=references,
    )


def get_file_for_download(db: Session, settings: Settings, file_id: int) -> tuple[StoredFile, Path]:
    stored = db.get(StoredFile, file_id)
    if stored is None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    full_path = (settings.upload_dir / stored.stored_path).resolve()
    upload_root = settings.upload_dir.resolve()
    if not str(full_path).startswith(str(upload_root)) or not full_path.is_file():
        raise AppError(
            status_code=404,
            code="FILE_CONTENT_MISSING",
            message="物理ファイルがストレージ上に存在しません。",
            details={"file_id": file_id},
        )
    return stored, full_path


def delete_file(db: Session, settings: Settings, file_id: int, force: bool = False) -> None:
    _ = settings
    stored = db.scalars(
        select(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.deleted_at.is_(None))
        .options(
            selectinload(StoredFile.attachments),
            selectinload(StoredFile.task_attachments),
        )
    ).first()
    if stored is None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )

    total_refs = len(stored.attachments) + len(stored.task_attachments)
    if total_refs > 0 and not force:
        raise AppError(
            status_code=409,
            code="FILE_IN_USE",
            message="このファイルはタスクまたは作業項目から参照されているため削除できません。",
            details={"file_id": file_id, "reference_count": total_refs},
        )

    if force:
        for att in list(stored.attachments):
            db.delete(att)
        for task_att in list(stored.task_attachments):
            db.delete(task_att)
        db.flush()

    stored.deleted_at = utcnow()
    db.commit()


def list_file_folders(db: Session, settings: Settings | None = None) -> list[FileFolderRead]:
    if settings is not None:
        purge_expired_file_trash(db, settings)
    folders = db.scalars(
        select(FileFolder)
        .where(FileFolder.deleted_at.is_(None))
        .order_by(FileFolder.name, FileFolder.id)
    ).all()
    return [FileFolderRead.model_validate(f) for f in folders]


def create_file_folder(db: Session, payload: FileFolderCreate) -> FileFolderRead:
    _validate_file_folder_parent(db, None, payload.parent_id)
    name = payload.name.strip()
    if not name:
        raise AppError(
            status_code=422,
            code="INVALID_FOLDER_NAME",
            message="フォルダ名を入力してください。",
        )
    folder = FileFolder(name=name, parent_id=payload.parent_id)
    db.add(folder)
    db.commit()
    db.refresh(folder)
    return FileFolderRead.model_validate(folder)


def update_file_folder(db: Session, folder_id: int, payload: FileFolderUpdate) -> FileFolderRead:
    folder = db.get(FileFolder, folder_id)
    if folder is None or folder.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_FOLDER_NOT_FOUND",
            message="指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "parent_id" in updates:
        _validate_file_folder_parent(db, folder.id, updates["parent_id"])
        folder.parent_id = updates["parent_id"]
    if "name" in updates and updates["name"] is not None:
        name = updates["name"].strip()
        if not name:
            raise AppError(
                status_code=422,
                code="INVALID_FOLDER_NAME",
                message="フォルダ名を入力してください。",
            )
        folder.name = name
    db.commit()
    db.refresh(folder)
    return FileFolderRead.model_validate(folder)


def delete_file_folder(
    db: Session, settings: Settings, folder_id: int, force: bool = False
) -> None:
    _ = settings
    folder = db.get(FileFolder, folder_id)
    if folder is None or folder.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_FOLDER_NOT_FOUND",
            message="指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    folder_ids = _collect_descendant_file_folder_ids(db, folder_id)
    active_files = db.scalars(
        select(StoredFile)
        .where(StoredFile.folder_id.in_(folder_ids), StoredFile.deleted_at.is_(None))
        .options(
            selectinload(StoredFile.attachments),
            selectinload(StoredFile.task_attachments),
        )
    ).all()

    in_use_files = [
        f for f in active_files if len(f.attachments) + len(f.task_attachments) > 0
    ]
    if in_use_files and not force:
        total_refs = sum(len(f.attachments) + len(f.task_attachments) for f in in_use_files)
        raise AppError(
            status_code=409,
            code="FILE_IN_USE",
            message="このフォルダ内にはタスクまたは作業項目から参照されているファイルが含まれています。",
            details={
                "folder_id": folder_id,
                "in_use_file_count": len(in_use_files),
                "reference_count": total_refs,
            },
        )

    if force:
        for f in in_use_files:
            for att in list(f.attachments):
                db.delete(att)
            for task_att in list(f.task_attachments):
                db.delete(task_att)
        db.flush()

    now = utcnow()
    for f_folder in db.scalars(select(FileFolder).where(FileFolder.id.in_(folder_ids))).all():
        if f_folder.deleted_at is None:
            f_folder.deleted_at = now
    for stored in active_files:
        stored.deleted_at = now
    db.commit()


def list_trashed_file_folders(db: Session, settings: Settings) -> list[TrashedFileFolderRead]:
    purge_expired_file_trash(db, settings)
    rows = db.scalars(
        select(FileFolder)
        .where(FileFolder.deleted_at.is_not(None))
        .order_by(FileFolder.deleted_at.desc(), FileFolder.id.desc())
    ).all()
    results: list[TrashedFileFolderRead] = []
    for folder in rows:
        assert folder.deleted_at is not None
        deleted_utc = _ensure_utc(folder.deleted_at)
        ancestors = _build_file_folder_ancestors(db, folder.parent_id, include_trashed=True)
        results.append(
            TrashedFileFolderRead(
                id=folder.id,
                parent_id=folder.parent_id,
                name=folder.name,
                folder_path=" / ".join(a.name for a in ancestors),
                deleted_at=deleted_utc,
                expires_at=deleted_utc + timedelta(days=TRASH_RETENTION_DAYS),
                created_at=folder.created_at,
                updated_at=folder.updated_at,
            )
        )
    return results


def restore_file_folder(db: Session, folder_id: int) -> FileFolderRead:
    folder = db.get(FileFolder, folder_id)
    if folder is None or folder.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_FILE_FOLDER_NOT_FOUND",
            message="ゴミ箱に指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    if folder.parent_id is not None:
        parent = db.get(FileFolder, folder.parent_id)
        if parent is None or parent.deleted_at is not None:
            folder.parent_id = None
    folder_ids = _collect_descendant_file_folder_ids(db, folder_id)
    for f in db.scalars(select(FileFolder).where(FileFolder.id.in_(folder_ids))).all():
        f.deleted_at = None
    for sf in db.scalars(select(StoredFile).where(StoredFile.folder_id.in_(folder_ids))).all():
        sf.deleted_at = None
    db.commit()
    db.refresh(folder)
    return FileFolderRead.model_validate(folder)


def _permanently_delete_folder_subtree(
    db: Session, settings: Settings, folder_id: int
) -> tuple[int, int, int, list[Path]]:
    folder_ids = set(_collect_descendant_file_folder_ids(db, folder_id))
    trashed_folder_ids: set[int] = set()
    active_folder_ids: set[int] = set()
    all_sub_folders = db.scalars(select(FileFolder).where(FileFolder.id.in_(folder_ids))).all()
    for sub in all_sub_folders:
        if sub.deleted_at is not None:
            trashed_folder_ids.add(sub.id)
        else:
            active_folder_ids.add(sub.id)

    # Detach any active subfolders whose parent is being deleted
    for sub in all_sub_folders:
        if sub.id in active_folder_ids and sub.parent_id in trashed_folder_ids:
            sub.parent_id = None

    deleted_files = 0
    freed_bytes = 0
    paths_to_remove: list[Path] = []
    files_in_trashed = db.scalars(
        select(StoredFile)
        .where(StoredFile.folder_id.in_(trashed_folder_ids))
        .options(
            selectinload(StoredFile.attachments),
            selectinload(StoredFile.task_attachments),
        )
    ).all()
    for sf in files_in_trashed:
        if sf.deleted_at is None:
            sf.folder_id = None
        else:
            for att in list(sf.attachments):
                db.delete(att)
            for task_att in list(sf.task_attachments):
                db.delete(task_att)
            deleted_files += 1
            freed_bytes += sf.file_size
            paths_to_remove.append(settings.upload_dir / sf.stored_path)
            db.delete(sf)

    db.flush()
    deleted_folders = 0
    for fid in trashed_folder_ids:
        target = db.get(FileFolder, fid)
        if target is not None:
            db.delete(target)
            deleted_folders += 1

    return deleted_files, freed_bytes, deleted_folders, paths_to_remove


def permanently_delete_file_folder(db: Session, settings: Settings, folder_id: int) -> None:
    folder = db.get(FileFolder, folder_id)
    if folder is None or folder.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_FILE_FOLDER_NOT_FOUND",
            message="ゴミ箱に指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    _, _, _, paths_to_remove = _permanently_delete_folder_subtree(db, settings, folder_id)
    db.commit()
    for path in paths_to_remove:
        path.unlink(missing_ok=True)


def list_trashed_files(db: Session, settings: Settings) -> list[TrashedFileRead]:
    purge_expired_file_trash(db, settings)
    rows = db.scalars(
        select(StoredFile)
        .where(StoredFile.deleted_at.is_not(None))
        .order_by(StoredFile.deleted_at.desc(), StoredFile.id.desc())
    ).all()
    results: list[TrashedFileRead] = []
    for stored in rows:
        assert stored.deleted_at is not None
        deleted_utc = _ensure_utc(stored.deleted_at)
        ancestors = _build_file_folder_ancestors(db, stored.folder_id, include_trashed=True)
        results.append(
            TrashedFileRead(
                id=stored.id,
                folder_id=stored.folder_id,
                folder_path=" / ".join(a.name for a in ancestors),
                sha256_hash=stored.sha256_hash,
                original_filename=stored.original_filename,
                description=stored.description,
                content_type=stored.content_type,
                file_size=stored.file_size,
                created_at=stored.created_at,
                deleted_at=deleted_utc,
                expires_at=deleted_utc + timedelta(days=TRASH_RETENTION_DAYS),
            )
        )
    return results


def restore_file(db: Session, file_id: int) -> StoredFileDetail:
    stored = db.get(StoredFile, file_id)
    if stored is None or stored.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_FILE_NOT_FOUND",
            message="ゴミ箱に指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    if stored.folder_id is not None:
        parent_folder = db.get(FileFolder, stored.folder_id)
        if parent_folder is None or parent_folder.deleted_at is not None:
            stored.folder_id = None
    stored.deleted_at = None
    db.commit()
    return get_file_detail(db, file_id)


def permanently_delete_file(db: Session, settings: Settings, file_id: int) -> None:
    stored = db.scalars(
        select(StoredFile)
        .where(StoredFile.id == file_id, StoredFile.deleted_at.is_not(None))
        .options(
            selectinload(StoredFile.attachments),
            selectinload(StoredFile.task_attachments),
        )
    ).first()
    if stored is None:
        raise AppError(
            status_code=404,
            code="TRASHED_FILE_NOT_FOUND",
            message="ゴミ箱に指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    rel_path = stored.stored_path
    for att in list(stored.attachments):
        db.delete(att)
    for task_att in list(stored.task_attachments):
        db.delete(task_att)
    db.flush()
    db.delete(stored)
    db.commit()
    (settings.upload_dir / rel_path).unlink(missing_ok=True)


def purge_file_trash(
    db: Session, settings: Settings, payload: FileTrashPurgeRequest
) -> OrphanCleanupResult:
    if not payload.file_ids and not payload.folder_ids:
        return OrphanCleanupResult(deleted_count=0, freed_bytes=0, deleted_folders=0)

    deleted_count = 0
    freed_bytes = 0
    deleted_folders = 0
    paths_to_remove: list[Path] = []

    if payload.file_ids:
        targets = db.scalars(
            select(StoredFile)
            .where(StoredFile.id.in_(set(payload.file_ids)), StoredFile.deleted_at.is_not(None))
            .options(
                selectinload(StoredFile.attachments),
                selectinload(StoredFile.task_attachments),
            )
        ).all()
        for stored in targets:
            for att in list(stored.attachments):
                db.delete(att)
            for task_att in list(stored.task_attachments):
                db.delete(task_att)
            deleted_count += 1
            freed_bytes += stored.file_size
            paths_to_remove.append(settings.upload_dir / stored.stored_path)
            db.delete(stored)
        db.flush()

    for fid in set(payload.folder_ids):
        folder = db.get(FileFolder, fid)
        if folder is not None and folder.deleted_at is not None:
            d_files, f_bytes, d_folders, f_paths = _permanently_delete_folder_subtree(
                db, settings, fid
            )
            deleted_count += d_files
            freed_bytes += f_bytes
            deleted_folders += d_folders
            paths_to_remove.extend(f_paths)

    if deleted_count > 0 or deleted_folders > 0:
        db.commit()
        for path in paths_to_remove:
            path.unlink(missing_ok=True)
    return OrphanCleanupResult(
        deleted_count=deleted_count,
        freed_bytes=freed_bytes,
        deleted_folders=deleted_folders,
    )
