import hashlib
from datetime import UTC, datetime, timedelta

from app.core.config import Settings
from app.models.file import StoredFile
from app.models.note import Note, NoteFolder
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session


def test_note_trash_restore_permanent_delete_and_search_exclusion(client: TestClient) -> None:
    folder = client.post("/api/v1/note-folders", json={"name": "Design"}).json()
    child_folder = client.post(
        "/api/v1/note-folders", json={"name": "DB", "parent_id": folder["id"]}
    ).json()
    n1 = client.post(
        "/api/v1/notes",
        json={"title": "Schema Memo", "folder_id": folder["id"], "content": "secret_trash_keyword"},
    ).json()
    n2 = client.post(
        "/api/v1/notes",
        json={"title": "Index Memo", "folder_id": child_folder["id"], "content": "btree index"},
    ).json()

    # Soft delete folder -> folder, child_folder, n1, n2 move to trash
    assert client.delete(f"/api/v1/note-folders/{folder['id']}").status_code == 204
    tree = client.get("/api/v1/notes/tree").json()
    assert tree["folders"] == []
    assert tree["notes"] == []

    # Trashed notes are excluded from global search
    search_res = client.get("/api/v1/search", params={"q": "secret_trash_keyword"}).json()
    assert search_res["total"] == 0

    # Trash listing contains both folders and both notes
    trash = client.get("/api/v1/notes/trash").json()
    assert {f["id"] for f in trash["folders"]} == {folder["id"], child_folder["id"]}
    assert {n["id"] for n in trash["notes"]} == {n1["id"], n2["id"]}
    assert all(n["deleted_at"] is not None and n["expires_at"] is not None for n in trash["notes"])

    # Restoring a note under a trashed parent folder promotes it to root (folder_id=None)
    r_restore_n1 = client.post(f"/api/v1/notes/{n1['id']}/restore")
    assert r_restore_n1.status_code == 200
    assert r_restore_n1.json()["folder_id"] is None

    # Now searchable again
    search_after = client.get("/api/v1/search", params={"q": "secret_trash_keyword"}).json()
    assert search_after["total"] == 1

    # Restore folder -> restores folder, child_folder, and n2
    r_restore_folder = client.post(f"/api/v1/note-folders/{folder['id']}/restore")
    assert r_restore_folder.status_code == 200
    tree_restored = client.get("/api/v1/notes/tree").json()
    assert {f["id"] for f in tree_restored["folders"]} == {folder["id"], child_folder["id"]}
    assert {n["id"] for n in tree_restored["notes"]} == {n1["id"], n2["id"]}

    # Delete n1 & child_folder again, then permanently purge selected items
    assert client.delete(f"/api/v1/notes/{n1['id']}").status_code == 204
    assert client.delete(f"/api/v1/note-folders/{child_folder['id']}").status_code == 204
    r_purge = client.post(
        "/api/v1/notes/trash/purge",
        json={"note_ids": [n1["id"]], "folder_ids": [child_folder["id"]]},
    )
    assert r_purge.status_code == 200
    assert r_purge.json()["deleted_notes"] >= 1
    assert r_purge.json()["deleted_folders"] == 1

    trash_after = client.get("/api/v1/notes/trash").json()
    assert trash_after["folders"] == []
    assert trash_after["notes"] == []


def test_note_trash_auto_purges_items_older_than_90_days(
    client: TestClient, db_session: Session
) -> None:
    old_note = client.post("/api/v1/notes", json={"title": "Old Note", "content": "old"}).json()
    recent_note = client.post(
        "/api/v1/notes", json={"title": "Recent Note", "content": "recent"}
    ).json()
    old_folder = client.post("/api/v1/note-folders", json={"name": "Old Folder"}).json()

    assert client.delete(f"/api/v1/notes/{old_note['id']}").status_code == 204
    assert client.delete(f"/api/v1/notes/{recent_note['id']}").status_code == 204
    assert client.delete(f"/api/v1/note-folders/{old_folder['id']}").status_code == 204

    now = datetime.now(UTC)
    db_old_note = db_session.get(Note, old_note["id"])
    db_recent_note = db_session.get(Note, recent_note["id"])
    db_old_folder = db_session.get(NoteFolder, old_folder["id"])
    assert db_old_note and db_recent_note and db_old_folder
    db_old_note.deleted_at = now - timedelta(days=91)
    db_recent_note.deleted_at = now - timedelta(days=89)
    db_old_folder.deleted_at = now - timedelta(days=95)
    db_session.commit()

    trash = client.get("/api/v1/notes/trash").json()
    assert [n["id"] for n in trash["notes"]] == [recent_note["id"]]
    assert trash["folders"] == []

    # Permanently deleted from DB
    db_session.expire_all()
    assert db_session.get(Note, old_note["id"]) is None
    assert db_session.get(NoteFolder, old_folder["id"]) is None
    assert db_session.get(Note, recent_note["id"]) is not None


def test_file_trash_restore_reupload_permanent_delete_and_auto_purge(
    client: TestClient, db_session: Session, test_settings: Settings
) -> None:
    t1 = client.post("/api/v1/tasks", json={"title": "Task A"}).json()["id"]
    w1 = client.post(f"/api/v1/tasks/{t1}/work-items", json={"title": "WI A"}).json()["id"]

    payload1 = b"trashable file payload one"
    payload2 = b"expired file payload two"
    hash1 = hashlib.sha256(payload1).hexdigest()
    hash2 = hashlib.sha256(payload2).hexdigest()
    path1 = test_settings.upload_dir / hash1[:2] / hash1[2:4] / hash1
    path2 = test_settings.upload_dir / hash2[:2] / hash2[2:4] / hash2

    up1 = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("doc1.txt", payload1, "text/plain")},
        data={"description": "unique_file_trash_kw"},
    ).json()
    up2 = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("doc2.txt", payload2, "text/plain")},
        data={"description": "second doc"},
    ).json()
    f1_id = up1["file_id"]
    f2_id = up2["file_id"]

    # Unlink both so they can be deleted normally
    assert client.delete(f"/api/v1/attachments/{up1['id']}").status_code == 204
    assert client.delete(f"/api/v1/attachments/{up2['id']}").status_code == 204

    # Normal delete moves f1 to trash; physical file remains
    assert client.delete(f"/api/v1/files/{f1_id}").status_code == 204
    assert path1.exists()
    assert client.get(f"/api/v1/files/{f1_id}").status_code == 404
    assert [f["id"] for f in client.get("/api/v1/files").json()] == [f2_id]

    # Excluded from global search while in trash
    search_res = client.get("/api/v1/search", params={"q": "unique_file_trash_kw"}).json()
    assert search_res["total"] == 0

    # Appears in file trash
    trash_files = client.get("/api/v1/files/trash").json()
    assert [f["id"] for f in trash_files] == [f1_id]

    # Re-uploading identical content while trashed automatically restores the file
    re_up = client.post(
        f"/api/v1/work-items/{w1}/attachments",
        files={"file": ("doc1_again.txt", payload1, "text/plain")},
        data={"description": "re-uploaded"},
    )
    assert re_up.status_code == 201
    assert re_up.json()["file_id"] == f1_id
    assert client.get("/api/v1/files/trash").json() == []
    assert client.get(f"/api/v1/files/{f1_id}").status_code == 200

    # Force delete f1 -> unlinks attachment and moves f1 to trash
    assert client.delete(f"/api/v1/files/{f1_id}", params={"force": True}).status_code == 204
    assert path1.exists()

    # Restore f1 from trash
    r_restore = client.post(f"/api/v1/files/{f1_id}/restore")
    assert r_restore.status_code == 200
    assert r_restore.json()["id"] == f1_id

    # Move both to trash individually
    assert client.delete(f"/api/v1/files/{f1_id}").status_code == 204
    assert client.delete(f"/api/v1/files/{f2_id}").status_code == 204
    assert path1.exists()
    assert path2.exists()

    # Age f2 past 90 days -> auto-purged on trash list
    db_f2 = db_session.get(StoredFile, f2_id)
    assert db_f2 is not None
    db_f2.deleted_at = datetime.now(UTC) - timedelta(days=91)
    db_session.commit()

    trash_after_expire = client.get("/api/v1/files/trash").json()
    assert [f["id"] for f in trash_after_expire] == [f1_id]
    assert not path2.exists()
    assert path1.exists()

    # Manual bulk permanent delete removes f1 and its physical file
    r_purge = client.post("/api/v1/files/trash/purge", json={"file_ids": [f1_id]})
    assert r_purge.status_code == 200
    assert r_purge.json()["deleted_count"] == 1
    assert not path1.exists()
    assert client.get("/api/v1/files/trash").json() == []


def test_trash_deleted_at_preserved_across_json_backup_roundtrip(client: TestClient) -> None:
    note = client.post("/api/v1/notes", json={"title": "Backup Trashed Note"}).json()
    assert client.delete(f"/api/v1/notes/{note['id']}").status_code == 204

    exported = client.get("/api/v1/export", params={"format": "json"})
    assert exported.status_code == 200
    bundle = exported.json()
    assert bundle["manifest"]["format_version"] == "2.6"
    assert len(bundle["data"]["notes"]) == 1
    assert bundle["data"]["notes"][0]["deleted_at"] is not None

    r_imp = client.post(
        "/api/v1/import",
        params={"mode": "replace"},
        files={"file": ("backup.json", exported.content, "application/json")},
    )
    assert r_imp.status_code == 200
    trash = client.get("/api/v1/notes/trash").json()
    assert len(trash["notes"]) == 1
    assert trash["notes"][0]["title"] == "Backup Trashed Note"
