import hashlib
import os
import shutil
import tempfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import Settings
from app.core.exceptions import AppError
from app.models.file import (
    FileFolder,
    StoredFile,
    StoredFileVersion,
    TaskAttachment,
    WorkItemAttachment,
)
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

CHUNK_SIZE = 1024 * 1024  # 1MB
TRASH_RETENTION_DAYS = 90
MAX_TEXT_PREVIEW_BYTES = 2 * 1024 * 1024  # 2MB

TEXT_MIME_EXACT = {
    "application/json",
    "application/xml",
    "application/javascript",
    "application/x-javascript",
    "application/typescript",
    "application/yaml",
    "application/x-yaml",
    "application/toml",
    "application/x-sh",
    "application/sql",
    "application/csv",
    "application/xhtml+xml",
    "image/svg+xml",
}

TEXT_EXTENSIONS = {
    ".txt",
    ".md",
    ".markdown",
    ".json",
    ".jsonl",
    ".yaml",
    ".yml",
    ".toml",
    ".ini",
    ".cfg",
    ".conf",
    ".env",
    ".csv",
    ".tsv",
    ".xml",
    ".html",
    ".htm",
    ".css",
    ".scss",
    ".less",
    ".js",
    ".jsx",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
    ".py",
    ".rb",
    ".go",
    ".rs",
    ".java",
    ".kt",
    ".c",
    ".h",
    ".cpp",
    ".hpp",
    ".cs",
    ".php",
    ".sh",
    ".bash",
    ".zsh",
    ".ps1",
    ".bat",
    ".sql",
    ".graphql",
    ".proto",
    ".dockerfile",
    ".gitignore",
    ".log",
    ".svg",
    ".tex",
    ".rst",
    ".adoc",
    ".properties",
    ".gradle",
    ".tf",
    ".tfvars",
}

TEXT_BASENAMES = {
    "dockerfile",
    "makefile",
    "readme",
    "license",
    "changelog",
    ".gitignore",
    ".env",
}


def is_text_file(content_type: str | None, filename: str | None) -> bool:
    mime = (content_type or "").split(";", 1)[0].strip().lower()
    if mime.startswith("text/") or mime in TEXT_MIME_EXACT:
        return True
    if mime.endswith("+json") or mime.endswith("+xml"):
        return True
    if filename:
        lower_name = Path(filename).name.lower()
        if lower_name in TEXT_BASENAMES:
            return True
        if Path(lower_name).suffix in TEXT_EXTENSIONS:
            return True
    return False


def _read_text_content_from_path(
    full_path: Path, content_type: str, filename: str, file_size: int
) -> FileTextContentRead:
    if not is_text_file(content_type, filename):
        return FileTextContentRead(
            is_text=False,
            content=None,
            reason="テキスト系ファイルではないため差分表示に対応していません。",
            file_size=file_size,
            content_type=content_type,
        )
    if file_size > MAX_TEXT_PREVIEW_BYTES:
        return FileTextContentRead(
            is_text=False,
            content=None,
            reason="ファイルサイズが上限（2MB）を超えているため差分を表示できません。",
            file_size=file_size,
            content_type=content_type,
        )
    raw = full_path.read_bytes()
    if b"\x00" in raw:
        return FileTextContentRead(
            is_text=False,
            content=None,
            reason="バイナリデータが含まれているため差分を表示できません。",
            file_size=file_size,
            content_type=content_type,
        )
    for encoding in ("utf-8-sig", "utf-8", "cp932", "euc_jp"):
        try:
            decoded = raw.decode(encoding)
            return FileTextContentRead(
                is_text=True,
                content=decoded,
                reason=None,
                file_size=file_size,
                content_type=content_type,
            )
        except UnicodeDecodeError:
            continue
    return FileTextContentRead(
        is_text=False,
        content=None,
        reason="対応していない文字コードのためテキストとして読み込めませんでした。",
        file_size=file_size,
        content_type=content_type,
    )


def _unlink_unreferenced_paths(db: Session, settings: Settings, rel_paths: list[str]) -> None:
    candidates = {p for p in rel_paths if p}
    if not candidates:
        return
    still_in_files = set(
        db.scalars(select(StoredFile.stored_path).where(StoredFile.stored_path.in_(candidates))).all()
    )
    still_in_versions = set(
        db.scalars(
            select(StoredFileVersion.stored_path).where(
                StoredFileVersion.stored_path.in_(candidates)
            )
        ).all()
    )
    referenced = still_in_files | still_in_versions
    for rel_path in candidates - referenced:
        (settings.upload_dir / rel_path).unlink(missing_ok=True)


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
            selectinload(StoredFile.versions),
        )
    ).all()
    expired_folders = [
        f
        for f in db.scalars(select(FileFolder).where(FileFolder.deleted_at.is_not(None))).all()
        if f.deleted_at is not None and _ensure_utc(f.deleted_at) <= cutoff
    ]

    deleted_count = 0
    freed_bytes = 0
    rel_paths_to_check: list[str] = []
    for stored in trashed:
        if stored.deleted_at is None or _ensure_utc(stored.deleted_at) > cutoff:
            continue
        for att in list(stored.attachments):
            db.delete(att)
        for task_att in list(stored.task_attachments):
            db.delete(task_att)
        deleted_count += 1
        freed_bytes += stored.file_size
        rel_paths_to_check.append(stored.stored_path)
        for ver in stored.versions:
            rel_paths_to_check.append(ver.stored_path)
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
        _unlink_unreferenced_paths(db, settings, rel_paths_to_check)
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
    att: WorkItemAttachment,
    stored: StoredFile,
    deduplicated: bool = False,
    new_version_created: bool = False,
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
        new_version_created=new_version_created,
        created_at=att.created_at,
        updated_at=att.updated_at,
    )


def _to_task_attachment_read(
    att: TaskAttachment,
    stored: StoredFile,
    deduplicated: bool = False,
    new_version_created: bool = False,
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
        new_version_created=new_version_created,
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


def _next_file_version_number(db: Session, file_id: int) -> int:
    max_ver = db.scalar(
        select(func.max(StoredFileVersion.version_number)).where(
            StoredFileVersion.file_id == file_id
        )
    )
    return (int(max_ver) if max_ver is not None else 0) + 1


def _archive_current_file_as_version(db: Session, stored: StoredFile) -> StoredFileVersion:
    ver = StoredFileVersion(
        file_id=stored.id,
        version_number=_next_file_version_number(db, stored.id),
        sha256_hash=stored.sha256_hash,
        stored_path=stored.stored_path,
        original_filename=stored.original_filename,
        description=stored.description,
        content_type=stored.content_type,
        file_size=stored.file_size,
        created_at=stored.created_at,
    )
    db.add(ver)
    return ver


def _apply_new_file_version(
    db: Session,
    settings: Settings,
    stored: StoredFile,
    tmp_path: Path,
    sha256_hash: str,
    total_size: int,
    content_type: str,
    description: str,
) -> None:
    rel_path = compute_relative_storage_path(sha256_hash)
    dest_path = settings.upload_dir / rel_path
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if not dest_path.exists():
        shutil.move(str(tmp_path), str(dest_path))
    else:
        tmp_path.unlink(missing_ok=True)

    _archive_current_file_as_version(db, stored)
    stored.sha256_hash = sha256_hash
    stored.stored_path = rel_path
    stored.content_type = content_type
    stored.file_size = total_size
    if description:
        stored.description = description
    stored.created_at = utcnow()


def _collect_task_family_ids(db: Session, task_id: int) -> list[int]:
    rows = db.execute(select(Task.id, Task.parent_id)).all()
    parent_map: dict[int, int | None] = {}
    children_map: dict[int | None, list[int]] = {}
    for tid, pid in rows:
        parent_map[tid] = pid
        children_map.setdefault(pid, []).append(tid)

    root_id = task_id
    visited_up: set[int] = {root_id}
    while True:
        pid = parent_map.get(root_id)
        if pid is None or pid not in parent_map or pid in visited_up:
            break
        visited_up.add(pid)
        root_id = pid

    family_ids: list[int] = []
    stack = [root_id]
    visited_down: set[int] = set()
    while stack:
        curr = stack.pop()
        if curr in visited_down:
            continue
        visited_down.add(curr)
        family_ids.append(curr)
        for child_id in children_map.get(curr, []):
            stack.append(child_id)
    return family_ids


def _find_same_name_file_in_task_family(
    db: Session,
    task_id: int,
    display_name: str,
    target_work_item_id: int | None = None,
) -> StoredFile | None:
    family_task_ids = _collect_task_family_ids(db, task_id)
    if not family_task_ids:
        return None

    candidates: list[tuple[int, int, StoredFile]] = []

    task_att_rows = db.execute(
        select(TaskAttachment, StoredFile)
        .join(StoredFile, TaskAttachment.file_id == StoredFile.id)
        .where(
            TaskAttachment.task_id.in_(family_task_ids),
            StoredFile.deleted_at.is_(None),
            or_(
                TaskAttachment.display_filename == display_name,
                StoredFile.original_filename == display_name,
            ),
        )
    ).all()
    for att, stored in task_att_rows:
        if target_work_item_id is None and att.task_id == task_id:
            priority = 0
        elif att.task_id == task_id:
            priority = 1
        else:
            priority = 2
        candidates.append((priority, -stored.id, stored))

    wi_att_rows = db.execute(
        select(WorkItemAttachment, WorkItem.task_id, StoredFile)
        .join(WorkItem, WorkItemAttachment.work_item_id == WorkItem.id)
        .join(StoredFile, WorkItemAttachment.file_id == StoredFile.id)
        .where(
            WorkItem.task_id.in_(family_task_ids),
            StoredFile.deleted_at.is_(None),
            or_(
                WorkItemAttachment.display_filename == display_name,
                StoredFile.original_filename == display_name,
            ),
        )
    ).all()
    for att, att_task_id, stored in wi_att_rows:
        if target_work_item_id is not None and att.work_item_id == target_work_item_id:
            priority = 0
        elif att_task_id == task_id:
            priority = 1
        else:
            priority = 2
        candidates.append((priority, -stored.id, stored))

    if not candidates:
        return None
    candidates.sort(key=lambda item: (item[0], item[1]))
    return candidates[0][2]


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
        # 1. Check for an active file with the same name in the same folder -> version management
        same_name_stmt = select(StoredFile).where(
            StoredFile.deleted_at.is_(None),
            StoredFile.original_filename == display_name,
            StoredFile.folder_id.is_(None)
            if folder_id is None
            else StoredFile.folder_id == folder_id,
        )
        same_name_file = db.scalars(same_name_stmt).first()

        if same_name_file is not None:
            if same_name_file.sha256_hash == sha256_hash:
                tmp_path.unlink(missing_ok=True)
                if not same_name_file.description and description:
                    same_name_file.description = description
                    db.commit()
                detail = get_file_detail(db, same_name_file.id)
                return StoredFileUploadRead(
                    **detail.model_dump(), deduplicated=True, new_version_created=False
                )

            _apply_new_file_version(
                db,
                settings,
                same_name_file,
                tmp_path,
                sha256_hash,
                total_size,
                content_type,
                description,
            )
            db.commit()
            detail = get_file_detail(db, same_name_file.id)
            return StoredFileUploadRead(
                **detail.model_dump(), deduplicated=False, new_version_created=True
            )

        # 2. Otherwise fall back to existing SHA-256 deduplication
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
            return StoredFileUploadRead(
                **detail.model_dump(), deduplicated=True, new_version_created=False
            )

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
        return StoredFileUploadRead(
            **detail.model_dump(), deduplicated=deduplicated, new_version_created=False
        )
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
        # 1. Check for an active file with the same name attached in the same task family
        same_name_file = _find_same_name_file_in_task_family(
            db, work_item.task_id, display_name, target_work_item_id=work_item_id
        )
        if same_name_file is not None:
            existing_att = db.scalars(
                select(WorkItemAttachment).where(
                    WorkItemAttachment.work_item_id == work_item_id,
                    WorkItemAttachment.file_id == same_name_file.id,
                )
            ).first()
            if same_name_file.sha256_hash == sha256_hash:
                tmp_path.unlink(missing_ok=True)
                if existing_att is not None:
                    raise AppError(
                        status_code=409,
                        code="DUPLICATE_ATTACHMENT",
                        message="同一のファイルが既にこの作業項目に添付されています。",
                        details={"work_item_id": work_item_id, "sha256_hash": sha256_hash},
                    )
                att = WorkItemAttachment(
                    work_item_id=work_item_id,
                    file_id=same_name_file.id,
                    display_filename=display_name,
                    description=description,
                )
                db.add(att)
                db.commit()
                db.refresh(att)
                return _to_attachment_read(
                    att, same_name_file, deduplicated=True, new_version_created=False
                )

            _apply_new_file_version(
                db,
                settings,
                same_name_file,
                tmp_path,
                sha256_hash,
                total_size,
                content_type,
                description,
            )
            if existing_att is not None:
                if description:
                    existing_att.description = description
                existing_att.updated_at = utcnow()
                db.commit()
                db.refresh(existing_att)
                return _to_attachment_read(
                    existing_att, same_name_file, deduplicated=False, new_version_created=True
                )
            att = WorkItemAttachment(
                work_item_id=work_item_id,
                file_id=same_name_file.id,
                display_filename=display_name,
                description=description,
            )
            db.add(att)
            db.commit()
            db.refresh(att)
            return _to_attachment_read(
                att, same_name_file, deduplicated=False, new_version_created=True
            )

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
        # 1. Check for an active file with the same name attached in the same task family
        same_name_file = _find_same_name_file_in_task_family(
            db, task_id, display_name, target_work_item_id=None
        )
        if same_name_file is not None:
            existing_att = db.scalars(
                select(TaskAttachment).where(
                    TaskAttachment.task_id == task_id,
                    TaskAttachment.file_id == same_name_file.id,
                )
            ).first()
            if same_name_file.sha256_hash == sha256_hash:
                tmp_path.unlink(missing_ok=True)
                if existing_att is not None:
                    raise AppError(
                        status_code=409,
                        code="DUPLICATE_ATTACHMENT",
                        message="同一のファイルが既にこのタスクに添付されています。",
                        details={"task_id": task_id, "sha256_hash": sha256_hash},
                    )
                att = TaskAttachment(
                    task_id=task_id,
                    file_id=same_name_file.id,
                    display_filename=display_name,
                    description=description,
                )
                db.add(att)
                db.commit()
                db.refresh(att)
                return _to_task_attachment_read(
                    att, same_name_file, deduplicated=True, new_version_created=False
                )

            _apply_new_file_version(
                db,
                settings,
                same_name_file,
                tmp_path,
                sha256_hash,
                total_size,
                content_type,
                description,
            )
            if existing_att is not None:
                if description:
                    existing_att.description = description
                existing_att.updated_at = utcnow()
                db.commit()
                db.refresh(existing_att)
                return _to_task_attachment_read(
                    existing_att, same_name_file, deduplicated=False, new_version_created=True
                )
            att = TaskAttachment(
                task_id=task_id,
                file_id=same_name_file.id,
                display_filename=display_name,
                description=description,
            )
            db.add(att)
            db.commit()
            db.refresh(att)
            return _to_task_attachment_read(
                att, same_name_file, deduplicated=False, new_version_created=True
            )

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
    ver_subq = (
        select(
            StoredFileVersion.file_id,
            func.count(StoredFileVersion.id).label("ver_count"),
            func.max(StoredFileVersion.version_number).label("max_ver"),
        )
        .group_by(StoredFileVersion.file_id)
        .subquery()
    )
    total_refs = func.coalesce(wi_ref_subq.c.wi_ref_count, 0) + func.coalesce(
        task_ref_subq.c.task_ref_count, 0
    )
    stmt = (
        select(
            StoredFile,
            total_refs.label("ref_count"),
            func.coalesce(ver_subq.c.ver_count, 0).label("ver_count"),
            func.coalesce(ver_subq.c.max_ver, 0).label("max_ver"),
        )
        .outerjoin(wi_ref_subq, StoredFile.id == wi_ref_subq.c.file_id)
        .outerjoin(task_ref_subq, StoredFile.id == task_ref_subq.c.file_id)
        .outerjoin(ver_subq, StoredFile.id == ver_subq.c.file_id)
        .where(StoredFile.deleted_at.is_(None))
        .order_by(StoredFile.created_at.desc(), StoredFile.id.desc())
    )
    rows = db.execute(stmt).all()
    keyword = q.strip().lower() if q else None
    mime_filter = content_type.strip().lower() if content_type else None

    results: list[StoredFileRead] = []
    for stored, ref_count, ver_count, max_ver in rows:
        count_int = int(ref_count)
        ver_count_int = int(ver_count)
        max_ver_int = int(max_ver)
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
                version_count=ver_count_int,
                current_version=max_ver_int + 1,
                is_text=is_text_file(stored.content_type, stored.original_filename),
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
            selectinload(StoredFile.versions),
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
    version_count = len(stored.versions)
    max_ver = max((v.version_number for v in stored.versions), default=0)
    return StoredFileDetail(
        id=stored.id,
        folder_id=stored.folder_id,
        sha256_hash=stored.sha256_hash,
        original_filename=stored.original_filename,
        description=stored.description,
        content_type=stored.content_type,
        file_size=stored.file_size,
        reference_count=len(references),
        version_count=version_count,
        current_version=max_ver + 1,
        is_text=is_text_file(stored.content_type, stored.original_filename),
        created_at=stored.created_at,
        ancestors=_build_file_folder_ancestors(db, stored.folder_id),
        references=references,
    )


def list_file_versions(db: Session, file_id: int) -> list[FileVersionRead]:
    stored = db.get(StoredFile, file_id)
    if stored is None or stored.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    versions = db.scalars(
        select(StoredFileVersion)
        .where(StoredFileVersion.file_id == file_id)
        .order_by(StoredFileVersion.version_number.desc(), StoredFileVersion.id.desc())
    ).all()
    return [
        FileVersionRead(
            id=v.id,
            file_id=v.file_id,
            version_number=v.version_number,
            sha256_hash=v.sha256_hash,
            original_filename=v.original_filename,
            description=v.description,
            content_type=v.content_type,
            file_size=v.file_size,
            is_text=is_text_file(v.content_type, v.original_filename),
            created_at=v.created_at,
        )
        for v in versions
    ]


def _get_file_version_or_404(
    db: Session, file_id: int, version_id: int
) -> tuple[StoredFile, StoredFileVersion]:
    stored = db.get(StoredFile, file_id)
    if stored is None or stored.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    ver = db.scalars(
        select(StoredFileVersion).where(
            StoredFileVersion.id == version_id,
            StoredFileVersion.file_id == file_id,
        )
    ).first()
    if ver is None:
        raise AppError(
            status_code=404,
            code="FILE_VERSION_NOT_FOUND",
            message="指定されたファイルバージョンが見つかりません。",
            details={"file_id": file_id, "version_id": version_id},
        )
    return stored, ver


def _resolve_blob_path(settings: Settings, rel_path: str, details: dict[str, int]) -> Path:
    full_path = (settings.upload_dir / rel_path).resolve()
    upload_root = settings.upload_dir.resolve()
    if not str(full_path).startswith(str(upload_root)) or not full_path.is_file():
        raise AppError(
            status_code=404,
            code="FILE_CONTENT_MISSING",
            message="物理ファイルがストレージ上に存在しません。",
            details=details,
        )
    return full_path


def get_file_text_content(db: Session, settings: Settings, file_id: int) -> FileTextContentRead:
    stored = db.get(StoredFile, file_id)
    if stored is None or stored.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="FILE_NOT_FOUND",
            message="指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    full_path = _resolve_blob_path(settings, stored.stored_path, {"file_id": file_id})
    return _read_text_content_from_path(
        full_path, stored.content_type, stored.original_filename, stored.file_size
    )


def get_file_version_text_content(
    db: Session, settings: Settings, file_id: int, version_id: int
) -> FileTextContentRead:
    _, ver = _get_file_version_or_404(db, file_id, version_id)
    full_path = _resolve_blob_path(
        settings, ver.stored_path, {"file_id": file_id, "version_id": version_id}
    )
    return _read_text_content_from_path(
        full_path, ver.content_type, ver.original_filename, ver.file_size
    )


def get_file_version_for_download(
    db: Session, settings: Settings, file_id: int, version_id: int
) -> tuple[StoredFileVersion, Path]:
    _, ver = _get_file_version_or_404(db, file_id, version_id)
    full_path = _resolve_blob_path(
        settings, ver.stored_path, {"file_id": file_id, "version_id": version_id}
    )
    return ver, full_path


def restore_file_version(
    db: Session, settings: Settings, file_id: int, version_id: int
) -> StoredFileDetail:
    stored, ver = _get_file_version_or_404(db, file_id, version_id)
    # Verify physical blob still exists before restoring
    _resolve_blob_path(settings, ver.stored_path, {"file_id": file_id, "version_id": version_id})

    _archive_current_file_as_version(db, stored)
    stored.sha256_hash = ver.sha256_hash
    stored.stored_path = ver.stored_path
    stored.original_filename = ver.original_filename
    stored.description = ver.description
    stored.content_type = ver.content_type
    stored.file_size = ver.file_size
    stored.created_at = utcnow()
    db.commit()
    return get_file_detail(db, file_id)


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
) -> tuple[int, int, int, list[str]]:
    _ = settings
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
    rel_paths_to_check: list[str] = []
    files_in_trashed = db.scalars(
        select(StoredFile)
        .where(StoredFile.folder_id.in_(trashed_folder_ids))
        .options(
            selectinload(StoredFile.attachments),
            selectinload(StoredFile.task_attachments),
            selectinload(StoredFile.versions),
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
            rel_paths_to_check.append(sf.stored_path)
            for ver in sf.versions:
                rel_paths_to_check.append(ver.stored_path)
            db.delete(sf)

    db.flush()
    deleted_folders = 0
    for fid in trashed_folder_ids:
        target = db.get(FileFolder, fid)
        if target is not None:
            db.delete(target)
            deleted_folders += 1

    return deleted_files, freed_bytes, deleted_folders, rel_paths_to_check


def permanently_delete_file_folder(db: Session, settings: Settings, folder_id: int) -> None:
    folder = db.get(FileFolder, folder_id)
    if folder is None or folder.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_FILE_FOLDER_NOT_FOUND",
            message="ゴミ箱に指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    _, _, _, rel_paths_to_check = _permanently_delete_folder_subtree(db, settings, folder_id)
    db.commit()
    _unlink_unreferenced_paths(db, settings, rel_paths_to_check)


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
            selectinload(StoredFile.versions),
        )
    ).first()
    if stored is None:
        raise AppError(
            status_code=404,
            code="TRASHED_FILE_NOT_FOUND",
            message="ゴミ箱に指定されたファイルが見つかりません。",
            details={"file_id": file_id},
        )
    rel_paths_to_check = [stored.stored_path, *(v.stored_path for v in stored.versions)]
    for att in list(stored.attachments):
        db.delete(att)
    for task_att in list(stored.task_attachments):
        db.delete(task_att)
    db.flush()
    db.delete(stored)
    db.commit()
    _unlink_unreferenced_paths(db, settings, rel_paths_to_check)


def purge_file_trash(
    db: Session, settings: Settings, payload: FileTrashPurgeRequest
) -> OrphanCleanupResult:
    if not payload.file_ids and not payload.folder_ids:
        return OrphanCleanupResult(deleted_count=0, freed_bytes=0, deleted_folders=0)

    deleted_count = 0
    freed_bytes = 0
    deleted_folders = 0
    rel_paths_to_check: list[str] = []

    if payload.file_ids:
        targets = db.scalars(
            select(StoredFile)
            .where(StoredFile.id.in_(set(payload.file_ids)), StoredFile.deleted_at.is_not(None))
            .options(
                selectinload(StoredFile.attachments),
                selectinload(StoredFile.task_attachments),
                selectinload(StoredFile.versions),
            )
        ).all()
        for stored in targets:
            for att in list(stored.attachments):
                db.delete(att)
            for task_att in list(stored.task_attachments):
                db.delete(task_att)
            deleted_count += 1
            freed_bytes += stored.file_size
            rel_paths_to_check.append(stored.stored_path)
            for ver in stored.versions:
                rel_paths_to_check.append(ver.stored_path)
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
            rel_paths_to_check.extend(f_paths)

    if deleted_count > 0 or deleted_folders > 0:
        db.commit()
        _unlink_unreferenced_paths(db, settings, rel_paths_to_check)
    return OrphanCleanupResult(
        deleted_count=deleted_count,
        freed_bytes=freed_bytes,
        deleted_folders=deleted_folders,
    )
