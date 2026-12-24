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


def test_task_and_work_item_same_name_upload_versions_within_task_family(
    client: TestClient,
) -> None:
    # Build hierarchy: parent -> child1 -> grandchild, plus sibling child2
    parent = client.post("/api/v1/tasks", json={"title": "親タスク"}).json()
    child1 = client.post(
        "/api/v1/tasks", json={"title": "子タスク1", "parent_id": parent["id"]}
    ).json()
    grandchild = client.post(
        "/api/v1/tasks", json={"title": "孫タスク", "parent_id": child1["id"]}
    ).json()
    child2 = client.post(
        "/api/v1/tasks", json={"title": "子タスク2", "parent_id": parent["id"]}
    ).json()

    # Unrelated task tree
    other_root = client.post("/api/v1/tasks", json={"title": "別親タスク"}).json()
    other_wi = client.post(
        f"/api/v1/tasks/{other_root['id']}/work-items", json={"title": "別作業項目"}
    ).json()

    gc_wi = client.post(
        f"/api/v1/tasks/{grandchild['id']}/work-items", json={"title": "孫作業項目"}
    ).json()
    c2_wi = client.post(
        f"/api/v1/tasks/{child2['id']}/work-items", json={"title": "子2作業項目"}
    ).json()

    v1 = b"version 1 content\n"
    v2 = b"version 2 content\n"
    v3 = b"version 3 content\n"
    v4 = b"version 4 content\n"
    v5 = b"version 5 content\n"
    other_v1 = b"other task tree content\n"

    # 1. Upload v1 on parent task
    r1 = client.post(
        f"/api/v1/tasks/{parent['id']}/attachments",
        files={"file": ("design.md", v1, "text/markdown")},
        data={"description": "親タスク初版"},
    )
    assert r1.status_code == 201
    att1 = r1.json()
    file_id = att1["file_id"]
    assert att1["new_version_created"] is False
    assert att1["deduplicated"] is False

    # 2. Re-upload v2 with same name on parent task -> creates v2, keeps single attachment
    r2 = client.post(
        f"/api/v1/tasks/{parent['id']}/attachments",
        files={"file": ("design.md", v2, "text/markdown")},
        data={"description": "親タスク第2版"},
    )
    assert r2.status_code == 201
    att2 = r2.json()
    assert att2["file_id"] == file_id
    assert att2["id"] == att1["id"]
    assert att2["new_version_created"] is True
    assert att2["deduplicated"] is False
    assert att2["sha256_hash"] == hashlib.sha256(v2).hexdigest()
    assert att2["description"] == "親タスク第2版"

    # Same content re-upload on same parent task -> 409 DUPLICATE_ATTACHMENT
    r_dup = client.post(
        f"/api/v1/tasks/{parent['id']}/attachments",
        files={"file": ("design.md", v2, "text/markdown")},
        data={"description": "重複"},
    )
    assert r_dup.status_code == 409

    # 3. Upload v3 with same name on grandchild's work item -> updates same file_id to v3 and links
    r3 = client.post(
        f"/api/v1/work-items/{gc_wi['id']}/attachments",
        files={"file": ("design.md", v3, "text/markdown")},
        data={"description": "孫作業項目で更新"},
    )
    assert r3.status_code == 201
    att3 = r3.json()
    assert att3["file_id"] == file_id
    assert att3["work_item_id"] == gc_wi["id"]
    assert att3["new_version_created"] is True
    assert att3["deduplicated"] is False
    assert att3["sha256_hash"] == hashlib.sha256(v3).hexdigest()

    # 4. Re-upload v4 with same name on same grandchild work item -> updates to v4, keeps link
    r4 = client.post(
        f"/api/v1/work-items/{gc_wi['id']}/attachments",
        files={"file": ("design.md", v4, "text/markdown")},
        data={"description": "孫作業項目でさらに更新"},
    )
    assert r4.status_code == 201
    att4 = r4.json()
    assert att4["file_id"] == file_id
    assert att4["id"] == att3["id"]
    assert att4["new_version_created"] is True
    assert att4["sha256_hash"] == hashlib.sha256(v4).hexdigest()

    # 5. Upload v5 on sibling child2 task -> still same root parent -> updates same file_id to v5
    r5 = client.post(
        f"/api/v1/tasks/{child2['id']}/attachments",
        files={"file": ("design.md", v5, "text/markdown")},
        data={"description": "子タスク2で更新"},
    )
    assert r5.status_code == 201
    att5 = r5.json()
    assert att5["file_id"] == file_id
    assert att5["task_id"] == child2["id"]
    assert att5["new_version_created"] is True
    assert att5["sha256_hash"] == hashlib.sha256(v5).hexdigest()

    # 6. Upload identical v5 on sibling work item c2_wi -> reuses file_id without new version
    r6 = client.post(
        f"/api/v1/work-items/{c2_wi['id']}/attachments",
        files={"file": ("design.md", v5, "text/markdown")},
        data={"description": "同一内容リンク"},
    )
    assert r6.status_code == 201
    att6 = r6.json()
    assert att6["file_id"] == file_id
    assert att6["new_version_created"] is False
    assert att6["deduplicated"] is True

    # Verify version history on file_id: current_version=5, 4 archived versions [4, 3, 2, 1]
    detail = client.get(f"/api/v1/files/{file_id}").json()
    assert detail["current_version"] == 5
    assert detail["version_count"] == 4
    assert detail["reference_count"] == 4  # parent, gc_wi, child2, c2_wi

    versions = client.get(f"/api/v1/files/{file_id}/versions").json()
    assert [v["version_number"] for v in versions] == [4, 3, 2, 1]

    # Parent task attachment now reflects latest v5
    parent_detail = client.get(f"/api/v1/tasks/{parent['id']}").json()
    assert len(parent_detail["attachments"]) == 1
    assert parent_detail["attachments"][0]["file_id"] == file_id
    assert parent_detail["attachments"][0]["sha256_hash"] == hashlib.sha256(v5).hexdigest()

    # 7. Unrelated task tree uploading same filename creates a SEPARATE StoredFile
    r_other = client.post(
        f"/api/v1/work-items/{other_wi['id']}/attachments",
        files={"file": ("design.md", other_v1, "text/markdown")},
        data={"description": "別ツリー"},
    )
    assert r_other.status_code == 201
    other_att = r_other.json()
    assert other_att["file_id"] != file_id
    assert other_att["new_version_created"] is False
    assert other_att["deduplicated"] is False

    # Original file_id is untouched
    detail_after = client.get(f"/api/v1/files/{file_id}").json()
    assert detail_after["current_version"] == 5
    assert detail_after["sha256_hash"] == hashlib.sha256(v5).hexdigest()


def test_task_family_versioning_ignores_unrelated_folder_and_works_when_moved_to_folder(
    client: TestClient,
) -> None:
    folder = client.post("/api/v1/file-folders", json={"name": "設計フォルダ"}).json()
    parent = client.post("/api/v1/tasks", json={"title": "親"}).json()
    child = client.post(
        "/api/v1/tasks", json={"title": "子", "parent_id": parent["id"]}
    ).json()
    child_wi = client.post(
        f"/api/v1/tasks/{child['id']}/work-items", json={"title": "子作業項目"}
    ).json()

    # Upload to folder in file manager, then link to child work item
    f1 = client.post(
        "/api/v1/files",
        files={"file": ("spec.txt", b"v1", "text/plain")},
        data={"description": "フォルダ内初版", "folder_id": str(folder["id"])},
    ).json()
    r_link = client.post(
        f"/api/v1/work-items/{child_wi['id']}/attachments/link",
        json={"file_id": f1["id"], "description": "リンク"},
    )
    assert r_link.status_code == 201

    # Upload new version with same filename on parent task -> finds f1 via child work item!
    r_up = client.post(
        f"/api/v1/tasks/{parent['id']}/attachments",
        files={"file": ("spec.txt", b"v2", "text/plain")},
        data={"description": "親から更新"},
    )
    assert r_up.status_code == 201
    body = r_up.json()
    assert body["file_id"] == f1["id"]
    assert body["new_version_created"] is True

    detail = client.get(f"/api/v1/files/{f1['id']}").json()
    assert detail["folder_id"] == folder["id"]  # folder preserved
    assert detail["current_version"] == 2
    assert detail["version_count"] == 1

