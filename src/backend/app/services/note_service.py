import re
from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.models.note import Note, NoteFolder, NoteVersion
from app.models.task import utcnow
from app.schemas.note import (
    NoteCreate,
    NoteDetail,
    NoteFolderAncestor,
    NoteFolderCreate,
    NoteFolderRead,
    NoteFolderUpdate,
    NoteSummary,
    NoteTrashPurgeRequest,
    NoteTrashPurgeResult,
    NoteTrashResponse,
    NoteTreeResponse,
    NoteUpdate,
    NoteVersionRead,
    TrashedNoteFolderRead,
    TrashedNoteRead,
)

TRASH_RETENTION_DAYS = 90
_UNSAFE_FILENAME_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def build_markdown_filename(title: str) -> str:
    cleaned = _UNSAFE_FILENAME_RE.sub("_", title).strip().strip(".")
    if not cleaned:
        cleaned = "note"
    if not cleaned.lower().endswith(".md"):
        cleaned = f"{cleaned}.md"
    return cleaned


def _collect_descendant_folder_ids(db: Session, root_folder_id: int) -> list[int]:
    all_folders = db.scalars(select(NoteFolder)).all()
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


def purge_expired_note_trash(db: Session) -> tuple[int, int]:
    cutoff = utcnow() - timedelta(days=TRASH_RETENTION_DAYS)
    expired_notes = [
        n
        for n in db.scalars(select(Note).where(Note.deleted_at.is_not(None))).all()
        if n.deleted_at is not None and _ensure_utc(n.deleted_at) <= cutoff
    ]
    expired_folders = [
        f
        for f in db.scalars(select(NoteFolder).where(NoteFolder.deleted_at.is_not(None))).all()
        if f.deleted_at is not None and _ensure_utc(f.deleted_at) <= cutoff
    ]

    deleted_notes = 0
    for note in expired_notes:
        db.delete(note)
        deleted_notes += 1

    expired_folder_ids = {f.id for f in expired_folders}
    if expired_folder_ids:
        # Detach any non-expired children/notes before deleting expired folders
        for child_folder in db.scalars(
            select(NoteFolder).where(NoteFolder.parent_id.in_(expired_folder_ids))
        ).all():
            if child_folder.id not in expired_folder_ids:
                child_folder.parent_id = None
        for child_note in db.scalars(
            select(Note).where(Note.folder_id.in_(expired_folder_ids))
        ).all():
            if child_note.deleted_at is None or _ensure_utc(child_note.deleted_at) > cutoff:
                child_note.folder_id = None
        db.flush()

    deleted_folders = 0
    for folder in expired_folders:
        if db.get(NoteFolder, folder.id) is not None:
            db.delete(folder)
            deleted_folders += 1

    if deleted_notes > 0 or deleted_folders > 0:
        db.commit()
    return deleted_notes, deleted_folders


def _validate_folder_parent(db: Session, folder_id: int | None, new_parent_id: int | None) -> None:
    if new_parent_id is None:
        return
    if folder_id is not None and new_parent_id == folder_id:
        raise AppError(
            status_code=400,
            code="CIRCULAR_REFERENCE",
            message="自分自身を親フォルダに設定することはできません。",
            details={"folder_id": folder_id, "parent_id": new_parent_id},
        )
    parent = db.get(NoteFolder, new_parent_id)
    if parent is None or parent.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_FOLDER_NOT_FOUND",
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
            curr = db.get(NoteFolder, curr_id)
            curr_id = curr.parent_id if curr else None


def _build_folder_ancestors(
    db: Session, folder_id: int | None, include_trashed: bool = False
) -> list[NoteFolderAncestor]:
    ancestors: list[NoteFolderAncestor] = []
    visited: set[int] = set()
    curr_id = folder_id
    while curr_id is not None and curr_id not in visited:
        visited.add(curr_id)
        folder = db.get(NoteFolder, curr_id)
        if folder is None or (not include_trashed and folder.deleted_at is not None):
            break
        ancestors.append(NoteFolderAncestor(id=folder.id, name=folder.name))
        curr_id = folder.parent_id
    ancestors.reverse()
    return ancestors


def get_note_tree(db: Session) -> NoteTreeResponse:
    purge_expired_note_trash(db)
    folders = db.scalars(
        select(NoteFolder)
        .where(NoteFolder.deleted_at.is_(None))
        .order_by(NoteFolder.name, NoteFolder.id)
    ).all()
    notes = db.scalars(
        select(Note).where(Note.deleted_at.is_(None)).order_by(Note.title, Note.id)
    ).all()
    return NoteTreeResponse(
        folders=[NoteFolderRead.model_validate(f) for f in folders],
        notes=[NoteSummary.model_validate(n) for n in notes],
    )


def create_folder(db: Session, payload: NoteFolderCreate) -> NoteFolderRead:
    _validate_folder_parent(db, None, payload.parent_id)
    folder = NoteFolder(name=payload.name.strip(), parent_id=payload.parent_id)
    db.add(folder)
    db.commit()
    db.refresh(folder)
    return NoteFolderRead.model_validate(folder)


def update_folder(db: Session, folder_id: int, payload: NoteFolderUpdate) -> NoteFolderRead:
    folder = db.get(NoteFolder, folder_id)
    if folder is None or folder.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_FOLDER_NOT_FOUND",
            message="指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "parent_id" in updates:
        _validate_folder_parent(db, folder.id, updates["parent_id"])
        folder.parent_id = updates["parent_id"]
    if "name" in updates and updates["name"] is not None:
        folder.name = updates["name"].strip()

    db.commit()
    db.refresh(folder)
    return NoteFolderRead.model_validate(folder)


def delete_folder(db: Session, folder_id: int) -> None:
    folder = db.get(NoteFolder, folder_id)
    if folder is None or folder.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_FOLDER_NOT_FOUND",
            message="指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    now = utcnow()
    folder_ids = _collect_descendant_folder_ids(db, folder_id)
    for f in db.scalars(select(NoteFolder).where(NoteFolder.id.in_(folder_ids))).all():
        if f.deleted_at is None:
            f.deleted_at = now
    for n in db.scalars(select(Note).where(Note.folder_id.in_(folder_ids))).all():
        if n.deleted_at is None:
            n.deleted_at = now
    db.commit()


def create_note(db: Session, payload: NoteCreate) -> NoteDetail:
    if payload.folder_id is not None:
        folder = db.get(NoteFolder, payload.folder_id)
        if folder is None or folder.deleted_at is not None:
            raise AppError(
                status_code=404,
                code="NOTE_FOLDER_NOT_FOUND",
                message="指定されたフォルダが見つかりません。",
                details={"folder_id": payload.folder_id},
            )
    note = Note(
        title=payload.title.strip(),
        content=payload.content,
        folder_id=payload.folder_id,
        is_favorite=payload.is_favorite,
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return get_note_detail(db, note.id)


def _create_note_version_snapshot(db: Session, note: Note) -> NoteVersion:
    max_ver = db.scalar(
        select(func.max(NoteVersion.version_number)).where(NoteVersion.note_id == note.id)
    )
    next_ver = (max_ver or 0) + 1
    version = NoteVersion(
        note_id=note.id,
        version_number=next_ver,
        title=note.title,
        content=note.content,
        created_at=utcnow(),
    )
    db.add(version)
    return version


def get_note_detail(db: Session, note_id: int) -> NoteDetail:
    note = db.get(Note, note_id)
    if note is None or note.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    version_count = int(
        db.scalar(select(func.count(NoteVersion.id)).where(NoteVersion.note_id == note.id)) or 0
    )
    return NoteDetail(
        id=note.id,
        folder_id=note.folder_id,
        title=note.title,
        content=note.content,
        is_favorite=note.is_favorite,
        ancestors=_build_folder_ancestors(db, note.folder_id),
        version_count=version_count,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


def update_note(db: Session, note_id: int, payload: NoteUpdate) -> NoteDetail:
    note = db.get(Note, note_id)
    if note is None or note.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "folder_id" in updates:
        next_folder_id = updates["folder_id"]
        if next_folder_id is not None:
            folder = db.get(NoteFolder, next_folder_id)
            if folder is None or folder.deleted_at is not None:
                raise AppError(
                    status_code=404,
                    code="NOTE_FOLDER_NOT_FOUND",
                    message="指定されたフォルダが見つかりません。",
                    details={"folder_id": next_folder_id},
                )
        note.folder_id = next_folder_id

    if "is_favorite" in updates and updates["is_favorite"] is not None:
        note.is_favorite = updates["is_favorite"]

    next_title = (
        updates["title"].strip()
        if "title" in updates and updates["title"] is not None
        else note.title
    )
    next_content = (
        updates["content"]
        if "content" in updates and updates["content"] is not None
        else note.content
    )
    if next_title != note.title or next_content != note.content:
        _create_note_version_snapshot(db, note)
        note.title = next_title
        note.content = next_content

    db.commit()
    return get_note_detail(db, note_id)


def list_note_versions(db: Session, note_id: int) -> list[NoteVersionRead]:
    note = db.get(Note, note_id)
    if note is None or note.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    versions = db.scalars(
        select(NoteVersion)
        .where(NoteVersion.note_id == note_id)
        .order_by(NoteVersion.version_number.desc(), NoteVersion.id.desc())
    ).all()
    return [NoteVersionRead.model_validate(v) for v in versions]


def restore_note_version(db: Session, note_id: int, version_id: int) -> NoteDetail:
    note = db.get(Note, note_id)
    if note is None or note.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    version = db.scalars(
        select(NoteVersion).where(NoteVersion.id == version_id, NoteVersion.note_id == note_id)
    ).first()
    if version is None:
        raise AppError(
            status_code=404,
            code="NOTE_VERSION_NOT_FOUND",
            message="指定されたノートバージョンが見つかりません。",
            details={"note_id": note_id, "version_id": version_id},
        )
    if note.title != version.title or note.content != version.content:
        _create_note_version_snapshot(db, note)
        note.title = version.title
        note.content = version.content
        db.commit()
    return get_note_detail(db, note_id)


def delete_note(db: Session, note_id: int) -> None:
    note = db.get(Note, note_id)
    if note is None or note.deleted_at is not None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    note.deleted_at = utcnow()
    db.commit()


def list_trashed_notes(db: Session) -> NoteTrashResponse:
    purge_expired_note_trash(db)
    trashed_folders = db.scalars(
        select(NoteFolder)
        .where(NoteFolder.deleted_at.is_not(None))
        .order_by(NoteFolder.deleted_at.desc(), NoteFolder.id.desc())
    ).all()
    trashed_notes = db.scalars(
        select(Note)
        .where(Note.deleted_at.is_not(None))
        .order_by(Note.deleted_at.desc(), Note.id.desc())
    ).all()

    folder_items: list[TrashedNoteFolderRead] = []
    for f in trashed_folders:
        assert f.deleted_at is not None
        deleted_utc = _ensure_utc(f.deleted_at)
        ancestors = _build_folder_ancestors(db, f.parent_id, include_trashed=True)
        folder_items.append(
            TrashedNoteFolderRead(
                id=f.id,
                parent_id=f.parent_id,
                name=f.name,
                folder_path=" / ".join(a.name for a in ancestors),
                deleted_at=deleted_utc,
                expires_at=deleted_utc + timedelta(days=TRASH_RETENTION_DAYS),
                created_at=f.created_at,
                updated_at=f.updated_at,
            )
        )

    note_items: list[TrashedNoteRead] = []
    for n in trashed_notes:
        assert n.deleted_at is not None
        deleted_utc = _ensure_utc(n.deleted_at)
        ancestors = _build_folder_ancestors(db, n.folder_id, include_trashed=True)
        preview = " ".join(n.content.split())[:160]
        note_items.append(
            TrashedNoteRead(
                id=n.id,
                folder_id=n.folder_id,
                folder_path=" / ".join(a.name for a in ancestors),
                title=n.title,
                content_preview=preview,
                deleted_at=deleted_utc,
                expires_at=deleted_utc + timedelta(days=TRASH_RETENTION_DAYS),
                created_at=n.created_at,
                updated_at=n.updated_at,
            )
        )

    return NoteTrashResponse(
        retention_days=TRASH_RETENTION_DAYS,
        folders=folder_items,
        notes=note_items,
    )


def restore_note(db: Session, note_id: int) -> NoteDetail:
    note = db.get(Note, note_id)
    if note is None or note.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_NOTE_NOT_FOUND",
            message="ゴミ箱に指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    if note.folder_id is not None:
        parent_folder = db.get(NoteFolder, note.folder_id)
        if parent_folder is None or parent_folder.deleted_at is not None:
            note.folder_id = None
    note.deleted_at = None
    db.commit()
    return get_note_detail(db, note.id)


def restore_folder(db: Session, folder_id: int) -> NoteFolderRead:
    folder = db.get(NoteFolder, folder_id)
    if folder is None or folder.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_NOTE_FOLDER_NOT_FOUND",
            message="ゴミ箱に指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    if folder.parent_id is not None:
        parent = db.get(NoteFolder, folder.parent_id)
        if parent is None or parent.deleted_at is not None:
            folder.parent_id = None
    folder_ids = _collect_descendant_folder_ids(db, folder_id)
    for f in db.scalars(select(NoteFolder).where(NoteFolder.id.in_(folder_ids))).all():
        f.deleted_at = None
    for n in db.scalars(select(Note).where(Note.folder_id.in_(folder_ids))).all():
        n.deleted_at = None
    db.commit()
    db.refresh(folder)
    return NoteFolderRead.model_validate(folder)


def permanently_delete_note(db: Session, note_id: int) -> None:
    note = db.get(Note, note_id)
    if note is None or note.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_NOTE_NOT_FOUND",
            message="ゴミ箱に指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    db.delete(note)
    db.commit()


def permanently_delete_folder(db: Session, folder_id: int) -> None:
    folder = db.get(NoteFolder, folder_id)
    if folder is None or folder.deleted_at is None:
        raise AppError(
            status_code=404,
            code="TRASHED_NOTE_FOLDER_NOT_FOUND",
            message="ゴミ箱に指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    folder_ids = set(_collect_descendant_folder_ids(db, folder_id))
    # Detach any active items if present (defensive guard)
    for child_note in db.scalars(select(Note).where(Note.folder_id.in_(folder_ids))).all():
        if child_note.deleted_at is None:
            child_note.folder_id = None
    db.flush()
    db.delete(folder)
    db.commit()


def purge_note_trash(db: Session, payload: NoteTrashPurgeRequest) -> NoteTrashPurgeResult:
    deleted_notes = 0
    deleted_folders = 0

    for note_id in set(payload.note_ids):
        note = db.get(Note, note_id)
        if note is not None and note.deleted_at is not None:
            db.delete(note)
            deleted_notes += 1

    db.flush()

    for folder_id in set(payload.folder_ids):
        folder = db.get(NoteFolder, folder_id)
        if folder is not None and folder.deleted_at is not None:
            folder_ids = set(_collect_descendant_folder_ids(db, folder_id))
            # Count trashed notes inside this folder before cascade delete
            for child_note in db.scalars(select(Note).where(Note.folder_id.in_(folder_ids))).all():
                if child_note.deleted_at is None:
                    child_note.folder_id = None
                else:
                    deleted_notes += 1
            db.flush()
            db.delete(folder)
            deleted_folders += 1

    db.commit()
    return NoteTrashPurgeResult(
        deleted_notes=deleted_notes,
        deleted_folders=deleted_folders,
    )
