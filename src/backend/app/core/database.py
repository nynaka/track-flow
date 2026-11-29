from collections.abc import Generator
from pathlib import Path
from typing import Any

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import Settings, get_settings


class Base(DeclarativeBase):
    pass


def configure_sqlite_connection(engine: Engine, *, enable_foreign_keys: bool = True) -> None:
    if not engine.url.drivername.startswith("sqlite"):
        return

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection: Any, _connection_record: Any) -> None:
        cursor = dbapi_connection.cursor()
        try:
            fk_setting = "ON" if enable_foreign_keys else "OFF"
            cursor.execute(f"PRAGMA foreign_keys = {fk_setting};")
            cursor.execute("PRAGMA journal_mode = WAL;")
            cursor.execute("PRAGMA busy_timeout = 5000;")
        finally:
            cursor.close()


def ensure_sqlite_parent_dir(database_url: str) -> None:
    if database_url.startswith("sqlite:///") and not database_url.endswith(":memory:"):
        db_file = Path(database_url.removeprefix("sqlite:///"))
        db_file.parent.mkdir(parents=True, exist_ok=True)


def create_db_engine(settings: Settings | None = None) -> Engine:
    cfg = settings or get_settings()
    ensure_sqlite_parent_dir(cfg.database_url)
    connect_args = {"check_same_thread": False} if cfg.database_url.startswith("sqlite") else {}
    engine = create_engine(cfg.database_url, connect_args=connect_args)
    configure_sqlite_connection(engine)
    return engine


_engine: Engine | None = None
_session_local: sessionmaker[Session] | None = None


def init_engine(settings: Settings | None = None) -> Engine:
    global _engine, _session_local
    _engine = create_db_engine(settings)
    _session_local = sessionmaker(autocommit=False, autoflush=False, bind=_engine)
    return _engine


def get_session_factory() -> sessionmaker[Session]:
    global _session_local
    if _session_local is None:
        init_engine()
    assert _session_local is not None
    return _session_local


def get_db() -> Generator[Session, None, None]:
    session_factory = get_session_factory()
    db = session_factory()
    try:
        yield db
    finally:
        db.close()
