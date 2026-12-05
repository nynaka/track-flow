import hashlib

from app.core.config import Settings
from fastapi.testclient import TestClient


def _setup_two_work_items(client: TestClient) -> tuple[int, int, int]:
    t1 = client.post("/api/v1/tasks", json={"title": "Task One"}).json()["id"]
    t2 = client.post("/api/v1/tasks", json={"title": "Task Two"}).json()["id"]
    w1 = client.post(f"/api/v1/tasks/{t1}/work-items", json={"title": "WI One"}).json()["id"]
    w2 = client.post(f"/api/v1/tasks/{t2}/work-items", json={"title": "WI Two"}).json()["id"]
    return t1, w1, w2


def test_file_upload_deduplication_and_conflict(
    client: TestClient, test_settings: Settings
) -> None:
    _, w1, w2 = _setup_two_work_items(client)
    payload = b"hello track-flow binary content"
    expected_hash = hashlib.sha256(payload).hexdigest()

    # First upload to w1
    r1 = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("spec.txt", payload, "text/plain")},
        data={"description": "Initial spec"},
    )
    assert r1.status_code == 201
    att1 = r1.json()
    assert att1["sha256_hash"] == expected_hash
    assert att1["deduplicated"] is False
    assert att1["description"] == "Initial spec"

    # Physical file exists at content-addressable path
    stored_path = test_settings.upload_dir / expected_hash[:2] / expected_hash[2:4] / expected_hash
    assert stored_path.exists()
    inode_before = stored_path.stat().st_ino

    # Duplicate upload to SAME work item -> 409 Conflict
    r_dup = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("renamed.txt", payload, "text/plain")},
        data={"description": "Duplicate"},
    )
    assert r_dup.status_code == 409
    assert r_dup.json()["error"]["code"] == "DUPLICATE_ATTACHMENT"

    # Upload same content to DIFFERENT work item -> 201 deduplicated=True, no overwrite
    r2 = client.post(
        f"/api/v1/work-items/{w2}/attachments",
        files={"file": ("shared_spec.txt", payload, "text/plain")},
        data={"description": "Shared in WI Two"},
    )
    assert r2.status_code == 201
    att2 = r2.json()
    assert att2["file_id"] == att1["file_id"]
    assert att2["deduplicated"] is True
    assert att2["description"] == "Shared in WI Two"
    assert stored_path.stat().st_ino == inode_before

    # File detail shows reference_count == 2 and both references
    f_detail = client.get(f"/api/v1/files/{att1['file_id']}").json()
    assert f_detail["reference_count"] == 2
    assert len(f_detail["references"]) == 2

    # Update attachment description & display_filename
    r_patch = client.patch(
        f"/api/v1/attachments/{att1['id']}",
        json={"description": "Updated desc", "display_filename": "spec_v2.txt"},
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["description"] == "Updated desc"
    assert r_patch.json()["display_filename"] == "spec_v2.txt"

    # Download with Content-Disposition: attachment
    r_dl = client.get(f"/api/v1/files/{att1['file_id']}/download")
    assert r_dl.status_code == 200
    assert "attachment" in r_dl.headers["content-disposition"].lower()
    assert r_dl.content == payload

    # Unlink att1 -> physical file remains & att2 still works
    assert client.delete(f"/api/v1/attachments/{att1['id']}").status_code == 204
    assert stored_path.exists()
    assert client.get(f"/api/v1/files/{att1['file_id']}").json()["reference_count"] == 1

    # Normal delete of referenced file -> 409 Conflict
    r_del_ref = client.delete(f"/api/v1/files/{att1['file_id']}")
    assert r_del_ref.status_code == 409
    assert r_del_ref.json()["error"]["code"] == "FILE_IN_USE"

    # Unlink att2 -> becomes orphan -> cleanup moves to trash (physical file preserved until purge)
    assert client.delete(f"/api/v1/attachments/{att2['id']}").status_code == 204
    orphans = client.get("/api/v1/files", params={"orphans_only": True}).json()
    assert len(orphans) == 1
    assert orphans[0]["reference_count"] == 0

    cleanup = client.delete("/api/v1/files/orphans")
    assert cleanup.status_code == 200
    assert cleanup.json()["deleted_count"] == 1
    assert stored_path.exists()

    # Permanent delete from trash removes DB & physical file
    assert client.delete(f"/api/v1/files/{att1['file_id']}/permanent").status_code == 204
    assert not stored_path.exists()


def test_file_link_force_delete_and_size_limit(client: TestClient, test_settings: Settings) -> None:
    _, w1, w2 = _setup_two_work_items(client)

    # Size limit exceeded -> 413
    oversized = b"x" * (test_settings.max_upload_size_bytes + 1)
    r_big = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("huge.bin", oversized, "application/octet-stream")},
    )
    assert r_big.status_code == 413
    assert r_big.json()["error"]["code"] == "FILE_TOO_LARGE"

    # Upload normal file, then link to w2 via /link endpoint
    r_up = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("diagram.png", b"PNGDATA", "image/png")},
        data={"description": "Original"},
    )
    file_id = r_up.json()["file_id"]

    r_link = client.post(
        f"/api/v1/work-items/{w2}/attachments/link",
        json={"file_id": file_id, "description": "Linked from management"},
    )
    assert r_link.status_code == 201
    assert r_link.json()["deduplicated"] is True

    # Duplicate link -> 409
    r_link_dup = client.post(
        f"/api/v1/work-items/{w2}/attachments/link",
        json={"file_id": file_id},
    )
    assert r_link_dup.status_code == 409

    # Force delete removes file and all links
    r_force = client.delete(f"/api/v1/files/{file_id}", params={"force": True})
    assert r_force.status_code == 204
    assert client.get(f"/api/v1/files/{file_id}").status_code == 404
    assert client.get(f"/api/v1/work-items/{w1}").json()["attachments"] == []
    assert client.get(f"/api/v1/work-items/{w2}").json()["attachments"] == []


def test_task_attachments_crud_dedup_and_orphan_protection(
    client: TestClient, test_settings: Settings
) -> None:
    t1, w1, _ = _setup_two_work_items(client)
    t2 = client.post("/api/v1/tasks", json={"title": "Task Three"}).json()["id"]
    payload = b"task level attachment payload"
    expected_hash = hashlib.sha256(payload).hexdigest()

    # Upload to non-existent task -> 404
    r_404 = client.post(
        "/api/v1/tasks/99999/attachments",
        files={"file": ("missing.txt", payload, "text/plain")},
    )
    assert r_404.status_code == 404
    assert r_404.json()["error"]["code"] == "TASK_NOT_FOUND"

    # Upload to t1 -> 201
    r1 = client.post(
        f"/api/v1/tasks/{t1}/attachments",
        files={"file": ("task_doc.pdf", payload, "application/pdf")},
        data={"description": "Task overview doc"},
    )
    assert r1.status_code == 201
    att1 = r1.json()
    assert att1["task_id"] == t1
    assert att1["sha256_hash"] == expected_hash
    assert att1["deduplicated"] is False
    assert att1["description"] == "Task overview doc"

    # Duplicate upload to same task -> 409
    r_dup = client.post(
        f"/api/v1/tasks/{t1}/attachments",
        files={"file": ("copy.pdf", payload, "application/pdf")},
    )
    assert r_dup.status_code == 409
    assert r_dup.json()["error"]["code"] == "DUPLICATE_ATTACHMENT"

    # Upload same content to work item w1 -> deduplicated=True, ref_count becomes 2
    r_wi = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("wi_doc.pdf", payload, "application/pdf")},
        data={"description": "Shared with WI"},
    )
    assert r_wi.status_code == 201
    assert r_wi.json()["file_id"] == att1["file_id"]
    assert r_wi.json()["deduplicated"] is True

    # Link existing file to t2 -> 201, ref_count becomes 3
    r_link = client.post(
        f"/api/v1/tasks/{t2}/attachments/link",
        json={"file_id": att1["file_id"], "description": "Linked to Task Three"},
    )
    assert r_link.status_code == 201
    att2 = r_link.json()
    assert att2["task_id"] == t2
    assert att2["deduplicated"] is True

    # Task detail includes attachments
    t1_detail = client.get(f"/api/v1/tasks/{t1}").json()
    assert len(t1_detail["attachments"]) == 1
    assert t1_detail["attachments"][0]["display_filename"] == "task_doc.pdf"

    # File detail shows both task and work_item references (total 3)
    f_detail = client.get(f"/api/v1/files/{att1['file_id']}").json()
    assert f_detail["reference_count"] == 3
    assert len(f_detail["references"]) == 3
    target_types = {ref["target_type"] for ref in f_detail["references"]}
    assert target_types == {"task", "work_item"}

    # Patch task attachment metadata
    r_patch = client.patch(
        f"/api/v1/task-attachments/{att1['id']}",
        json={"display_filename": "task_doc_v2.pdf", "description": "Updated task doc"},
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["display_filename"] == "task_doc_v2.pdf"
    assert r_patch.json()["description"] == "Updated task doc"

    # Unlink work item attachment -> file still referenced by 2 tasks, not orphan
    assert client.delete(f"/api/v1/attachments/{r_wi.json()['id']}").status_code == 204
    orphans = client.get("/api/v1/files", params={"orphans_only": True}).json()
    assert orphans == []
    cleanup = client.delete("/api/v1/files/orphans").json()
    assert cleanup["deleted_count"] == 0

    # Normal delete of task-referenced file -> 409
    assert client.delete(f"/api/v1/files/{att1['file_id']}").status_code == 409

    # Unlink att1 -> still referenced by att2
    assert client.delete(f"/api/v1/task-attachments/{att1['id']}").status_code == 204
    assert client.get(f"/api/v1/tasks/{t1}").json()["attachments"] == []
    assert client.get(f"/api/v1/files/{att1['file_id']}").json()["reference_count"] == 1

    # Force delete removes remaining task attachment and moves file to trash
    stored_path = test_settings.upload_dir / expected_hash[:2] / expected_hash[2:4] / expected_hash
    assert stored_path.exists()
    r_force = client.delete(f"/api/v1/files/{att1['file_id']}", params={"force": True})
    assert r_force.status_code == 204
    assert stored_path.exists()
    assert client.get(f"/api/v1/tasks/{t2}").json()["attachments"] == []
    # Permanent delete removes physical file
    assert client.delete(f"/api/v1/files/{att1['file_id']}/permanent").status_code == 204
    assert not stored_path.exists()


def test_stored_file_description_update_and_search(client: TestClient) -> None:
    t1, w1, _ = _setup_two_work_items(client)
    r_up = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("guide.pdf", b"PDFGUIDE", "application/pdf")},
        data={"description": "Initial upload note"},
    )
    assert r_up.status_code == 201
    file_id = r_up.json()["file_id"]

    # Initial stored_file description is seeded from first upload
    f_list = client.get("/api/v1/files").json()
    assert len(f_list) == 1
    assert f_list[0]["description"] == "Initial upload note"

    # Update stored_file description via PATCH /files/{file_id}
    r_patch = client.patch(
        f"/api/v1/files/{file_id}",
        json={"description": "# ガイド資料\n最新版の手順書です。"},
    )
    assert r_patch.status_code == 200
    detail = r_patch.json()
    assert detail["id"] == file_id
    assert detail["description"] == "# ガイド資料\n最新版の手順書です。"
    assert detail["reference_count"] == 1

    # Search by description keyword works
    found = client.get("/api/v1/files", params={"q": "手順書"}).json()
    assert [f["id"] for f in found] == [file_id]

    # Nonexistent file -> 404
    assert client.patch("/api/v1/files/999999", json={"description": "x"}).status_code == 404
    assert t1 is not None
