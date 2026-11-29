from pathlib import Path

from app.core.config import Settings
from app.main import create_app
from fastapi.testclient import TestClient


def test_spa_static_serving_and_api_404(tmp_path: Path) -> None:
    dist_dir = tmp_path / "dist"
    assets_dir = dist_dir / "assets"
    assets_dir.mkdir(parents=True)
    (dist_dir / "index.html").write_text(
        "<html><body>track-flow SPA</body></html>", encoding="utf-8"
    )
    (assets_dir / "app.js").write_text("console.log('ok');", encoding="utf-8")

    settings = Settings(
        database_url=f"sqlite:///{tmp_path / 'spa_test.db'}",
        upload_dir=tmp_path / "uploads",
        frontend_dist_dir=dist_dir,
    )
    app = create_app(settings=settings, init_db=True)

    with TestClient(app) as client:
        assert client.get("/health").json() == {"status": "ok"}
        r_root = client.get("/")
        assert r_root.status_code == 200
        assert "track-flow SPA" in r_root.text

        r_route = client.get("/notes")
        assert r_route.status_code == 200
        assert "track-flow SPA" in r_route.text

        r_asset = client.get("/assets/app.js")
        assert r_asset.status_code == 200
        assert "console.log('ok');" in r_asset.text

        r_api_404 = client.get("/api/v1/does-not-exist")
        assert r_api_404.status_code == 404
