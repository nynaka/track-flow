from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.setting import WbsBannerRead, WbsBannerUpdate
from app.services import setting_service

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("/wbs-banner", response_model=WbsBannerRead, summary="WBS 画面バナー取得")
def get_wbs_banner(db: Session = Depends(get_db)) -> WbsBannerRead:
    return setting_service.get_wbs_banner(db)


@router.put("/wbs-banner", response_model=WbsBannerRead, summary="WBS 画面バナー更新")
def update_wbs_banner(
    payload: WbsBannerUpdate, db: Session = Depends(get_db)
) -> WbsBannerRead:
    return setting_service.update_wbs_banner(db, payload)
