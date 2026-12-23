import hashlib

from app.core.config import Settings
from fastapi.testclient import TestClient


def test_same_name_upload_creates_versions_and_preserves_attachments(
    client: TestClient, test_settings: Settings
) -> None:
    folder = client.post("/api/v1/file-folders", json={"name": "仕様書"}).json()
    task = client.post("/api/v1/tasks", json={"title": "設計タスク"}).json()

    v1_bytes = b"# Spec\nline 1\nline 2\n"
    v2_bytes = b"# Spec\nline 1\nline 2 updated\nline 3\n"
    v3_bytes = b"# Spec\nline 1\nline 3\nline 4\n"
    v1_hash = hashlib.sha256(v1_bytes).hexdigest()
    v2_hash = hashlib.sha256(v2_bytes).hexdigest()
    v3_hash = hashlib.sha256(v3_bytes).hexdigest()

    # 1st upload -> v1 (current_version=1, version_count=0)
    r1 = client.post(
        "/api/v1/files",
        files={"file": ("spec.md", v1_bytes, "text/markdown")},
        data={"description": "初版", "folder_id": str(folder["id"])},
    )
    assert r1.status_code == 201
    f1 = r1.json()
    file_id = f1["id"]
    assert f1["sha256_hash"] == v1_hash
    assert f1["current_version"] == 1
    assert f1["version_count"] == 0
    assert f1["new_version_created"] is False
    assert f1["deduplicated"] is False
    assert f1["is_text"] is True

    # Link to task
    r_link = client.post(
        f"/api/v1/tasks/{task['id']}/attachments/link",
        json={"file_id": file_id, "description": "参照用"},
    )
    assert r_link.status_code == 201

    # Upload identical content with same name in same folder -> deduplicated, no new version
    r_same = client.post(
        "/api/v1/files",
        files={"file": ("spec.md", v1_bytes, "text/markdown")},
        data={"description": "同じ内容", "folder_id": str(folder["id"])},
    )
    assert r_same.status_code == 201
    assert r_same.json()["id"] == file_id
    assert r_same.json()["deduplicated"] is True
    assert r_same.json()["new_version_created"] is False
    assert r_same.json()["version_count"] == 0

    # 2nd upload (same name, same folder, different content) -> updates latest, archives v1
    r2 = client.post(
        "/api/v1/files",
        files={"file": ("spec.md", v2_bytes, "text/markdown")},
        data={"description": "第2版", "folder_id": str(folder["id"])},
    )
    assert r2.status_code == 201
    f2 = r2.json()
    assert f2["id"] == file_id
    assert f2["sha256_hash"] == v2_hash
    assert f2["description"] == "第2版"
    assert f2["current_version"] == 2
    assert f2["version_count"] == 1
    assert f2["new_version_created"] is True
    assert f2["deduplicated"] is False
    assert f2["reference_count"] == 1

    # Task attachment still points to the same file_id (now latest v2)
    task_detail = client.get(f"/api/v1/tasks/{task['id']}").json()
    assert len(task_detail["attachments"]) == 1
    assert task_detail["attachments"][0]["file_id"] == file_id
    assert task_detail["attachments"][0]["sha256_hash"] == v2_hash

    # 3rd upload -> archives v2, latest becomes v3
    r3 = client.post(
        "/api/v1/files",
        files={"file": ("spec.md", v3_bytes, "text/markdown")},
        data={"description": "", "folder_id": str(folder["id"])},
    )
    assert r3.status_code == 201
    f3 = r3.json()
    assert f3["id"] == file_id
    assert f3["sha256_hash"] == v3_hash
    assert f3["description"] == "第2版"  # empty description preserves previous description
    assert f3["current_version"] == 3
    assert f3["version_count"] == 2
    assert f3["new_version_created"] is True

    # List versions (descending: v2, v1)
    r_vers = client.get(f"/api/v1/files/{file_id}/versions")
    assert r_vers.status_code == 200
    versions = r_vers.json()
    assert [v["version_number"] for v in versions] == [2, 1]
    assert versions[0]["sha256_hash"] == v2_hash
    assert versions[1]["sha256_hash"] == v1_hash
    assert versions[1]["description"] == "初版"

    # Latest text content & historical version text content
    r_latest_txt = client.get(f"/api/v1/files/{file_id}/text")
    assert r_latest_txt.status_code == 200
    assert r_latest_txt.json()["is_text"] is True
    assert r_latest_txt.json()["content"] == v3_bytes.decode("utf-8")

    v1_id = versions[1]["id"]
    r_v1_txt = client.get(f"/api/v1/files/{file_id}/versions/{v1_id}/text")
    assert r_v1_txt.status_code == 200
    assert r_v1_txt.json()["is_text"] is True
    assert r_v1_txt.json()["content"] == v1_bytes.decode("utf-8")

    # Download historical version v1
    r_dl_v1 = client.get(f"/api/v1/files/{file_id}/versions/{v1_id}/download")
    assert r_dl_v1.status_code == 200
    assert r_dl_v1.content == v1_bytes
    assert "attachment" in r_dl_v1.headers["content-disposition"].lower()

    # Restore v1 -> current v3 is archived as v3, latest becomes v1 content (current_version=4)
    r_restore = client.post(f"/api/v1/files/{file_id}/versions/{v1_id}/restore")
    assert r_restore.status_code == 200
    restored = r_restore.json()
    assert restored["sha256_hash"] == v1_hash
    assert restored["current_version"] == 4
    assert restored["version_count"] == 3

    versions_after = client.get(f"/api/v1/files/{file_id}/versions").json()
    assert [v["version_number"] for v in versions_after] == [3, 2, 1]
    assert versions_after[0]["sha256_hash"] == v3_hash

    # Physical blobs exist for all 3 hashes
    p1 = test_settings.upload_dir / v1_hash[:2] / v1_hash[2:4] / v1_hash
    p2 = test_settings.upload_dir / v2_hash[:2] / v2_hash[2:4] / v2_hash
    p3 = test_settings.upload_dir / v3_hash[:2] / v3_hash[2:4] / v3_hash
    assert p1.exists() and p2.exists() and p3.exists()

    # Force delete & permanent delete removes all unreferenced blobs
    assert client.delete(f"/api/v1/files/{file_id}", params={"force": True}).status_code == 204
    assert client.delete(f"/api/v1/files/{file_id}/permanent").status_code == 204
    assert not p1.exists() and not p2.exists() and not p3.exists()


def test_same_name_in_different_folder_creates_separate_file(client: TestClient) -> None:
    folder_a = client.post("/api/v1/file-folders", json={"name": "Folder A"}).json()
    folder_b = client.post("/api/v1/file-folders", json={"name": "Folder B"}).json()

    r_a = client.post(
        "/api/v1/files",
        files={"file": ("config.yaml", b"env: dev\n", "text/yaml")},
        data={"folder_id": str(folder_a["id"])},
    )
    r_b = client.post(
        "/api/v1/files",
        files={"file": ("config.yaml", b"env: prod\n", "text/yaml")},
        data={"folder_id": str(folder_b["id"])},
    )
    assert r_a.status_code == 201
    assert r_b.status_code == 201
    assert r_a.json()["id"] != r_b.json()["id"]
    assert r_a.json()["version_count"] == 0
    assert r_b.json()["version_count"] == 0


def test_binary_file_text_endpoint_returns_not_text(client: TestClient) -> None:
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"
    r1 = client.post(
        "/api/v1/files",
        files={"file": ("logo.png", png_bytes, "image/png")},
    )
    assert r1.status_code == 201
    file_id = r1.json()["id"]
    assert r1.json()["is_text"] is False

    r_txt = client.get(f"/api/v1/files/{file_id}/text")
    assert r_txt.status_code == 200
    body = r_txt.json()
    assert body["is_text"] is False
    assert body["content"] is None
    assert body["reason"]


def test_file_versions_404_errors(client: TestClient) -> None:
    assert client.get("/api/v1/files/999999/versions").status_code == 404
    assert client.get("/api/v1/files/999999/text").status_code == 404

    r1 = client.post(
        "/api/v1/files",
        files={"file": ("note.txt", b"hello", "text/plain")},
    ).json()
    fid = r1["id"]
    assert client.get(f"/api/v1/files/{fid}/versions/999999/text").status_code == 404
    assert client.get(f"/api/v1/files/{fid}/versions/999999/download").status_code == 404
    assert client.post(f"/api/v1/files/{fid}/versions/999999/restore").status_code == 404


def test_file_versions_preserved_across_zip_backup_roundtrip(client: TestClient) -> None:
    folder = client.post("/api/v1/file-folders", json={"name": "文書"}).json()
    v1_bytes = b"alpha\nbeta\n"
    v2_bytes = b"alpha\ngamma\n"

    r1 = client.post(
        "/api/v1/files",
        files={"file": ("memo.txt", v1_bytes, "text/plain")},
        data={"description": "v1", "folder_id": str(folder["id"])},
    )
    assert r1.status_code == 201
    r2 = client.post(
        "/api/v1/files",
        files={"file": ("memo.txt", v2_bytes, "text/plain")},
        data={"description": "v2", "folder_id": str(folder["id"])},
    )
    assert r2.status_code == 201

    exported_zip = client.get("/api/v1/export", params={"format": "zip"})
    assert exported_zip.status_code == 200

    r_imp = client.post(
        "/api/v1/import",
        params={"mode": "replace"},
        files={"file": ("backup.zip", exported_zip.content, "application/zip")},
    )
    assert r_imp.status_code == 200
    assert r_imp.json()["imported_counts"]["stored_file_versions"] == 1

    restored_files = client.get("/api/v1/files").json()
    assert len(restored_files) == 1
    fid = restored_files[0]["id"]
    assert restored_files[0]["version_count"] == 1
    assert restored_files[0]["current_version"] == 2

    versions = client.get(f"/api/v1/files/{fid}/versions").json()
    assert len(versions) == 1
    assert versions[0]["version_number"] == 1

    # Both latest and historical version text are readable after ZIP restore
    assert client.get(f"/api/v1/files/{fid}/text").json()["content"] == "alpha\ngamma\n"
    assert (
        client.get(f"/api/v1/files/{fid}/versions/{versions[0]['id']}/text").json()["content"]
        == "alpha\nbeta\n"
    )
