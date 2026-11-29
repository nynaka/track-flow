from datetime import date
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.report import PeriodReportResponse
from app.services import report_service

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get(
    "/period",
    response_model=PeriodReportResponse,
    summary="期間別作業レポート取得",
)
def get_period_report(
    date_from: date = Query(..., description="対象期間開始日 (YYYY-MM-DD)"),
    date_to: date = Query(..., description="対象期間終了日 (YYYY-MM-DD)"),
    period_label: str | None = Query(default=None, description="表示用期間ラベル"),
    tz_offset_minutes: int = Query(
        default=0,
        ge=-720,
        le=840,
        description="クライアントのタイムゾーンオフセット（UTC からの分単位、例: JST=+540）",
    ),
    db: Session = Depends(get_db),
) -> PeriodReportResponse:
    return report_service.build_period_report(
        db=db,
        date_from=date_from,
        date_to=date_to,
        period_label=period_label,
        tz_offset_minutes=tz_offset_minutes,
    )


@router.get(
    "/period/markdown",
    summary="期間別作業レポート Markdown ダウンロード",
)
def download_period_report_markdown(
    date_from: date = Query(..., description="対象期間開始日 (YYYY-MM-DD)"),
    date_to: date = Query(..., description="対象期間終了日 (YYYY-MM-DD)"),
    period_label: str | None = Query(default=None, description="表示用期間ラベル"),
    tz_offset_minutes: int = Query(
        default=0,
        ge=-720,
        le=840,
        description="クライアントのタイムゾーンオフセット（UTC からの分単位、例: JST=+540）",
    ),
    db: Session = Depends(get_db),
) -> Response:
    report = report_service.build_period_report(
        db=db,
        date_from=date_from,
        date_to=date_to,
        period_label=period_label,
        tz_offset_minutes=tz_offset_minutes,
    )
    markdown_text = report_service.render_period_report_markdown(report)
    filename = report_service.build_report_filename(date_from, date_to)
    encoded = quote(filename)
    return Response(
        content=markdown_text.encode("utf-8"),
        media_type="text/markdown; charset=utf-8",
        headers={
            "Content-Disposition": (
                f'attachment; filename="{filename}"; filename*=UTF-8\'\'{encoded}'
            ),
        },
    )
