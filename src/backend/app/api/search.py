from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.search import SearchEntityType, SearchResponse
from app.services import search_service

router = APIRouter(prefix="/search", tags=["search"])


@router.get(
    "",
    response_model=SearchResponse,
    summary="横断テキスト検索（空クエリ時は最新順一覧）",
)
def search(
    q: str = Query(default="", description="検索キーワード（空の場合は全件を新しい順に返却）"),
    types: list[SearchEntityType] | None = Query(
        default=None,
        description="絞り込み対象種別（複数指定可）",
    ),
    limit: int = Query(default=100, ge=1, le=500, description="最大取得件数"),
    offset: int = Query(default=0, ge=0, description="オフセット"),
    db: Session = Depends(get_db),
) -> SearchResponse:
    return search_service.search_texts(
        db=db,
        q=q,
        types=types,
        limit=limit,
        offset=offset,
    )
