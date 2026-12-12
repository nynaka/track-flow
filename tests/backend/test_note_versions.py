from fastapi.testclient import TestClient


def test_note_version_snapshot_on_update_and_restore(client: TestClient) -> None:
    folder = client.post("/api/v1/note-folders", json={"name": "Specs"}).json()
    note = client.post(
        "/api/v1/notes",
        json={"title": "設計メモ v0", "content": "line 1\nline 2"},
    ).json()
    note_id = note["id"]
    assert note["version_count"] == 0
    assert client.get(f"/api/v1/notes/{note_id}/versions").json() == []

    # Folder-only move does not create a version snapshot
    moved = client.patch(f"/api/v1/notes/{note_id}", json={"folder_id": folder["id"]}).json()
    assert moved["version_count"] == 0

    # First content/title update -> snapshots original as v1
    u1 = client.patch(
        f"/api/v1/notes/{note_id}",
        json={"title": "設計メモ v1", "content": "line 1\nline 2 modified\nline 3"},
    ).json()
    assert u1["title"] == "設計メモ v1"
    assert u1["version_count"] == 1

    # Second update -> snapshots u1 as v2
    u2 = client.patch(
        f"/api/v1/notes/{note_id}",
        json={"content": "line 1\nline 3\nline 4"},
    ).json()
    assert u2["version_count"] == 2

    versions = client.get(f"/api/v1/notes/{note_id}/versions").json()
    assert [v["version_number"] for v in versions] == [2, 1]
    assert versions[0]["title"] == "設計メモ v1"
    assert versions[0]["content"] == "line 1\nline 2 modified\nline 3"
    assert versions[1]["title"] == "設計メモ v0"
    assert versions[1]["content"] == "line 1\nline 2"

    # Restore v1 -> current content is saved as v3, note becomes v1 content
    v1_id = versions[1]["id"]
    restored = client.post(f"/api/v1/notes/{note_id}/versions/{v1_id}/restore")
    assert restored.status_code == 200
    restored_data = restored.json()
    assert restored_data["title"] == "設計メモ v0"
    assert restored_data["content"] == "line 1\nline 2"
    assert restored_data["version_count"] == 3

    versions_after = client.get(f"/api/v1/notes/{note_id}/versions").json()
    assert [v["version_number"] for v in versions_after] == [3, 2, 1]
    assert versions_after[0]["title"] == "設計メモ v1"
    assert versions_after[0]["content"] == "line 1\nline 3\nline 4"

    # Non-existent version -> 404
    assert client.post(f"/api/v1/notes/{note_id}/versions/999999/restore").status_code == 404


def test_note_versions_preserved_across_backup_roundtrip(client: TestClient) -> None:
    note = client.post("/api/v1/notes", json={"title": "Original", "content": "A"}).json()
    client.patch(f"/api/v1/notes/{note['id']}", json={"title": "Updated", "content": "B"})

    exported = client.get("/api/v1/export", params={"format": "json"})
    assert exported.status_code == 200
    bundle = exported.json()
    assert bundle["manifest"]["format_version"] == "2.6"
    assert len(bundle["data"]["note_versions"]) == 1
    assert bundle["data"]["note_versions"][0]["title"] == "Original"

    r_imp = client.post(
        "/api/v1/import",
        params={"mode": "replace"},
        files={"file": ("backup.json", exported.content, "application/json")},
    )
    assert r_imp.status_code == 200
    tree = client.get("/api/v1/notes/tree").json()
    new_note_id = tree["notes"][0]["id"]
    versions = client.get(f"/api/v1/notes/{new_note_id}/versions").json()
    assert len(versions) == 1
    assert versions[0]["title"] == "Original"
    assert versions[0]["content"] == "A"
