from urllib.parse import quote

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.note import (
    NoteCreate,
    NoteDetail,
    NoteFolderCreate,
    NoteFolderRead,
    NoteFolderUpdate,
    NoteTreeResponse,
    NoteUpdate,
)
from app.services import note_service

router = APIRouter(tags=["notes"])


@router.get("/notes/tree", response_model=NoteTreeResponse, summary="ノートツリー取得")
def get_note_tree(db: Session = Depends(get_db)) -> NoteTreeResponse:
    return note_service.get_note_tree(db)


@router.post(
    "/note-folders",
    response_model=NoteFolderRead,
    status_code=status.HTTP_201_CREATED,
    summary="ノートフォルダ作成",
)
def create_note_folder(
    payload: NoteFolderCreate,
    db: Session = Depends(get_db),
) -> NoteFolderRead:
    return note_service.create_folder(db, payload)


@router.patch(
    "/note-folders/{folder_id}",
    response_model=NoteFolderRead,
    summary="ノートフォルダ更新（名前変更・移動）",
)
def update_note_folder(
    folder_id: int,
    payload: NoteFolderUpdate,
    db: Session = Depends(get_db),
) -> NoteFolderRead:
    return note_service.update_folder(db, folder_id, payload)


@router.delete(
    "/note-folders/{folder_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="ノートフォルダ再帰削除",
)
def delete_note_folder(folder_id: int, db: Session = Depends(get_db)) -> None:
    note_service.delete_folder(db, folder_id)


@router.post(
    "/notes",
    response_model=NoteDetail,
    status_code=status.HTTP_201_CREATED,
    summary="ノート作成",
)
def create_note(payload: NoteCreate, db: Session = Depends(get_db)) -> NoteDetail:
    return note_service.create_note(db, payload)


@router.get("/notes/{note_id}", response_model=NoteDetail, summary="ノート詳細取得")
def get_note(note_id: int, db: Session = Depends(get_db)) -> NoteDetail:
    return note_service.get_note_detail(db, note_id)


@router.patch("/notes/{note_id}", response_model=NoteDetail, summary="ノート更新")
def update_note(note_id: int, payload: NoteUpdate, db: Session = Depends(get_db)) -> NoteDetail:
    return note_service.update_note(db, note_id, payload)


@router.delete(
    "/notes/{note_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="ノート削除",
)
def delete_note(note_id: int, db: Session = Depends(get_db)) -> None:
    note_service.delete_note(db, note_id)


@router.get("/notes/{note_id}/download", summary="ノート個別Markdownダウンロード")
def download_note_markdown(note_id: int, db: Session = Depends(get_db)) -> Response:
    detail = note_service.get_note_detail(db, note_id)
    filename = note_service.build_markdown_filename(detail.title)
    encoded = quote(filename)
    return Response(
        content=detail.content.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={
            "Content-Disposition": f"attachment; filename=\"note.md\"; filename*=UTF-8''{encoded}",
        },
    )
