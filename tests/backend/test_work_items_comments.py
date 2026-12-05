from datetime import UTC, datetime

from app.models.comment import TaskComment, WorkItemComment
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session


def test_work_item_crud_and_schedule(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "Dev Task"}).json()

    # Create work item
    r = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={
            "title": "API Implementation",
            "description": "Implement **FastAPI** endpoints",
            "planned_start_date": "2026-06-01",
            "planned_end_date": "2026-06-05",
            "sort_order": 1,
        },
    )
    assert r.status_code == 201
    item = r.json()
    assert item["title"] == "API Implementation"
    assert item["planned_start_date"] == "2026-06-01"

    # Invalid date range rejected
    r_bad = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={
            "title": "Bad Dates",
            "planned_start_date": "2026-06-10",
            "planned_end_date": "2026-06-01",
        },
    )
    assert r_bad.status_code in (400, 422)

    # PATCH schedule for WBS drag/resize
    r_sched = client.patch(
        f"/api/v1/work-items/{item['id']}/schedule",
        json={
            "planned_start_date": "2026-06-03",
            "planned_end_date": "2026-06-08",
        },
    )
    assert r_sched.status_code == 200
    assert r_sched.json()["planned_start_date"] == "2026-06-03"
    assert r_sched.json()["planned_end_date"] == "2026-06-08"

    # Invalid schedule rejected
    r_sched_bad = client.patch(
        f"/api/v1/work-items/{item['id']}/schedule",
        json={
            "planned_start_date": "2026-06-10",
            "planned_end_date": "2026-06-05",
        },
    )
    assert r_sched_bad.status_code in (400, 422)

    # Update actual dates & title
    r_upd = client.patch(
        f"/api/v1/work-items/{item['id']}",
        json={
            "title": "API Impl v2",
            "actual_start_date": "2026-06-03",
            "actual_end_date": "2026-06-07",
            "sort_order": 2,
        },
    )
    assert r_upd.status_code == 200
    assert r_upd.json()["title"] == "API Impl v2"
    assert r_upd.json()["actual_end_date"] == "2026-06-07"

    # Get detail
    r_get = client.get(f"/api/v1/work-items/{item['id']}")
    assert r_get.status_code == 200
    assert r_get.json()["comments"] == []
    assert r_get.json()["attachments"] == []

    # Delete
    r_del = client.delete(f"/api/v1/work-items/{item['id']}")
    assert r_del.status_code == 204
    assert client.get(f"/api/v1/work-items/{item['id']}").status_code == 404


def test_task_and_work_item_comments(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "Comment Task"}).json()
    item = client.post(
        f"/api/v1/tasks/{task['id']}/work-items", json={"title": "Comment Item"}
    ).json()

    # Task comment CRUD
    tc = client.post(f"/api/v1/tasks/{task['id']}/comments", json={"body": "Initial **note**"})
    assert tc.status_code == 201
    tc_id = tc.json()["id"]

    tc_upd = client.patch(f"/api/v1/task-comments/{tc_id}", json={"body": "Updated note"})
    assert tc_upd.status_code == 200
    assert tc_upd.json()["body"] == "Updated note"

    # Verify appears in task detail
    td = client.get(f"/api/v1/tasks/{task['id']}").json()
    assert len(td["comments"]) == 1
    assert td["comments"][0]["body"] == "Updated note"

    # Work item comment CRUD
    wc = client.post(f"/api/v1/work-items/{item['id']}/comments", json={"body": "WI comment"})
    assert wc.status_code == 201
    wc_id = wc.json()["id"]

    wc_upd = client.patch(f"/api/v1/work-item-comments/{wc_id}", json={"body": "WI comment edited"})
    assert wc_upd.status_code == 200
    assert wc_upd.json()["body"] == "WI comment edited"

    wid = client.get(f"/api/v1/work-items/{item['id']}").json()
    assert len(wid["comments"]) == 1
    assert wid["comments"][0]["body"] == "WI comment edited"

    # Delete both comments
    assert client.delete(f"/api/v1/task-comments/{tc_id}").status_code == 204
    assert client.delete(f"/api/v1/work-item-comments/{wc_id}").status_code == 204


def test_work_item_priority_and_reorder(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "Reorder Task"}).json()

    # Default priority is 'normal'
    w1 = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "First"},
    )
    assert w1.status_code == 201
    assert w1.json()["priority"] == "normal"

    w2 = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "Second", "priority": "highest"},
    )
    assert w2.status_code == 201
    assert w2.json()["priority"] == "highest"

    w3 = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "Third", "priority": "low"},
    )
    assert w3.status_code == 201
    assert w3.json()["priority"] == "low"

    # Invalid priority rejected with 422
    assert (
        client.post(
            f"/api/v1/tasks/{task['id']}/work-items",
            json={"title": "Bad", "priority": "critical"},
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/api/v1/work-items/{w1.json()['id']}",
            json={"priority": "critical"},
        ).status_code
        == 422
    )

    # PATCH priority update
    upd = client.patch(
        f"/api/v1/work-items/{w1.json()['id']}",
        json={"priority": "high"},
    )
    assert upd.status_code == 200
    assert upd.json()["priority"] == "high"

    # Reorder work items via batch endpoint
    id1, id2, id3 = w1.json()["id"], w2.json()["id"], w3.json()["id"]
    r_reorder = client.patch(
        f"/api/v1/tasks/{task['id']}/work-items/reorder",
        json={"work_item_ids": [id3, id1, id2]},
    )
    assert r_reorder.status_code == 200
    reordered = r_reorder.json()
    assert [w["id"] for w in reordered] == [id3, id1, id2]
    assert [w["sort_order"] for w in reordered] == [0, 1, 2]

    # Task detail returns work items in new order
    detail = client.get(f"/api/v1/tasks/{task['id']}").json()
    assert [w["id"] for w in detail["work_items"]] == [id3, id1, id2]

    # Reorder validation errors: missing/extra/duplicate IDs -> 400
    r_missing = client.patch(
        f"/api/v1/tasks/{task['id']}/work-items/reorder",
        json={"work_item_ids": [id3, id1]},
    )
    assert r_missing.status_code == 400

    r_dup = client.patch(
        f"/api/v1/tasks/{task['id']}/work-items/reorder",
        json={"work_item_ids": [id3, id3, id1]},
    )
    assert r_dup.status_code == 400

    # Nonexistent task -> 404
    r_not_found = client.patch(
        "/api/v1/tasks/999999/work-items/reorder",
        json={"work_item_ids": []},
    )
    assert r_not_found.status_code == 404


def test_work_item_progress_crud_and_validation(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "Progress Task"}).json()

    # Default progress is 0
    r_default = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "Default Progress"},
    )
    assert r_default.status_code == 201
    assert r_default.json()["progress"] == 0

    # Explicit progress on create
    r_custom = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "Half Done", "progress": 50},
    )
    assert r_custom.status_code == 201
    item_id = r_custom.json()["id"]
    assert r_custom.json()["progress"] == 50

    # Update progress
    r_upd = client.patch(f"/api/v1/work-items/{item_id}", json={"progress": 85})
    assert r_upd.status_code == 200
    assert r_upd.json()["progress"] == 85

    # Setting actual_end_date automatically updates progress to 100%
    r_done = client.patch(
        f"/api/v1/work-items/{item_id}",
        json={"actual_end_date": "2026-06-15", "progress": 85},
    )
    assert r_done.status_code == 200
    assert r_done.json()["progress"] == 100

    # Creating with actual_end_date also sets progress to 100%
    r_created_done = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "Already Done", "actual_end_date": "2026-06-15", "progress": 30},
    )
    assert r_created_done.status_code == 201
    assert r_created_done.json()["progress"] == 100

    # Out-of-range progress rejected (422)
    r_neg = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "Negative", "progress": -1},
    )
    assert r_neg.status_code == 422

    r_over = client.patch(f"/api/v1/work-items/{item_id}", json={"progress": 101})
    assert r_over.status_code == 422


def test_task_and_work_item_comments_ordered_desc_by_created_at(
    client: TestClient, db_session: Session
) -> None:
    task = client.post("/api/v1/tasks", json={"title": "Order Test Task"}).json()
    item = client.post(
        f"/api/v1/tasks/{task['id']}/work-items", json={"title": "Order Test Item"}
    ).json()

    tc1 = client.post(
        f"/api/v1/tasks/{task['id']}/comments", json={"body": "old task comment"}
    ).json()
    tc2 = client.post(
        f"/api/v1/tasks/{task['id']}/comments", json={"body": "new task comment"}
    ).json()
    tc3 = client.post(
        f"/api/v1/tasks/{task['id']}/comments", json={"body": "mid task comment"}
    ).json()

    wc1 = client.post(
        f"/api/v1/work-items/{item['id']}/comments", json={"body": "old wi comment"}
    ).json()
    wc2 = client.post(
        f"/api/v1/work-items/{item['id']}/comments", json={"body": "new wi comment"}
    ).json()
    wc3 = client.post(
        f"/api/v1/work-items/{item['id']}/comments", json={"body": "mid wi comment"}
    ).json()

    # Explicitly set created_at timestamps out of ID order to verify timestamp-based desc sorting
    db_session.get(TaskComment, tc1["id"]).created_at = datetime(2026, 4, 1, 9, 0, tzinfo=UTC)
    db_session.get(TaskComment, tc2["id"]).created_at = datetime(2026, 4, 3, 9, 0, tzinfo=UTC)
    db_session.get(TaskComment, tc3["id"]).created_at = datetime(2026, 4, 2, 9, 0, tzinfo=UTC)

    db_session.get(WorkItemComment, wc1["id"]).created_at = datetime(
        2026, 4, 1, 9, 0, tzinfo=UTC
    )
    db_session.get(WorkItemComment, wc2["id"]).created_at = datetime(
        2026, 4, 3, 9, 0, tzinfo=UTC
    )
    db_session.get(WorkItemComment, wc3["id"]).created_at = datetime(
        2026, 4, 2, 9, 0, tzinfo=UTC
    )
    db_session.commit()

    td = client.get(f"/api/v1/tasks/{task['id']}").json()
    assert [c["body"] for c in td["comments"]] == [
        "new task comment",
        "mid task comment",
        "old task comment",
    ]
    assert [c["body"] for c in td["work_items"][0]["comments"]] == [
        "new wi comment",
        "mid wi comment",
        "old wi comment",
    ]

    wid = client.get(f"/api/v1/work-items/{item['id']}").json()
    assert [c["body"] for c in wid["comments"]] == [
        "new wi comment",
        "mid wi comment",
        "old wi comment",
    ]
    assert td["comments"][0]["created_at"].endswith(("Z", "+00:00"))
    assert td["comments"][0]["updated_at"].endswith(("Z", "+00:00"))
    assert wid["comments"][0]["created_at"].endswith(("Z", "+00:00"))
    assert wid["comments"][0]["updated_at"].endswith(("Z", "+00:00"))
