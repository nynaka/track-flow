from datetime import UTC, datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.transfer import ImportResult, ImportValidationResult
from app.services import transfer_service

router = APIRouter(tags=["transfer"])


@router.get("/export", summary="データエクスポート（ZIPまたはJSON）")
def export_data(
    format: Literal["zip", "json"] = Query(default="zip", description="出力形式: zip または json"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    ts = datetime.now(UTC).strftime("%Y%m%d-%H%M%S")
    if format == "json":
        bundle = transfer_service.build_export_bundle(db, includes_files=False)
        return Response(
            content=bundle.model_dump_json(indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="track-flow-export-{ts}.json"'},
        )

    zip_bytes = transfer_service.build_export_zip(db, settings)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="track-flow-export-{ts}.zip"'},
    )


@router.post(
    "/import/validate",
    response_model=ImportValidationResult,
    summary="インポートファイルの事前検証（Dry-Run）",
)
async def validate_import(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ImportValidationResult:
    raw_bytes = await file.read()
    return transfer_service.validate_import_bytes(db, settings, raw_bytes, file.filename)


@router.post(
    "/import",
    response_model=ImportResult,
    summary="データインポート実行",
)
async def execute_import(
    mode: Literal["merge", "replace"] = Query(
        default="merge", description="merge（マージ追加）または replace（完全置換）"
    ),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ImportResult:
    raw_bytes = await file.read()
    return transfer_service.execute_import_bytes(db, settings, raw_bytes, mode, file.filename)
