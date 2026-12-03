import io
import json
import zipfile

from fastapi.testclient import TestClient


def _seed_sample_data(client: TestClient) -> dict:
    p = client.post(
        "/api/v1/tasks",
        json={
            "title": "Parent Task",
            "description": "Root",
            "status": "in_progress",
            "priority": "highest",
        },
    ).json()
    c = client.post(
        "/api/v1/tasks",
        json={
            "title": "Child Task",
            "parent_id": p["id"],
            "description": "Sub",
            "status": "on_hold",
            "priority": "low",
        },
    ).json()
    wi = client.post(
        f"/api/v1/tasks/{c['id']}/work-items",
        json={
            "title": "Design Spec",
            "planned_start_date": "2026-07-01",
            "planned_end_date": "2026-07-10",
            "priority": "high",
            "progress": 65,
        },
    ).json()
    client.post(f"/api/v1/tasks/{p['id']}/comments", json={"body": "Parent comment"})
    client.post(f"/api/v1/work-items/{wi['id']}/comments", json={"body": "WI comment"})
    att = client.post(
        f"/api/v1/work-items/{wi['id']}/attachments",
        files={"file": ("arch.txt", b"architecture content", "text/plain")},
        data={"description": "Architecture notes"},
    ).json()
    task_att = client.post(
        f"/api/v1/tasks/{p['id']}/attachments",
        files={"file": ("task_spec.txt", b"task specification content", "text/plain")},
        data={"description": "Task spec"},
    ).json()
    nf = client.post("/api/v1/note-folders", json={"name": "Memo Folder"}).json()
    note = client.post(
        "/api/v1/notes",
        json={"title": "Design Memo", "folder_id": nf["id"], "content": "# Memo\nhello"},
    ).json()
    return {
        "parent": p,
        "child": c,
        "work_item": wi,
        "attachment": att,
        "task_attachment": task_att,
        "note_folder": nf,
        "note": note,
    }


def test_export_zip_and_json_roundtrip_merge_and_replace(client: TestClient) -> None:
    seeded = _seed_sample_data(client)

    # Export JSON
    r_json = client.get("/api/v1/export", params={"format": "json"})
    assert r_json.status_code == 200
    payload_json = r_json.json()
    assert payload_json["manifest"]["format_version"] == "1.8"
    assert payload_json["manifest"]["counts"]["tasks"] == 2
    assert payload_json["manifest"]["counts"]["task_attachments"] == 1
    assert payload_json["manifest"]["counts"]["note_folders"] == 1
    assert payload_json["manifest"]["counts"]["notes"] == 1
    assert {t["title"]: t["status"] for t in payload_json["data"]["tasks"]} == {
        "Parent Task": "in_progress",
        "Child Task": "on_hold",
    }
    assert {t["title"]: t["priority"] for t in payload_json["data"]["tasks"]} == {
        "Parent Task": "highest",
        "Child Task": "low",
    }
    assert {t["title"]: t["archive_state"] for t in payload_json["data"]["tasks"]} == {
        "Parent Task": "active",
        "Child Task": "active",
    }
    assert payload_json["data"]["work_items"][0]["priority"] == "high"
    assert payload_json["data"]["work_items"][0]["progress"] == 65

    # Export ZIP
    r_zip = client.get("/api/v1/export", params={"format": "zip"})
    assert r_zip.status_code == 200
    assert "application/zip" in r_zip.headers["content-type"]
    zip_bytes = r_zip.content

    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        names = set(zf.namelist())
        assert "manifest.json" in names
        assert "data.json" in names
        assert f"files/{seeded['attachment']['sha256_hash']}" in names
        assert f"files/{seeded['task_attachment']['sha256_hash']}" in names

    # Validate (Dry-Run) against current DB (which already has the same file hashes)
    r_val = client.post(
        "/api/v1/import/validate",
        files={"file": ("export.zip", zip_bytes, "application/zip")},
    )
    assert r_val.status_code == 200
    val = r_val.json()
    assert val["valid"] is True
    assert val["counts"]["tasks"] == 2
    assert val["counts"]["task_attachments"] == 1
    assert val["duplicate_files_count"] == 2

    # Import in MERGE mode -> doubles tasks, preserves hierarchy, reuses existing stored_files
    r_merge = client.post(
        "/api/v1/import",
        params={"mode": "merge"},
        files={"file": ("export.zip", zip_bytes, "application/zip")},
    )
    assert r_merge.status_code == 200
    assert r_merge.json()["imported_counts"]["tasks"] == 2
    assert r_merge.json()["imported_counts"]["task_attachments"] == 1

    tasks_after_merge = client.get("/api/v1/tasks").json()
    assert len(tasks_after_merge) == 4
    files_after_merge = client.get("/api/v1/files").json()
    assert len(files_after_merge) == 2
    assert all(f["reference_count"] == 2 for f in files_after_merge)

    # Import in REPLACE mode -> restores exact 2 tasks & 2 files downloadable
    r_replace = client.post(
        "/api/v1/import",
        params={"mode": "replace"},
        files={"file": ("export.zip", zip_bytes, "application/zip")},
    )
    assert r_replace.status_code == 200
    tasks_after_replace = client.get("/api/v1/tasks").json()
    assert len(tasks_after_replace) == 2
    assert {t["title"]: t["status"] for t in tasks_after_replace} == {
        "Parent Task": "in_progress",
        "Child Task": "on_hold",
    }
    assert {t["title"]: t["priority"] for t in tasks_after_replace} == {
        "Parent Task": "highest",
        "Child Task": "low",
    }
    child_after_replace = next(t for t in tasks_after_replace if t["title"] == "Child Task")
    child_detail = client.get(f"/api/v1/tasks/{child_after_replace['id']}").json()
    assert child_detail["work_items"][0]["priority"] == "high"
    assert child_detail["work_items"][0]["progress"] == 65
    parent_after_replace = next(t for t in tasks_after_replace if t["title"] == "Parent Task")
    parent_detail = client.get(f"/api/v1/tasks/{parent_after_replace['id']}").json()
    assert len(parent_detail["attachments"]) == 1
    assert parent_detail["attachments"][0]["display_filename"] == "task_spec.txt"

    files_after_replace = client.get("/api/v1/files").json()
    assert len(files_after_replace) == 2
    arch_file = next(f for f in files_after_replace if f["original_filename"] == "arch.txt")
    assert arch_file["description"] == "Architecture notes"
    dl = client.get(f"/api/v1/files/{arch_file['id']}/download")
    assert dl.status_code == 200
    assert dl.content == b"architecture content"
    tree_after_replace = client.get("/api/v1/notes/tree").json()
    assert len(tree_after_replace["folders"]) == 1
    assert len(tree_after_replace["notes"]) == 1
    assert tree_after_replace["notes"][0]["title"] == "Design Memo"


def test_import_rejects_tampered_hash_path_traversal_and_cycles(client: TestClient) -> None:
    seeded = _seed_sample_data(client)
    zip_bytes = client.get("/api/v1/export", params={"format": "zip"}).content

    # 1. Tampered file hash
    tampered_buf = io.BytesIO()
    with (
        zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zin,
        zipfile.ZipFile(tampered_buf, "w") as zout,
    ):
        for item in zin.infolist():
            content = zin.read(item.filename)
            if item.filename.startswith("files/"):
                content = b"TAMPERED BYTES"
            zout.writestr(item.filename, content)

    r_tamper = client.post(
        "/api/v1/import",
        params={"mode": "merge"},
        files={"file": ("tampered.zip", tampered_buf.getvalue(), "application/zip")},
    )
    assert r_tamper.status_code == 400
    # Ensure DB was not modified
    assert len(client.get("/api/v1/tasks").json()) == 2

    # 2. Path traversal entry
    traversal_buf = io.BytesIO()
    with zipfile.ZipFile(traversal_buf, "w") as zout:
        zout.writestr("../evil.txt", b"bad")
    r_trav = client.post(
        "/api/v1/import/validate",
        files={"file": ("evil.zip", traversal_buf.getvalue(), "application/zip")},
    )
    assert r_trav.status_code == 400

    # 3. Circular reference in JSON import
    bad_json = {
        "manifest": {"format_version": "1.0", "app": "track-flow", "includes_files": False},
        "data": {
            "tasks": [
                {"id": 1, "parent_id": 2, "title": "A", "description": ""},
                {"id": 2, "parent_id": 1, "title": "B", "description": ""},
            ],
            "work_items": [],
            "task_comments": [],
            "work_item_comments": [],
            "stored_files": [],
            "work_item_attachments": [],
        },
    }
    r_cycle = client.post(
        "/api/v1/import",
        params={"mode": "merge"},
        files={
            "file": (
                "cycle.json",
                json.dumps(bad_json).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert r_cycle.status_code == 400
    assert seeded["parent"]["id"] is not None


def test_import_legacy_v1_0_without_status_defaults_to_in_progress(client: TestClient) -> None:
    legacy_json = {
        "manifest": {"format_version": "1.0", "app": "track-flow", "includes_files": False},
        "data": {
            "tasks": [
                {"id": 10, "parent_id": None, "title": "Legacy Task", "description": "v1.0"},
            ],
            "work_items": [],
            "task_comments": [],
            "work_item_comments": [],
            "stored_files": [],
            "work_item_attachments": [],
        },
    }
    r_imp = client.post(
        "/api/v1/import",
        params={"mode": "replace"},
        files={
            "file": (
                "legacy.json",
                json.dumps(legacy_json).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert r_imp.status_code == 200
    tasks = client.get("/api/v1/tasks").json()
    assert len(tasks) == 1
    assert tasks[0]["title"] == "Legacy Task"
    assert tasks[0]["status"] == "in_progress"
    assert tasks[0]["priority"] == "normal"
