from datetime import UTC, datetime, timedelta

from app.models.comment import TaskComment, WorkItemComment
from app.models.note import Note
from app.models.task import Task
from app.models.work_item import WorkItem
from fastapi.testclient import TestClient
from sqlalchemy import update
from sqlalchemy.orm import Session


def test_search_across_all_text_sources_and_links(client: TestClient) -> None:
    # Task
    task_res = client.post(
        "/api/v1/tasks",
        json={
            "title": "認証基盤リファクタ",
            "description": "OAuth2 フローの設計概要をまとめたタスクです。",
            "status": "in_progress",
        },
    )
    assert task_res.status_code == 201
    task = task_res.json()

    # Work item
    wi_res = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={
            "title": "トークン検証実装",
            "description": "JWT の署名検証ロジックを実装する。",
        },
    )
    assert wi_res.status_code == 201
    wi = wi_res.json()

    # Task comment
    tc_res = client.post(
        f"/api/v1/tasks/{task['id']}/comments",
        json={"body": "レビュー結果: OAuth2 のリフレッシュトークン有効期限を確認。"},
    )
    assert tc_res.status_code == 201

    # Work item comment
    wic_res = client.post(
        f"/api/v1/work-items/{wi['id']}/comments",
        json={"body": "OAuth2 用の公開鍵キャッシュを追加しました。"},
    )
    assert wic_res.status_code == 201

    # Task attachment with description
    ta_res = client.post(
        f"/api/v1/tasks/{task['id']}/attachments",
        files={"file": ("oauth_spec.pdf", b"spec-bytes", "application/pdf")},
        data={"description": "OAuth2 シーケンス図の簡単な説明"},
    )
    assert ta_res.status_code == 201

    # Work item attachment with description
    wia_res = client.post(
        f"/api/v1/work-items/{wi['id']}/attachments",
        files={"file": ("jwt_trace.log", b"log-bytes", "text/plain")},
        data={"description": "OAuth2 検証時のデバッグログ"},
    )
    assert wia_res.status_code == 201

    # Update stored file description independently (e.g. from FilesPage)
    sf_res = client.patch(
        f"/api/v1/files/{ta_res.json()['file_id']}",
        json={"description": "OAuth2 運用ガイドライン（ファイル管理側説明）"},
    )
    assert sf_res.status_code == 200

    # Note
    note_res = client.post(
        "/api/v1/notes",
        json={
            "title": "OAuth2 メモ",
            "content": "認可コードフローの注意点を記載したノート。",
        },
    )
    assert note_res.status_code == 201
    note = note_res.json()

    # Search for "oauth2" (case-insensitive)
    res = client.get("/api/v1/search", params={"q": "oauth2"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["query"] == "oauth2"

    by_type = {item["entity_type"]: item for item in body["items"]}
    assert set(by_type.keys()) == {
        "task",
        "task_comment",
        "work_item_comment",
        "task_attachment",
        "work_item_attachment",
        "stored_file",
        "note",
    }

    assert by_type["task"]["link"] == f"/tasks/{task['id']}"
    assert by_type["task_comment"]["link"] == f"/tasks/{task['id']}"
    assert by_type["work_item_comment"]["link"] == f"/tasks/{task['id']}?workItemId={wi['id']}"
    assert by_type["task_attachment"]["link"] == f"/tasks/{task['id']}"
    assert by_type["work_item_attachment"]["link"] == f"/tasks/{task['id']}?workItemId={wi['id']}"
    assert by_type["stored_file"]["link"] == "/files"
    assert by_type["note"]["link"] == f"/notes?noteId={note['id']}"

    # Search for work item description
    wi_search = client.get("/api/v1/search", params={"q": "JWT 署名検証"})
    assert wi_search.status_code == 200
    wi_items = wi_search.json()["items"]
    assert len(wi_items) == 1
    assert wi_items[0]["entity_type"] == "work_item"
    assert wi_items[0]["link"] == f"/tasks/{task['id']}?workItemId={wi['id']}"


def test_search_empty_query_returns_all_sorted_by_newest_timestamp(
    client: TestClient, db_session: Session
) -> None:
    t_res = client.post("/api/v1/tasks", json={"title": "古いタスク", "description": "desc1"})
    task_id = t_res.json()["id"]
    wi_res = client.post(
        f"/api/v1/tasks/{task_id}/work-items",
        json={"title": "中間の作業項目", "description": "desc2"},
    )
    wi_id = wi_res.json()["id"]
    c_res = client.post(
        f"/api/v1/tasks/{task_id}/comments",
        json={"body": "コメントテキスト"},
    )
    c_id = c_res.json()["id"]
    wic_res = client.post(
        f"/api/v1/work-items/{wi_id}/comments",
        json={"body": "作業コメントテキスト"},
    )
    wic_id = wic_res.json()["id"]
    n_res = client.post("/api/v1/notes", json={"title": "最新ノート", "content": "note body"})
    note_id = n_res.json()["id"]

    # Assign explicit distinct timestamps
    base = datetime(2026, 11, 1, 12, 0, 0, tzinfo=UTC)
    db_session.execute(update(Task).where(Task.id == task_id).values(updated_at=base))
    db_session.execute(
        update(WorkItem).where(WorkItem.id == wi_id).values(updated_at=base + timedelta(hours=1))
    )
    db_session.execute(
        update(TaskComment)
        .where(TaskComment.id == c_id)
        .values(updated_at=base + timedelta(hours=2))
    )
    db_session.execute(
        update(WorkItemComment)
        .where(WorkItemComment.id == wic_id)
        .values(updated_at=base + timedelta(hours=3))
    )
    db_session.execute(
        update(Note).where(Note.id == note_id).values(updated_at=base + timedelta(hours=4))
    )
    db_session.commit()

    # Empty query returns newest first
    res = client.get("/api/v1/search", params={"q": ""})
    assert res.status_code == 200, res.text
    items = res.json()["items"]
    assert [item["entity_type"] for item in items] == [
        "note",
        "work_item_comment",
        "task_comment",
        "work_item",
        "task",
    ]

    # Filter by types
    filtered = client.get(
        "/api/v1/search",
        params={"q": "", "types": ["task", "note"]},
    )
    assert filtered.status_code == 200
    assert [item["entity_type"] for item in filtered.json()["items"]] == ["note", "task"]
