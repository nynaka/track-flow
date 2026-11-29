from fastapi.testclient import TestClient


def _create_task(client: TestClient, **kwargs) -> dict:
    payload = {"title": "テストタスク", **kwargs}
    res = client.post("/api/v1/tasks", json=payload)
    assert res.status_code == 201, res.text
    return res.json()


def _create_work_item(client: TestClient, task_id: int, **kwargs) -> dict:
    payload = {"title": "作業項目", **kwargs}
    res = client.post(f"/api/v1/tasks/{task_id}/work-items", json=payload)
    assert res.status_code == 201, res.text
    return res.json()


def test_period_report_invalid_date_range_returns_400(client: TestClient) -> None:
    res = client.get(
        "/api/v1/reports/period",
        params={"date_from": "2026-04-10", "date_to": "2026-04-01"},
    )
    assert res.status_code == 400
    body = res.json()
    assert body["error"]["code"] == "INVALID_DATE_RANGE"


def test_period_report_filters_tasks_and_work_items_with_full_details(client: TestClient) -> None:
    # Task 1: work item with actual dates overlapping 2026-04-06..2026-04-12
    task1 = _create_task(
        client,
        title="API 開発タスク",
        description="タスク1のメモ本文です。",
        status="in_progress",
        priority="high",
    )
    wi_in = _create_work_item(
        client,
        task1["id"],
        title="エンドポイント実装",
        description="実装のメモ詳細です。",
        priority="highest",
        planned_start_date="2026-04-01",
        planned_end_date="2026-04-10",
        actual_start_date="2026-04-05",
        actual_end_date="2026-04-08",
    )
    # Work item outside period (actual dates in May)
    _create_work_item(
        client,
        task1["id"],
        title="別月の作業",
        description="5月の作業です。",
        actual_start_date="2026-05-01",
        actual_end_date="2026-05-03",
    )
    # Task comment, work item comment, task attachment, work item attachment
    assert (
        client.post(
            f"/api/v1/tasks/{task1['id']}/comments",
            json={"body": "タスク1のコメント"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/work-items/{wi_in['id']}/comments",
            json={"body": "作業項目のコメント"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/tasks/{task1['id']}/attachments",
            files={"file": ("task_spec.txt", b"task spec", "text/plain")},
            data={"description": "タスク仕様書"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/work-items/{wi_in['id']}/attachments",
            files={"file": ("api_design.md", b"# design", "text/markdown")},
            data={"description": "API 設計メモ"},
        ).status_code
        == 201
    )

    # Task 2: planned dates only (no actual dates), overlapping target period
    task2 = _create_task(
        client,
        title="予定のみタスク",
        description="予定ベースのタスクメモ。",
        status="new",
        priority="normal",
    )
    _create_work_item(
        client,
        task2["id"],
        title="予定作業",
        description="予定作業メモ。",
        planned_start_date="2026-04-07",
        planned_end_date="2026-04-09",
    )

    # Task 3: completely outside target period (dates in March)
    task3 = _create_task(
        client,
        title="対象外タスク",
        description="3月のタスク。",
        status="completed",
    )
    _create_work_item(
        client,
        task3["id"],
        title="3月作業",
        actual_start_date="2026-03-01",
        actual_end_date="2026-03-05",
    )

    # Query period 2026-04-06 to 2026-04-12
    res = client.get(
        "/api/v1/reports/period",
        params={"date_from": "2026-04-06", "date_to": "2026-04-12"},
    )
    assert res.status_code == 200, res.text
    data = res.json()

    assert data["date_from"] == "2026-04-06"
    assert data["date_to"] == "2026-04-12"
    assert data["summary"]["task_count"] == 2
    assert data["summary"]["work_item_count"] == 2

    task_ids = [t["id"] for t in data["tasks"]]
    assert task1["id"] in task_ids
    assert task2["id"] in task_ids
    assert task3["id"] not in task_ids

    t1 = next(t for t in data["tasks"] if t["id"] == task1["id"])
    assert t1["description"] == "タスク1のメモ本文です。"
    assert len(t1["comments"]) == 1
    assert t1["comments"][0]["body"] == "タスク1のコメント"
    assert len(t1["attachments"]) == 1
    assert t1["attachments"][0]["display_filename"] == "task_spec.txt"
    assert t1["attachments"][0]["description"] == "タスク仕様書"
    assert len(t1["work_items"]) == 1
    assert t1["work_items"][0]["id"] == wi_in["id"]
    assert t1["work_items"][0]["description"] == "実装のメモ詳細です。"
    assert len(t1["work_items"][0]["comments"]) == 1
    assert len(t1["work_items"][0]["attachments"]) == 1
    assert t1["work_items"][0]["attachments"][0]["display_filename"] == "api_design.md"


def test_period_report_markdown_download(client: TestClient) -> None:
    task = _create_task(
        client,
        title="レポート出力タスク",
        description="タスクの概要メモ。",
        status="in_progress",
        priority="high",
    )
    wi = _create_work_item(
        client,
        task["id"],
        title="設計レビュー",
        description="レビューの詳細メモ。",
        actual_start_date="2026-04-10",
        actual_end_date="2026-04-10",
    )
    assert (
        client.post(
            f"/api/v1/tasks/{task['id']}/comments",
            json={"body": "タスクコメント内容"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/work-items/{wi['id']}/comments",
            json={"body": "作業コメント内容"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/work-items/{wi['id']}/attachments",
            files={"file": ("review_notes.txt", b"notes", "text/plain")},
            data={"description": "レビュー議事録"},
        ).status_code
        == 201
    )

    res = client.get(
        "/api/v1/reports/period/markdown",
        params={
            "date_from": "2026-04-06",
            "date_to": "2026-04-12",
            "period_label": "2026年 第15週（2026-04-06 〜 2026-04-12）",
        },
    )
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/markdown")
    assert "attachment;" in res.headers["content-disposition"]
    assert "work-report_2026-04-06_2026-04-12.md" in res.headers["content-disposition"]

    md = res.content.decode("utf-8")
    assert "2026年 第15週（2026-04-06 〜 2026-04-12）" in md
    assert "レポート出力タスク" in md
    assert "タスクの概要メモ。" in md
    assert "タスクコメント内容" in md
    assert "設計レビュー" in md
    assert "レビューの詳細メモ。" in md
    assert "作業コメント内容" in md
    assert "review_notes.txt" in md
    assert "レビュー議事録" in md
