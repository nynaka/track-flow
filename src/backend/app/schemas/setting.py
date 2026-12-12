from datetime import datetime

from pydantic import BaseModel, Field


class WbsBannerUpdate(BaseModel):
    content: str = Field(default="", max_length=50000)


class WbsBannerRead(BaseModel):
    content: str = ""
    updated_at: datetime | None = None
