import os
from collections.abc import Generator
from pathlib import Path

os.environ.setdefault("TRACK_FLOW_DATABASE_URL", "sqlite:///:memory:")

import pytest
from app.core.config import Settings, get_settings
from app.core.database import Base, configure_sqlite_connection, get_db
from app.main import create_app
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker


@pytest.fixture()
def test_settings(tmp_path: Path) -> Settings:
    db_path = tmp_path / "test_track_flow.db"
    upload_dir = tmp_path / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        database_url=f"sqlite:///{db_path}",
        upload_dir=upload_dir,
        max_upload_size_bytes=1024 * 1024,  # 1MB for tests
        max_import_uncompressed_bytes=10 * 1024 * 1024,
        max_import_entries=500,
    )


@pytest.fixture()
def db_engine(test_settings: Settings):
    engine = create_engine(
        test_settings.database_url,
        connect_args={"check_same_thread": False},
    )
    configure_sqlite_connection(engine)
    Base.metadata.create_all(bind=engine)
    yield engine
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


@pytest.fixture()
def db_session(db_engine) -> Generator[Session, None, None]:
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=db_engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture()
def client(test_settings: Settings, db_engine) -> Generator[TestClient, None, None]:
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=db_engine)

    def override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    def override_get_settings() -> Settings:
        return test_settings

    app = create_app(settings=test_settings, init_db=False)
    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_settings] = override_get_settings

    with TestClient(app) as c:
        yield c
