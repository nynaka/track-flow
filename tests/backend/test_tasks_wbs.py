from fastapi.testclient import TestClient


def test_task_crud_and_hierarchy(client: TestClient) -> None:
    # Create standalone task
    r1 = client.post(
        "/api/v1/tasks",
        json={"title": "Root Project", "description": "# Overview\nInitial"},
    )
    assert r1.status_code == 201
    root = r1.json()
    assert root["parent_id"] is None
    assert root["title"] == "Root Project"

    # Create child task directly
    r2 = client.post(
        "/api/v1/tasks",
        json={"title": "Phase 1", "parent_id": root["id"]},
    )
    assert r2.status_code == 201
    child = r2.json()
    assert child["parent_id"] == root["id"]

    # Create standalone then attach to child (making grandchild)
    r3 = client.post("/api/v1/tasks", json={"title": "Subtask A"})
    assert r3.status_code == 201
    grandchild = r3.json()
    assert grandchild["parent_id"] is None

    r3_patch = client.patch(
        f"/api/v1/tasks/{grandchild['id']}",
        json={"parent_id": child["id"]},
    )
    assert r3_patch.status_code == 200
    assert r3_patch.json()["parent_id"] == child["id"]

    # Detach parent_id -> None
    r3_detach = client.patch(
        f"/api/v1/tasks/{grandchild['id']}",
        json={"parent_id": None},
    )
    assert r3_detach.status_code == 200
    assert r3_detach.json()["parent_id"] is None

    # Re-attach for circular reference checks
    client.patch(f"/api/v1/tasks/{grandchild['id']}", json={"parent_id": child["id"]})

    # Circular reference: self parent
    r_self = client.patch(
        f"/api/v1/tasks/{root['id']}",
        json={"parent_id": root["id"]},
    )
    assert r_self.status_code == 400
    assert r_self.json()["error"]["code"] == "CIRCULAR_REFERENCE"

    # Circular reference: root -> grandchild
    r_cycle = client.patch(
        f"/api/v1/tasks/{root['id']}",
        json={"parent_id": grandchild["id"]},
    )
    assert r_cycle.status_code == 400
    assert r_cycle.json()["error"]["code"] == "CIRCULAR_REFERENCE"

    # Delete parent promotes child to standalone
    r_del = client.delete(f"/api/v1/tasks/{root['id']}")
    assert r_del.status_code == 204

    r_child_detail = client.get(f"/api/v1/tasks/{child['id']}")
    assert r_child_detail.status_code == 200
    assert r_child_detail.json()["parent_id"] is None


def test_wbs_recursive_aggregation_and_filter(client: TestClient) -> None:
    parent = client.post("/api/v1/tasks", json={"title": "Parent Alpha"}).json()
    child = client.post(
        "/api/v1/tasks", json={"title": "Child Beta", "parent_id": parent["id"]}
    ).json()
    standalone = client.post("/api/v1/tasks", json={"title": "Empty Gamma"}).json()

    # Work item on parent
    client.post(
        f"/api/v1/tasks/{parent['id']}/work-items",
        json={
            "title": "Design",
            "planned_start_date": "2026-05-05",
            "planned_end_date": "2026-05-10",
            "actual_start_date": "2026-05-06",
            "actual_end_date": "2026-05-11",
        },
    )
    # Work item on child with earlier start & later end
    client.post(
        f"/api/v1/tasks/{child['id']}/work-items",
        json={
            "title": "Build",
            "planned_start_date": "2026-05-01",
            "planned_end_date": "2026-05-20",
            "actual_start_date": "2026-05-02",
            "actual_end_date": "2026-05-18",
        },
    )

    resp = client.get("/api/v1/tasks")
    assert resp.status_code == 200
    tasks_by_id = {t["id"]: t for t in resp.json()}

    # Parent aggregates both own and child's work items recursively
    p = tasks_by_id[parent["id"]]
    assert p["planned_start_date"] == "2026-05-01"
    assert p["planned_end_date"] == "2026-05-20"
    assert p["actual_start_date"] == "2026-05-02"
    assert p["actual_end_date"] == "2026-05-18"
    assert p["work_item_count"] == 1

    # Child has its own range
    c = tasks_by_id[child["id"]]
    assert c["planned_start_date"] == "2026-05-01"
    assert c["planned_end_date"] == "2026-05-20"

    # Standalone with no work items has nulls
    s = tasks_by_id[standalone["id"]]
    assert s["planned_start_date"] is None
    assert s["planned_end_date"] is None

    # Keyword filter
    filtered = client.get("/api/v1/tasks", params={"q": "Beta"}).json()
    assert [t["id"] for t in filtered] == [child["id"]]


def test_task_status_crud_validation_and_filtering(client: TestClient) -> None:
    # Default status is 'new'
    r_new = client.post("/api/v1/tasks", json={"title": "New Task"})
    assert r_new.status_code == 201
    t_new = r_new.json()
    assert t_new["status"] == "new"
    assert t_new["parent_title"] is None
    assert t_new["parent_status"] is None

    # Create tasks with each explicit status
    t_prog = client.post(
        "/api/v1/tasks",
        json={"title": "Active Child", "parent_id": t_new["id"], "status": "in_progress"},
    ).json()
    assert t_prog["status"] == "in_progress"
    assert t_prog["parent_title"] == "New Task"
    assert t_prog["parent_status"] == "new"

    t_comp = client.post(
        "/api/v1/tasks",
        json={"title": "Done Subtask", "parent_id": t_prog["id"], "status": "completed"},
    ).json()
    assert t_comp["status"] == "completed"

    t_hold = client.post(
        "/api/v1/tasks", json={"title": "Paused Task", "status": "on_hold"}
    ).json()
    t_def = client.post(
        "/api/v1/tasks", json={"title": "Deferred Task", "status": "deferred"}
    ).json()

    # Invalid status rejected with 422
    r_bad_create = client.post(
        "/api/v1/tasks", json={"title": "Invalid", "status": "unknown_status"}
    )
    assert r_bad_create.status_code == 422

    r_bad_patch = client.patch(
        f"/api/v1/tasks/{t_new['id']}", json={"status": "invalid_status"}
    )
    assert r_bad_patch.status_code == 422

    # WBS aggregation on in_progress parent includes completed child's dates
    client.post(
        f"/api/v1/tasks/{t_comp['id']}/work-items",
        json={
            "title": "Completed Work",
            "planned_start_date": "2026-06-01",
            "planned_end_date": "2026-06-15",
            "actual_start_date": "2026-06-02",
            "actual_end_date": "2026-06-14",
        },
    )

    # Filter: only in_progress (for WBS view)
    only_prog = client.get("/api/v1/tasks", params={"status": "in_progress"}).json()
    assert [t["id"] for t in only_prog] == [t_prog["id"]]
    assert only_prog[0]["parent_title"] == "New Task"
    assert only_prog[0]["parent_status"] == "new"
    assert only_prog[0]["planned_start_date"] == "2026-06-01"
    assert only_prog[0]["actual_end_date"] == "2026-06-14"

    # Filter: multiple statuses
    multi = client.get("/api/v1/tasks", params=[("status", "new"), ("status", "on_hold")]).json()
    assert {t["id"] for t in multi} == {t_new["id"], t_hold["id"]}

    # Filter: exclude_status=in_progress (for Other Tasks view)
    others = client.get("/api/v1/tasks", params={"exclude_status": "in_progress"}).json()
    assert {t["id"] for t in others} == {t_new["id"], t_comp["id"], t_hold["id"], t_def["id"]}

    # Detail includes status and ancestor status
    detail = client.get(f"/api/v1/tasks/{t_comp['id']}").json()
    assert detail["status"] == "completed"
    assert [(a["id"], a["status"]) for a in detail["ancestors"]] == [
        (t_new["id"], "new"),
        (t_prog["id"], "in_progress"),
    ]

    # PATCH status transition
    patched = client.patch(f"/api/v1/tasks/{t_hold['id']}", json={"status": "in_progress"}).json()
    assert patched["status"] == "in_progress"
    only_prog_after = client.get("/api/v1/tasks", params={"status": "in_progress"}).json()
    assert {t["id"] for t in only_prog_after} == {t_prog["id"], t_hold["id"]}


def test_task_priority_crud_and_validation(client: TestClient) -> None:
    # Default priority is 'normal'
    r_default = client.post("/api/v1/tasks", json={"title": "Default Priority Task"})
    assert r_default.status_code == 201
    t_default = r_default.json()
    assert t_default["priority"] == "normal"

    # Create with explicit priorities
    created_ids: dict[str, int] = {}
    for prio in ("highest", "high", "normal", "low"):
        resp = client.post(
            "/api/v1/tasks",
            json={"title": f"Task {prio}", "priority": prio},
        )
        assert resp.status_code == 201
        assert resp.json()["priority"] == prio
        created_ids[prio] = resp.json()["id"]

    # Detail reflects priority
    detail = client.get(f"/api/v1/tasks/{created_ids['highest']}").json()
    assert detail["priority"] == "highest"

    # PATCH priority update
    patched = client.patch(
        f"/api/v1/tasks/{t_default['id']}",
        json={"priority": "high"},
    )
    assert patched.status_code == 200
    assert patched.json()["priority"] == "high"

    # List includes updated priority
    listed = {t["id"]: t for t in client.get("/api/v1/tasks").json()}
    assert listed[t_default["id"]]["priority"] == "high"

    # Invalid priority rejected with 422
    assert (
        client.post("/api/v1/tasks", json={"title": "Bad", "priority": "urgent"}).status_code == 422
    )
    assert (
        client.patch(
            f"/api/v1/tasks/{t_default['id']}", json={"priority": "urgent"}
        ).status_code
        == 422
    )


def test_task_archive_state_and_filtering(client: TestClient) -> None:
    t_active = client.post(
        "/api/v1/tasks", json={"title": "進行タスク", "status": "in_progress"}
    ).json()
    t_done = client.post(
        "/api/v1/tasks", json={"title": "完了済みアーカイブ予定", "status": "completed"}
    ).json()
    t_hold = client.post(
        "/api/v1/tasks", json={"title": "中断ディープアーカイブ予定", "status": "on_hold"}
    ).json()

    assert t_active["archive_state"] == "active"

    # Move completed task to Archive while preserving original status
    patched_archive = client.patch(
        f"/api/v1/tasks/{t_done['id']}", json={"archive_state": "archive"}
    )
    assert patched_archive.status_code == 200
    assert patched_archive.json()["archive_state"] == "archive"
    assert patched_archive.json()["status"] == "completed"

    # Move on_hold task to Deep Archive while preserving original status
    patched_deep = client.patch(
        f"/api/v1/tasks/{t_hold['id']}", json={"archive_state": "deep_archive"}
    )
    assert patched_deep.status_code == 200
    assert patched_deep.json()["archive_state"] == "deep_archive"
    assert patched_deep.json()["status"] == "on_hold"

    # Default list returns only active tasks
    default_ids = {t["id"] for t in client.get("/api/v1/tasks").json()}
    assert default_ids == {t_active["id"]}

    # Explicit archive_state filter
    archive_ids = {
        t["id"] for t in client.get("/api/v1/tasks", params={"archive_state": "archive"}).json()
    }
    assert archive_ids == {t_done["id"]}

    deep_ids = {
        t["id"]
        for t in client.get("/api/v1/tasks", params={"archive_state": "deep_archive"}).json()
    }
    assert deep_ids == {t_hold["id"]}

    # include_archived returns all tasks
    all_ids = {
        t["id"] for t in client.get("/api/v1/tasks", params={"include_archived": "true"}).json()
    }
    assert all_ids == {t_active["id"], t_done["id"], t_hold["id"]}

    # Global search still finds Deep Archive tasks and exposes task_archive_state
    search_res = client.get("/api/v1/search", params={"q": "ディープアーカイブ予定"})
    assert search_res.status_code == 200
    search_items = search_res.json()["items"]
    assert len(search_items) == 1
    assert search_items[0]["task_archive_state"] == "deep_archive"

    # Restore from Archive back to active preserves status
    restored = client.patch(
        f"/api/v1/tasks/{t_done['id']}", json={"archive_state": "active"}
    ).json()
    assert restored["archive_state"] == "active"
    assert restored["status"] == "completed"

    # Invalid archive_state returns 422
    assert (
        client.patch(
            f"/api/v1/tasks/{t_active['id']}", json={"archive_state": "trash"}
        ).status_code
        == 422
    )


def test_task_reorder_subset_and_validation(client: TestClient) -> None:
    t1 = client.post("/api/v1/tasks", json={"title": "T1", "status": "in_progress"}).json()
    t2 = client.post("/api/v1/tasks", json={"title": "T2", "status": "new"}).json()
    t3 = client.post("/api/v1/tasks", json={"title": "T3", "status": "in_progress"}).json()
    t4 = client.post("/api/v1/tasks", json={"title": "T4", "status": "new"}).json()
    t5 = client.post("/api/v1/tasks", json={"title": "T5", "status": "in_progress"}).json()

    # Reorder only the in_progress subset: [t5, t1, t3]
    res = client.patch(
        "/api/v1/tasks/reorder",
        json={"task_ids": [t5["id"], t1["id"], t3["id"]]},
    )
    assert res.status_code == 200, res.text

    # in_progress list reflects new order
    prog_res = client.get("/api/v1/tasks", params={"status": "in_progress"}).json()
    assert [t["id"] for t in prog_res] == [t5["id"], t1["id"], t3["id"]]

    # Other column (new) preserves its relative order [t2, t4]
    new_ids = [t["id"] for t in client.get("/api/v1/tasks", params={"status": "new"}).json()]
    assert new_ids == [t2["id"], t4["id"]]

    # Duplicate IDs -> 400
    dup = client.patch("/api/v1/tasks/reorder", json={"task_ids": [t1["id"], t1["id"]]})
    assert dup.status_code == 400

    # Non-existent ID -> 404
    missing = client.patch("/api/v1/tasks/reorder", json={"task_ids": [99999]})
    assert missing.status_code == 404


def test_wbs_progress_weighted_aggregation(client: TestClient) -> None:
    parent = client.post("/api/v1/tasks", json={"title": "Parent Progress"}).json()
    child = client.post(
        "/api/v1/tasks", json={"title": "Child Progress", "parent_id": parent["id"]}
    ).json()
    empty_task = client.post("/api/v1/tasks", json={"title": "Empty Progress"}).json()

    # Parent work item: 10 days (weight 10), progress 20%
    client.post(
        f"/api/v1/tasks/{parent['id']}/work-items",
        json={
            "title": "Design",
            "planned_start_date": "2026-07-01",
            "planned_end_date": "2026-07-10",
            "progress": 20,
        },
    )
    # Child work item: 30 days (weight 30), progress 100%
    client.post(
        f"/api/v1/tasks/{child['id']}/work-items",
        json={
            "title": "Build",
            "planned_start_date": "2026-07-11",
            "planned_end_date": "2026-08-09",
            "progress": 100,
        },
    )

    resp = client.get("/api/v1/tasks")
    assert resp.status_code == 200
    tasks_by_id = {t["id"]: t for t in resp.json()}

    # Parent aggregates both: (10*20 + 30*100) / 40 = 3200 / 40 = 80
    assert tasks_by_id[parent["id"]]["progress"] == 80
    assert tasks_by_id[child["id"]]["progress"] == 100
    assert tasks_by_id[empty_task["id"]]["progress"] is None
