from sqlalchemy.orm import Session

from app.models.setting import AppSetting
from app.models.task import utcnow
from app.schemas.setting import WbsBannerRead, WbsBannerUpdate

WBS_BANNER_KEY = "wbs_banner"


def get_wbs_banner(db: Session) -> WbsBannerRead:
    record = db.get(AppSetting, WBS_BANNER_KEY)
    if record is None:
        return WbsBannerRead(content="", updated_at=None)
    return WbsBannerRead(content=record.value, updated_at=record.updated_at)


def update_wbs_banner(db: Session, payload: WbsBannerUpdate) -> WbsBannerRead:
    now = utcnow()
    record = db.get(AppSetting, WBS_BANNER_KEY)
    if record is None:
        record = AppSetting(
            key=WBS_BANNER_KEY,
            value=payload.content,
            created_at=now,
            updated_at=now,
        )
        db.add(record)
    else:
        record.value = payload.content
        record.updated_at = now
    db.commit()
    db.refresh(record)
    return WbsBannerRead(content=record.value, updated_at=record.updated_at)
