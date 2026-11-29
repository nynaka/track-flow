import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.models.note import Note, NoteFolder
from app.schemas.note import (
    NoteCreate,
    NoteDetail,
    NoteFolderAncestor,
    NoteFolderCreate,
    NoteFolderRead,
    NoteFolderUpdate,
    NoteSummary,
    NoteTreeResponse,
    NoteUpdate,
)

_UNSAFE_FILENAME_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')


def build_markdown_filename(title: str) -> str:
    cleaned = _UNSAFE_FILENAME_RE.sub("_", title).strip().strip(".")
    if not cleaned:
        cleaned = "note"
    if not cleaned.lower().endswith(".md"):
        cleaned = f"{cleaned}.md"
    return cleaned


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
    if parent is None:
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


def _build_folder_ancestors(db: Session, folder_id: int | None) -> list[NoteFolderAncestor]:
    ancestors: list[NoteFolderAncestor] = []
    visited: set[int] = set()
    curr_id = folder_id
    while curr_id is not None and curr_id not in visited:
        visited.add(curr_id)
        folder = db.get(NoteFolder, curr_id)
        if folder is None:
            break
        ancestors.append(NoteFolderAncestor(id=folder.id, name=folder.name))
        curr_id = folder.parent_id
    ancestors.reverse()
    return ancestors


def get_note_tree(db: Session) -> NoteTreeResponse:
    folders = db.scalars(select(NoteFolder).order_by(NoteFolder.name, NoteFolder.id)).all()
    notes = db.scalars(select(Note).order_by(Note.title, Note.id)).all()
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
    if folder is None:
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
    if folder is None:
        raise AppError(
            status_code=404,
            code="NOTE_FOLDER_NOT_FOUND",
            message="指定されたフォルダが見つかりません。",
            details={"folder_id": folder_id},
        )
    db.delete(folder)
    db.commit()


def create_note(db: Session, payload: NoteCreate) -> NoteDetail:
    if payload.folder_id is not None and db.get(NoteFolder, payload.folder_id) is None:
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
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return get_note_detail(db, note.id)


def get_note_detail(db: Session, note_id: int) -> NoteDetail:
    note = db.get(Note, note_id)
    if note is None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    return NoteDetail(
        id=note.id,
        folder_id=note.folder_id,
        title=note.title,
        content=note.content,
        ancestors=_build_folder_ancestors(db, note.folder_id),
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


def update_note(db: Session, note_id: int, payload: NoteUpdate) -> NoteDetail:
    note = db.get(Note, note_id)
    if note is None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    updates = payload.model_dump(exclude_unset=True)
    if "folder_id" in updates:
        next_folder_id = updates["folder_id"]
        if next_folder_id is not None and db.get(NoteFolder, next_folder_id) is None:
            raise AppError(
                status_code=404,
                code="NOTE_FOLDER_NOT_FOUND",
                message="指定されたフォルダが見つかりません。",
                details={"folder_id": next_folder_id},
            )
        note.folder_id = next_folder_id
    if "title" in updates and updates["title"] is not None:
        note.title = updates["title"].strip()
    if "content" in updates and updates["content"] is not None:
        note.content = updates["content"]

    db.commit()
    return get_note_detail(db, note_id)


def delete_note(db: Session, note_id: int) -> None:
    note = db.get(Note, note_id)
    if note is None:
        raise AppError(
            status_code=404,
            code="NOTE_NOT_FOUND",
            message="指定されたノートが見つかりません。",
            details={"note_id": note_id},
        )
    db.delete(note)
    db.commit()
