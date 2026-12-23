from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api import (
    comments,
    files,
    ledgers,
    notes,
    reports,
    search,
    tasks,
    transfer,
    work_items,
)
from app.api import (
    settings as settings_api,
)
from app.core.config import Settings, get_settings
from app.core.database import Base, init_engine
from app.core.exceptions import register_exception_handlers
from app.models import (  # noqa: F401
    AppSetting,
    ChecklistItem,
    FileFolder,
    LessonLearned,
    Note,
    NoteFolder,
    NoteVersion,
    Retrospective,
    RetrospectiveAction,
    RetrospectiveCommentCheck,
    Risk,
    StoredFile,
    StoredFileVersion,
    Task,
    TaskAttachment,
    TaskComment,
    WorkItem,
    WorkItemAttachment,
    WorkItemComment,
)


def create_app(settings: Settings | None = None, init_db: bool = True) -> FastAPI:
    cfg = settings or get_settings()
    app = FastAPI(title=cfg.app_name, version="0.1.0")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)

    if init_db:
        engine = init_engine(cfg)
        Base.metadata.create_all(bind=engine)
        cfg.upload_dir.mkdir(parents=True, exist_ok=True)

    app.include_router(tasks.router, prefix=cfg.api_prefix)
    app.include_router(work_items.router, prefix=cfg.api_prefix)
    app.include_router(comments.router, prefix=cfg.api_prefix)
    app.include_router(files.router, prefix=cfg.api_prefix)
    app.include_router(notes.router, prefix=cfg.api_prefix)
    app.include_router(ledgers.router, prefix=cfg.api_prefix)
    app.include_router(reports.router, prefix=cfg.api_prefix)
    app.include_router(search.router, prefix=cfg.api_prefix)
    app.include_router(settings_api.router, prefix=cfg.api_prefix)
    app.include_router(transfer.router, prefix=cfg.api_prefix)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    if cfg.frontend_dist_dir is not None:
        dist_dir = Path(cfg.frontend_dist_dir).resolve()
        index_file = dist_dir / "index.html"
        if index_file.is_file():
            assets_dir = dist_dir / "assets"
            if assets_dir.is_dir():
                app.mount("/assets", StaticFiles(directory=assets_dir), name="frontend-assets")

            @app.get("/{full_path:path}", include_in_schema=False)
            def serve_spa(full_path: str) -> FileResponse:
                if full_path.startswith("api/") or full_path == "api":
                    raise HTTPException(status_code=404, detail="Not Found")
                candidate = (dist_dir / full_path).resolve()
                if full_path and candidate.is_file() and candidate.is_relative_to(dist_dir):
                    return FileResponse(candidate)
                return FileResponse(index_file)

    return app


app = create_app()
