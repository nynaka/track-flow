from urllib.parse import unquote

from fastapi.testclient import TestClient


def test_note_folders_hierarchy_rename_move_and_recursive_delete(client: TestClient) -> None:
    # Create root folder and root note (no virtual '/' root node)
    r_root_folder = client.post("/api/v1/note-folders", json={"name": "Engineering"})
    assert r_root_folder.status_code == 201
    root_folder = r_root_folder.json()
    assert root_folder["parent_id"] is None
    assert root_folder["name"] == "Engineering"

    r_root_note = client.post(
        "/api/v1/notes",
        json={"title": "Quick Memo", "content": "# Quick\n- item 1"},
    )
    assert r_root_note.status_code == 201
    root_note = r_root_note.json()
    assert root_note["folder_id"] is None
    assert root_note["title"] == "Quick Memo"

    # Create nested child & grandchild folders
    child_folder = client.post(
        "/api/v1/note-folders",
        json={"name": "Backend", "parent_id": root_folder["id"]},
    ).json()
    grandchild_folder = client.post(
        "/api/v1/note-folders",
        json={"name": "SQLite", "parent_id": child_folder["id"]},
    ).json()

    # Create notes inside child & grandchild folders
    child_note = client.post(
        "/api/v1/notes",
        json={
            "title": "API Notes",
            "folder_id": child_folder["id"],
            "content": "```mermaid\ngraph TD\n  A-->B\n```",
        },
    ).json()
    grandchild_note = client.post(
        "/api/v1/notes",
        json={
            "title": "WAL Mode",
            "folder_id": grandchild_folder["id"],
            "content": "PRAGMA journal_mode = WAL;",
        },
    ).json()

    # Rename folder
    r_rename = client.patch(
        f"/api/v1/note-folders/{child_folder['id']}",
        json={"name": "Backend Services"},
    )
    assert r_rename.status_code == 200
    assert r_rename.json()["name"] == "Backend Services"

    # Circular reference checks: self parent & moving root into grandchild
    r_self = client.patch(
        f"/api/v1/note-folders/{root_folder['id']}",
        json={"parent_id": root_folder["id"]},
    )
    assert r_self.status_code == 400
    assert r_self.json()["error"]["code"] == "CIRCULAR_REFERENCE"

    r_cycle = client.patch(
        f"/api/v1/note-folders/{root_folder['id']}",
        json={"parent_id": grandchild_folder["id"]},
    )
    assert r_cycle.status_code == 400
    assert r_cycle.json()["error"]["code"] == "CIRCULAR_REFERENCE"

    # Tree endpoint returns all folders and note summaries
    tree = client.get("/api/v1/notes/tree").json()
    assert len(tree["folders"]) == 3
    assert len(tree["notes"]) == 3

    # Note detail includes content and folder ancestors
    detail = client.get(f"/api/v1/notes/{grandchild_note['id']}").json()
    assert detail["title"] == "WAL Mode"
    assert detail["content"] == "PRAGMA journal_mode = WAL;"
    assert [a["name"] for a in detail["ancestors"]] == [
        "Engineering",
        "Backend Services",
        "SQLite",
    ]

    # Deleting root_folder recursively deletes descendants, leaving root_note intact
    r_del = client.delete(f"/api/v1/note-folders/{root_folder['id']}")
    assert r_del.status_code == 204

    tree_after = client.get("/api/v1/notes/tree").json()
    assert tree_after["folders"] == []
    assert [n["id"] for n in tree_after["notes"]] == [root_note["id"]]
    assert client.get(f"/api/v1/notes/{child_note['id']}").status_code == 404
    assert client.get(f"/api/v1/notes/{grandchild_note['id']}").status_code == 404


def test_note_edit_delete_and_markdown_download(client: TestClient) -> None:
    folder = client.post("/api/v1/note-folders", json={"name": "Docs"}).json()
    note = client.post(
        "/api/v1/notes",
        json={
            "title": "アーキテクチャ/設計:メモ?",
            "folder_id": folder["id"],
            "content": "# 概要\n\n```mermaid\nsequenceDiagram\n  User->>API: GET /notes\n```\n",
        },
    ).json()

    # Edit title, content, and move to root
    r_upd = client.patch(
        f"/api/v1/notes/{note['id']}",
        json={
            "title": "アーキテクチャ/設計:更新",
            "folder_id": None,
            "content": "# 更新済み\n\n> [!NOTE]\n> GitHub Alerts\n",
        },
    )
    assert r_upd.status_code == 200
    updated = r_upd.json()
    assert updated["title"] == "アーキテクチャ/設計:更新"
    assert updated["folder_id"] is None
    assert updated["ancestors"] == []

    # Download markdown file
    r_dl = client.get(f"/api/v1/notes/{note['id']}/download")
    assert r_dl.status_code == 200
    assert "text/markdown" in r_dl.headers["content-type"]
    cd = r_dl.headers["content-disposition"]
    assert "attachment" in cd
    assert ".md" in unquote(cd)
    assert "/" not in unquote(cd).split("''")[-1]
    assert r_dl.text == "# 更新済み\n\n> [!NOTE]\n> GitHub Alerts\n"

    # Delete individual note
    r_del = client.delete(f"/api/v1/notes/{note['id']}")
    assert r_del.status_code == 204
    assert client.get(f"/api/v1/notes/{note['id']}").status_code == 404


def test_note_favorite_create_toggle_and_no_extra_version(client: TestClient) -> None:
    r_default = client.post("/api/v1/notes", json={"title": "Normal Note", "content": "body"})
    assert r_default.status_code == 201
    normal = r_default.json()
    assert normal["is_favorite"] is False

    r_fav = client.post(
        "/api/v1/notes",
        json={"title": "Favorite Note", "content": "star", "is_favorite": True},
    )
    assert r_fav.status_code == 201
    fav = r_fav.json()
    assert fav["is_favorite"] is True

    # Toggle normal note to favorite -> should NOT create a version snapshot
    r_toggle_on = client.patch(f"/api/v1/notes/{normal['id']}", json={"is_favorite": True})
    assert r_toggle_on.status_code == 200
    assert r_toggle_on.json()["is_favorite"] is True
    assert r_toggle_on.json()["version_count"] == 0

    # Tree returns is_favorite on summaries
    tree = client.get("/api/v1/notes/tree").json()
    by_id = {n["id"]: n["is_favorite"] for n in tree["notes"]}
    assert by_id[normal["id"]] is True
    assert by_id[fav["id"]] is True

    # Toggle off
    r_toggle_off = client.patch(f"/api/v1/notes/{fav['id']}", json={"is_favorite": False})
    assert r_toggle_off.status_code == 200
    assert r_toggle_off.json()["is_favorite"] is False
