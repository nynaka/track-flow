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

    # Unlink att2 -> becomes orphan -> orphans_only filter works; bulk /files/orphans removed
    assert client.delete(f"/api/v1/attachments/{att2['id']}").status_code == 204
    orphans = client.get("/api/v1/files", params={"orphans_only": True}).json()
    assert len(orphans) == 1
    assert orphans[0]["reference_count"] == 0

    assert client.delete("/api/v1/files/orphans").status_code in (404, 405, 422)

    # Individual delete moves orphan to trash (physical file preserved until purge)
    assert client.delete(f"/api/v1/files/{att1['file_id']}").status_code == 204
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


def test_file_folders_crud_nesting_move_and_trash(
    client: TestClient, test_settings: Settings
) -> None:
    _, w1, _ = _setup_two_work_items(client)

    # Create hierarchical folders
    root_a = client.post("/api/v1/file-folders", json={"name": "設計資料"}).json()
    root_b = client.post("/api/v1/file-folders", json={"name": "アーカイブ"}).json()
    child_a = client.post(
        "/api/v1/file-folders", json={"name": "API設計", "parent_id": root_a["id"]}
    ).json()

    folders = client.get("/api/v1/file-folders").json()
    assert {f["id"] for f in folders} == {root_a["id"], root_b["id"], child_a["id"]}

    # Circular reference blocked: self & descendant
    r_self = client.patch(
        f"/api/v1/file-folders/{root_a['id']}", json={"parent_id": root_a["id"]}
    )
    assert r_self.status_code == 400
    assert r_self.json()["error"]["code"] == "CIRCULAR_REFERENCE"

    r_cycle = client.patch(
        f"/api/v1/file-folders/{root_a['id']}", json={"parent_id": child_a["id"]}
    )
    assert r_cycle.status_code == 400
    assert r_cycle.json()["error"]["code"] == "CIRCULAR_REFERENCE"

    # Move child_a under root_b and rename
    r_move_folder = client.patch(
        f"/api/v1/file-folders/{child_a['id']}",
        json={"name": "旧API設計", "parent_id": root_b["id"]},
    )
    assert r_move_folder.status_code == 200
    assert r_move_folder.json()["parent_id"] == root_b["id"]
    assert r_move_folder.json()["name"] == "旧API設計"

    # Upload a file and move it into child_a
    payload = b"folder test file payload"
    expected_hash = hashlib.sha256(payload).hexdigest()
    stored_path = test_settings.upload_dir / expected_hash[:2] / expected_hash[2:4] / expected_hash
    up = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("api.yaml", payload, "text/yaml")},
        data={"description": "API spec"},
    ).json()
    file_id = up["file_id"]

    # Initially at root (folder_id is None)
    assert client.get(f"/api/v1/files/{file_id}").json()["folder_id"] is None

    # Move file into child_a
    r_move_file = client.patch(f"/api/v1/files/{file_id}", json={"folder_id": child_a["id"]})
    assert r_move_file.status_code == 200
    assert r_move_file.json()["folder_id"] == child_a["id"]
    assert [a["id"] for a in r_move_file.json()["ancestors"]] == [root_b["id"], child_a["id"]]

    # Moving to nonexistent folder -> 404
    assert client.patch(f"/api/v1/files/{file_id}", json={"folder_id": 999999}).status_code == 404

    # Deleting root_b while file inside child_a is referenced -> 409 FILE_IN_USE
    r_del_in_use = client.delete(f"/api/v1/file-folders/{root_b['id']}")
    assert r_del_in_use.status_code == 409
    assert r_del_in_use.json()["error"]["code"] == "FILE_IN_USE"

    # Unlink attachment, then delete root_b -> moves root_b, child_a, and file to trash
    assert client.delete(f"/api/v1/attachments/{up['id']}").status_code == 204
    assert client.delete(f"/api/v1/file-folders/{root_b['id']}").status_code == 204
    assert stored_path.exists()

    assert [f["id"] for f in client.get("/api/v1/file-folders").json()] == [root_a["id"]]
    assert client.get("/api/v1/files").json() == []

    trashed_folders = client.get("/api/v1/file-folders/trash").json()
    assert {f["id"] for f in trashed_folders} == {root_b["id"], child_a["id"]}
    trashed_files = client.get("/api/v1/files/trash").json()
    assert [f["id"] for f in trashed_files] == [file_id]

    # Restoring file while its folder is trashed promotes file to root
    r_restore_file = client.post(f"/api/v1/files/{file_id}/restore")
    assert r_restore_file.status_code == 200
    assert r_restore_file.json()["folder_id"] is None

    # Restore root_b -> restores root_b and child_a
    r_restore_folder = client.post(f"/api/v1/file-folders/{root_b['id']}/restore")
    assert r_restore_folder.status_code == 200
    assert {f["id"] for f in client.get("/api/v1/file-folders").json()} == {
        root_a["id"],
        root_b["id"],
        child_a["id"],
    }

    # Move file back into child_a, delete root_b, then purge via /files/trash/purge
    r_move_back = client.patch(f"/api/v1/files/{file_id}", json={"folder_id": child_a["id"]})
    assert r_move_back.status_code == 200
    assert client.delete(f"/api/v1/file-folders/{root_b['id']}").status_code == 204
    r_purge = client.post(
        "/api/v1/files/trash/purge",
        json={"file_ids": [], "folder_ids": [root_b["id"]]},
    )
    assert r_purge.status_code == 200
    assert r_purge.json()["deleted_folders"] >= 1
    assert r_purge.json()["deleted_count"] == 1
    assert not stored_path.exists()
    assert client.get("/api/v1/file-folders/trash").json() == []
    assert client.get("/api/v1/files/trash").json() == []


def test_file_folders_preserved_across_backup_roundtrip(client: TestClient) -> None:
    _, w1, _ = _setup_two_work_items(client)
    parent = client.post("/api/v1/file-folders", json={"name": "資料"}).json()
    child = client.post(
        "/api/v1/file-folders", json={"name": "仕様書", "parent_id": parent["id"]}
    ).json()
    up = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("spec.md", b"# Spec", "text/markdown")},
        data={"description": "Spec doc"},
    ).json()
    assert (
        client.patch(f"/api/v1/files/{up['file_id']}", json={"folder_id": child["id"]}).status_code
        == 200
    )

    exported = client.get("/api/v1/export", params={"format": "json"})
    assert exported.status_code == 200
    bundle = exported.json()
    assert bundle["manifest"]["format_version"] == "2.4"
    assert bundle["manifest"]["counts"]["file_folders"] == 2
    assert len(bundle["data"]["file_folders"]) == 2
    assert bundle["data"]["stored_files"][0]["folder_id"] == child["id"]

    r_imp = client.post(
        "/api/v1/import",
        params={"mode": "replace"},
        files={"file": ("backup.json", exported.content, "application/json")},
    )
    assert r_imp.status_code == 200
    restored_folders = client.get("/api/v1/file-folders").json()
    assert {f["name"] for f in restored_folders} == {"資料", "仕様書"}
    restored_files = client.get("/api/v1/files").json()
    assert len(restored_files) == 1
    assert restored_files[0]["folder_id"] is not None
    detail = client.get(f"/api/v1/files/{restored_files[0]['id']}").json()
    assert [a["name"] for a in detail["ancestors"]] == ["資料", "仕様書"]


def test_list_files_unassigned_only_filter(client: TestClient) -> None:
    _, w1, _ = _setup_two_work_items(client)
    folder = client.post("/api/v1/file-folders", json={"name": "分類済み"}).json()

    up_assigned = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("assigned.txt", b"assigned content", "text/plain")},
        data={"description": "folder assigned"},
    ).json()
    up_unassigned = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("unassigned.txt", b"unassigned content", "text/plain")},
        data={"description": "folder unassigned"},
    ).json()

    assert (
        client.patch(
            f"/api/v1/files/{up_assigned['file_id']}", json={"folder_id": folder["id"]}
        ).status_code
        == 200
    )

    all_files = client.get("/api/v1/files").json()
    assert {f["id"] for f in all_files} == {up_assigned["file_id"], up_unassigned["file_id"]}

    unassigned_files = client.get("/api/v1/files", params={"unassigned_only": True}).json()
    assert [f["id"] for f in unassigned_files] == [up_unassigned["file_id"]]
    assert unassigned_files[0]["folder_id"] is None

    # Combined with orphans_only
    assert client.delete(f"/api/v1/attachments/{up_unassigned['id']}").status_code == 204
    orphan_unassigned = client.get(
        "/api/v1/files", params={"orphans_only": True, "unassigned_only": True}
    ).json()
    assert [f["id"] for f in orphan_unassigned] == [up_unassigned["file_id"]]

    # Assigned orphan is excluded when unassigned_only=True
    assert client.delete(f"/api/v1/attachments/{up_assigned['id']}").status_code == 204
    orphan_all = client.get("/api/v1/files", params={"orphans_only": True}).json()
    assert {f["id"] for f in orphan_all} == {up_assigned["file_id"], up_unassigned["file_id"]}
    orphan_unassigned_after = client.get(
        "/api/v1/files", params={"orphans_only": True, "unassigned_only": True}
    ).json()
    assert [f["id"] for f in orphan_unassigned_after] == [up_unassigned["file_id"]]


def test_direct_file_upload_with_folder_description_and_dedup(
    client: TestClient, test_settings: Settings
) -> None:
    folder = client.post("/api/v1/file-folders", json={"name": "アップロード先"}).json()
    payload = b"direct upload binary payload"
    expected_hash = hashlib.sha256(payload).hexdigest()

    # Upload with folder and description -> 201
    r1 = client.post(
        "/api/v1/files",
        files={"file": ("manual.pdf", payload, "application/pdf")},
        data={"description": "運用マニュアル", "folder_id": str(folder["id"])},
    )
    assert r1.status_code == 201
    body1 = r1.json()
    assert body1["original_filename"] == "manual.pdf"
    assert body1["description"] == "運用マニュアル"
    assert body1["folder_id"] == folder["id"]
    assert body1["sha256_hash"] == expected_hash
    assert body1["reference_count"] == 0
    assert body1["deduplicated"] is False
    assert [a["id"] for a in body1["ancestors"]] == [folder["id"]]

    # Upload same content again -> deduplicated=True
    r_dup = client.post(
        "/api/v1/files",
        files={"file": ("manual_copy.pdf", payload, "application/pdf")},
        data={"description": "別名コピー"},
    )
    assert r_dup.status_code == 201
    assert r_dup.json()["id"] == body1["id"]
    assert r_dup.json()["deduplicated"] is True

    # Upload to root (without folder_id) -> folder_id is None
    r_root = client.post(
        "/api/v1/files",
        files={"file": ("readme.txt", b"root file", "text/plain")},
        data={"description": ""},
    )
    assert r_root.status_code == 201
    assert r_root.json()["folder_id"] is None
    assert r_root.json()["deduplicated"] is False

    # Nonexistent folder -> 404
    r_404 = client.post(
        "/api/v1/files",
        files={"file": ("err.txt", b"err", "text/plain")},
        data={"folder_id": "999999"},
    )
    assert r_404.status_code == 404
    assert r_404.json()["error"]["code"] == "FILE_FOLDER_NOT_FOUND"

    # Oversized file -> 413
    oversized = b"z" * (test_settings.max_upload_size_bytes + 1)
    r_big = client.post(
        "/api/v1/files",
        files={"file": ("too_big.bin", oversized, "application/octet-stream")},
    )
    assert r_big.status_code == 413
    assert r_big.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_task_and_work_item_attachments_ordered_by_uploaded_desc(client: TestClient) -> None:
    t1, w1, _ = _setup_two_work_items(client)

    t_att1 = client.post(
        f"/api/v1/tasks/{t1}/attachments",
        files={"file": ("first_task.txt", b"task-1", "text/plain")},
    ).json()
    t_att2 = client.post(
        f"/api/v1/tasks/{t1}/attachments",
        files={"file": ("second_task.txt", b"task-2", "text/plain")},
    ).json()

    task_detail = client.get(f"/api/v1/tasks/{t1}").json()
    assert [a["id"] for a in task_detail["attachments"]] == [t_att2["id"], t_att1["id"]]

    w_att1 = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("first_wi.txt", b"wi-1", "text/plain")},
    ).json()
    w_att2 = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("second_wi.txt", b"wi-2", "text/plain")},
    ).json()

    wi_detail = client.get(f"/api/v1/work-items/{w1}").json()
    assert [a["id"] for a in wi_detail["attachments"]] == [w_att2["id"], w_att1["id"]]
