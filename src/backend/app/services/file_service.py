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
from app.models.file import StoredFile, TaskAttachment, WorkItemAttachment
from app.models.task import Task, utcnow
from app.models.work_item import WorkItem
from app.schemas.file import (
    AttachmentLinkRequest,
    AttachmentRead,
    AttachmentUpdate,
    FileReferenceRead,
    FileTrashPurgeRequest,
    OrphanCleanupResult,
    StoredFileDetail,
    StoredFileRead,
    StoredFileUpdate,
    TaskAttachmentRead,
    TrashedFileRead,
)

CHUNK_SIZE = 1024 * 1024  # 1MB
TRASH_RETENTION_DAYS = 90


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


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

    if deleted_count > 0:
        db.commit()
        for path in paths_to_remove:
            path.unlink(missing_ok=True)
    return OrphanCleanupResult(deleted_count=deleted_count, freed_bytes=freed_bytes)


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
) -> tuple[StoredFile, bool]:
    rel_path = compute_relative_storage_path(sha256_hash)
    dest_path = settings.upload_dir / rel_path
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if not dest_path.exists():
        shutil.move(str(tmp_path), str(dest_path))
    else:
        tmp_path.unlink(missing_ok=True)

    stored = StoredFile(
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
        sha256_hash=stored.sha256_hash,
        original_filename=stored.original_filename,
        description=stored.description,
        content_type=stored.content_type,
        file_size=stored.file_size,
        reference_count=len(references),
        created_at=stored.created_at,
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


def cleanup_orphan_files(db: Session, settings: Settings) -> OrphanCleanupResult:
    _ = settings
    wi_refs = select(WorkItemAttachment.file_id).distinct()
    task_refs = select(TaskAttachment.file_id).distinct()
    orphans = db.scalars(
        select(StoredFile).where(
            StoredFile.deleted_at.is_(None),
            StoredFile.id.not_in(wi_refs),
            StoredFile.id.not_in(task_refs),
        )
    ).all()

    now = utcnow()
    deleted_count = 0
    freed_bytes = 0
    for stored in orphans:
        deleted_count += 1
        freed_bytes += stored.file_size
        stored.deleted_at = now

    db.commit()
    return OrphanCleanupResult(deleted_count=deleted_count, freed_bytes=freed_bytes)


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
        results.append(
            TrashedFileRead(
                id=stored.id,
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
    if not payload.file_ids:
        return OrphanCleanupResult(deleted_count=0, freed_bytes=0)

    targets = db.scalars(
        select(StoredFile)
        .where(StoredFile.id.in_(set(payload.file_ids)), StoredFile.deleted_at.is_not(None))
        .options(
            selectinload(StoredFile.attachments),
            selectinload(StoredFile.task_attachments),
        )
    ).all()

    deleted_count = 0
    freed_bytes = 0
    paths_to_remove: list[Path] = []
    for stored in targets:
        for att in list(stored.attachments):
            db.delete(att)
        for task_att in list(stored.task_attachments):
            db.delete(task_att)
        deleted_count += 1
        freed_bytes += stored.file_size
        paths_to_remove.append(settings.upload_dir / stored.stored_path)
        db.delete(stored)

    if deleted_count > 0:
        db.commit()
        for path in paths_to_remove:
            path.unlink(missing_ok=True)
    return OrphanCleanupResult(deleted_count=deleted_count, freed_bytes=freed_bytes)
