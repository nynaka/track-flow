import json

from fastapi.testclient import TestClient


def test_comment_tags_crud_on_task_and_work_item(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "タグテストタスク"}).json()
    wi = client.post(
        f"/api/v1/tasks/{task['id']}/work-items",
        json={"title": "作業項目A"},
    ).json()

    # Default comment has no tags
    c_default = client.post(
        f"/api/v1/tasks/{task['id']}/comments",
        json={"body": "タグ無しコメント"},
    )
    assert c_default.status_code == 201
    assert c_default.json()["tags"] == []

    # Multi-tag creation with duplicates normalized into canonical order
    c_multi = client.post(
        f"/api/v1/tasks/{task['id']}/comments",
        json={
            "body": "良い知見だった",
            "tags": ["knowledge", "keep", "keep"],
        },
    )
    assert c_multi.status_code == 201
    assert c_multi.json()["tags"] == ["keep", "knowledge"]

    # Update tags only
    c_upd = client.patch(
        f"/api/v1/task-comments/{c_multi.json()['id']}",
        json={"tags": ["problem", "try"]},
    )
    assert c_upd.status_code == 200
    assert c_upd.json()["body"] == "良い知見だった"
    assert c_upd.json()["tags"] == ["problem", "try"]

    # Work item comment with tags
    wc = client.post(
        f"/api/v1/work-items/{wi['id']}/comments",
        json={"body": "自動化したい", "tags": ["try", "knowledge"]},
    )
    assert wc.status_code == 201
    assert wc.json()["tags"] == ["try", "knowledge"]

    # Invalid tag -> 422
    bad = client.post(
        f"/api/v1/tasks/{task['id']}/comments",
        json={"body": "不正タグ", "tags": ["invalid_tag"]},
    )
    assert bad.status_code == 422


def test_retrospective_one_per_task_and_no_templates(client: TestClient) -> None:
    # Template endpoint is removed
    assert client.get("/api/v1/ledgers/retrospective-templates").status_code == 404

    task = client.post(
        "/api/v1/tasks",
        json={"title": "認証基盤刷新", "status": "completed"},
    ).json()

    created = client.post(
        "/api/v1/ledgers/retrospectives",
        json={
            "title": "認証基盤刷新の振り返り",
            "task_id": task["id"],
            "retrospective_date": "2026-12-04",
        },
    )
    assert created.status_code == 201
    retro = created.json()
    assert retro["task_id"] == task["id"]
    assert retro["task_title"] == "認証基盤刷新"
    assert retro["framework"] == "kpta"

    # Second retrospective for same task -> 409 Conflict
    dup = client.post(
        "/api/v1/ledgers/retrospectives",
        json={"title": "重複振り返り", "task_id": task["id"]},
    )
    assert dup.status_code == 409

    # Delete task -> retrospective remains with task_id = None
    assert client.delete(f"/api/v1/tasks/{task['id']}").status_code == 204
    fetched = client.get(f"/api/v1/ledgers/retrospectives/{retro['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["task_id"] is None

    assert client.delete(f"/api/v1/ledgers/retrospectives/{retro['id']}").status_code == 204


def test_kpta_board_aggregates_descendants_and_tracks_checks(client: TestClient) -> None:
    # Build 3-level hierarchy: parent -> child -> grandchild
    parent = client.post("/api/v1/tasks", json={"title": "親タスク"}).json()
    child = client.post(
        "/api/v1/tasks", json={"title": "子タスク", "parent_id": parent["id"]}
    ).json()
    grandchild = client.post(
        "/api/v1/tasks", json={"title": "孫タスク", "parent_id": child["id"]}
    ).json()

    parent_wi = client.post(
        f"/api/v1/tasks/{parent['id']}/work-items", json={"title": "親作業"}
    ).json()
    grandchild_wi = client.post(
        f"/api/v1/tasks/{grandchild['id']}/work-items", json={"title": "孫作業"}
    ).json()

    # Untaggged comment should NOT appear in KPT board
    client.post(f"/api/v1/tasks/{parent['id']}/comments", json={"body": "通常メモ"})

    # Tagged comments across parent, child, grandchild, and work items
    c_parent = client.post(
        f"/api/v1/tasks/{parent['id']}/comments",
        json={"body": "親のKeep", "tags": ["keep"]},
    ).json()
    c_parent_wi = client.post(
        f"/api/v1/work-items/{parent_wi['id']}/comments",
        json={"body": "親作業のProblem", "tags": ["problem"]},
    ).json()
    c_child = client.post(
        f"/api/v1/tasks/{child['id']}/comments",
        json={"body": "子のTryとKnowledge", "tags": ["try", "knowledge"]},
    ).json()
    c_gc_wi = client.post(
        f"/api/v1/work-items/{grandchild_wi['id']}/comments",
        json={"body": "孫作業のProblem", "tags": ["problem"]},
    ).json()

    # Ensure child retrospective and check child comment + grandchild work item comment
    child_board = client.post(f"/api/v1/ledgers/tasks/{child['id']}/retrospective")
    assert child_board.status_code == 200
    child_retro_id = child_board.json()["retrospective"]["id"]

    chk1 = client.put(
        f"/api/v1/ledgers/retrospectives/{child_retro_id}/comment-checks",
        json={"comment_type": "task_comment", "comment_id": c_child["id"], "checked": True},
    )
    assert chk1.status_code == 200
    assert chk1.json()["checked"] is True

    chk2 = client.put(
        f"/api/v1/ledgers/retrospectives/{child_retro_id}/comment-checks",
        json={
            "comment_type": "work_item_comment",
            "comment_id": c_gc_wi["id"],
            "checked": True,
        },
    )
    assert chk2.status_code == 200

    # Parent board aggregates all 4 tagged comments and reflects child's checked statuses
    parent_board = client.post(f"/api/v1/ledgers/tasks/{parent['id']}/retrospective")
    assert parent_board.status_code == 200
    data = parent_board.json()
    assert data["retrospective"]["task_id"] == parent["id"]
    comments = data["kpt_comments"]
    assert len(comments) == 4

    by_key = {(c["comment_type"], c["comment_id"]): c for c in comments}
    assert by_key[("task_comment", c_parent["id"])]["is_descendant"] is False
    assert by_key[("work_item_comment", c_parent_wi["id"])]["work_item_title"] == "親作業"

    child_entry = by_key[("task_comment", c_child["id"])]
    assert child_entry["is_descendant"] is True
    assert child_entry["checked_in_current"] is False
    assert len(child_entry["checked_in_descendants"]) == 1
    assert child_entry["checked_in_descendants"][0]["task_title"] == "子タスク"

    gc_entry = by_key[("work_item_comment", c_gc_wi["id"])]
    assert gc_entry["is_descendant"] is True
    assert gc_entry["task_title"] == "孫タスク"
    assert gc_entry["work_item_title"] == "孫作業"
    assert len(gc_entry["checked_in_descendants"]) == 1

    # Toggle check in parent retrospective
    parent_retro_id = data["retrospective"]["id"]
    client.put(
        f"/api/v1/ledgers/retrospectives/{parent_retro_id}/comment-checks",
        json={"comment_type": "task_comment", "comment_id": c_parent["id"], "checked": True},
    )
    reloaded = client.get(f"/api/v1/ledgers/tasks/{parent['id']}/retrospective").json()
    reloaded_by_key = {(c["comment_type"], c["comment_id"]): c for c in reloaded["kpt_comments"]}
    assert reloaded_by_key[("task_comment", c_parent["id"])]["checked_in_current"] is True


def test_action_candidates_and_ledger_registration_flow(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "決済API開発"}).json()
    board = client.post(f"/api/v1/ledgers/tasks/{task['id']}/retrospective").json()
    retro_id = board["retrospective"]["id"]

    # Create Action with multiple targets: lesson + risk + checklist
    act_multi = client.post(
        f"/api/v1/ledgers/retrospectives/{retro_id}/actions",
        json={
            "title": "リトライ仕様を詳細設計とテストで確認する",
            "description": "タイムアウト時の冪等性チェックを徹底する",
            "targets": ["lesson", "risk", "checklist"],
        },
    )
    assert act_multi.status_code == 201
    act1 = act_multi.json()
    assert act1["targets"] == ["lesson", "risk", "checklist"]
    assert act1["lesson_registered"] is False
    assert act1["risk_registered"] is False
    assert act1["checklist_registered"] is False

    # Create Knowledge Action for notes
    act_know = client.post(
        f"/api/v1/ledgers/retrospectives/{retro_id}/actions",
        json={
            "title": "Idempotency-Key の設計知見",
            "description": "Redis を使った冪等キー管理パターン",
            "targets": ["knowledge"],
        },
    ).json()

    # Check candidate endpoints for each target
    assert len(client.get("/api/v1/ledgers/action-candidates?target=lesson").json()) == 1
    assert len(client.get("/api/v1/ledgers/action-candidates?target=risk").json()) == 1
    assert len(client.get("/api/v1/ledgers/action-candidates?target=checklist").json()) == 1
    assert len(client.get("/api/v1/ledgers/action-candidates?target=knowledge").json()) == 1

    # Register lesson from candidate -> marks lesson_registered = True
    lesson = client.post(
        "/api/v1/ledgers/lessons",
        json={
            "title": act1["title"],
            "source_action_id": act1["id"],
            "category": "quality",
            "lesson_type": "improvement",
            "countermeasure": act1["description"],
        },
    )
    assert lesson.status_code == 201
    assert lesson.json()["task_id"] == task["id"]
    assert lesson.json()["retrospective_id"] == retro_id

    # Lesson candidate disappears from uncompleted list, but appears with include_completed=true
    assert client.get("/api/v1/ledgers/action-candidates?target=lesson").json() == []
    all_lesson_cands = client.get(
        "/api/v1/ledgers/action-candidates?target=lesson&include_completed=true"
    ).json()
    assert len(all_lesson_cands) == 1
    assert all_lesson_cands[0]["lesson_registered"] is True
    assert all_lesson_cands[0]["lesson_id"] == lesson.json()["id"]
    # Risk & checklist are still unregistered
    assert len(client.get("/api/v1/ledgers/action-candidates?target=risk").json()) == 1
    assert len(client.get("/api/v1/ledgers/action-candidates?target=checklist").json()) == 1

    # Register risk from candidate
    risk = client.post(
        "/api/v1/ledgers/risks",
        json={
            "title": "冪等性不備による二重決済リスク",
            "source_action_id": act1["id"],
            "probability": "medium",
            "impact": "high",
            "mitigation_plan": act1["description"],
        },
    )
    assert risk.status_code == 201
    assert risk.json()["task_id"] == task["id"]
    assert client.get("/api/v1/ledgers/action-candidates?target=risk").json() == []

    # Register checklist from candidate with phase "detailed_design"
    chk = client.post(
        "/api/v1/ledgers/checklists",
        json={
            "phase": "detailed_design",
            "title": act1["title"],
            "description": act1["description"],
            "source_action_id": act1["id"],
        },
    )
    assert chk.status_code == 201
    assert chk.json()["phase"] == "detailed_design"
    assert chk.json()["task_id"] == task["id"]
    assert client.get("/api/v1/ledgers/action-candidates?target=checklist").json() == []

    # Manually mark knowledge action as reflected to notes and completed
    upd_flag = client.patch(
        f"/api/v1/ledgers/retrospective-actions/{act_know['id']}/flags",
        json={"note_reflected": True, "is_completed": True},
    )
    assert upd_flag.status_code == 200
    assert upd_flag.json()["note_reflected"] is True
    assert upd_flag.json()["is_completed"] is True
    assert client.get("/api/v1/ledgers/action-candidates?target=knowledge").json() == []


def test_checklists_all_8_phases_crud(client: TestClient) -> None:
    phases = [
        "requirements",
        "basic_design",
        "detailed_design",
        "implementation_original",
        "implementation_ai",
        "automated_test",
        "manual_test",
        "integration_acceptance_test",
    ]
    for idx, phase in enumerate(phases):
        res = client.post(
            "/api/v1/ledgers/checklists",
            json={"phase": phase, "title": f"確認項目_{phase}", "sort_order": idx},
        )
        assert res.status_code == 201
        assert res.json()["phase"] == phase

    listed = client.get("/api/v1/ledgers/checklists").json()
    assert len(listed) == 8
    assert [item["phase"] for item in listed] == phases

    filtered = client.get("/api/v1/ledgers/checklists?phase=implementation_ai").json()
    assert len(filtered) == 1
    item_id = filtered[0]["id"]

    updated = client.patch(
        f"/api/v1/ledgers/checklists/{item_id}",
        json={"title": "AI生成コードのセキュリティ確認"},
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "AI生成コードのセキュリティ確認"

    assert client.delete(f"/api/v1/ledgers/checklists/{item_id}").status_code == 204
    assert client.get(f"/api/v1/ledgers/checklists/{item_id}").status_code == 404


def test_search_and_transfer_v2_and_v19_compat(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "リリース準備"}).json()
    comment = client.post(
        f"/api/v1/tasks/{task['id']}/comments",
        json={"body": "Keepコメント", "tags": ["keep", "knowledge"]},
    ).json()
    board = client.post(f"/api/v1/ledgers/tasks/{task['id']}/retrospective").json()
    retro_id = board["retrospective"]["id"]
    client.put(
        f"/api/v1/ledgers/retrospectives/{retro_id}/comment-checks",
        json={"comment_type": "task_comment", "comment_id": comment["id"], "checked": True},
    )
    action = client.post(
        f"/api/v1/ledgers/retrospectives/{retro_id}/actions",
        json={
            "title": "アクション検索キーワードXYZ",
            "description": "詳細メモ",
            "targets": ["lesson", "checklist"],
        },
    ).json()
    client.post(
        "/api/v1/ledgers/lessons",
        json={
            "title": "教訓検索キーワードXYZ",
            "source_action_id": action["id"],
            "countermeasure": "手順書を事前レビューする",
        },
    )
    client.post(
        "/api/v1/ledgers/risks",
        json={
            "title": "リスク検索キーワードXYZ",
            "task_id": task["id"],
            "mitigation_plan": "ステージングで負荷試験",
        },
    )
    client.post(
        "/api/v1/ledgers/checklists",
        json={
            "phase": "manual_test",
            "title": "チェックリスト検索キーワードXYZ",
            "source_action_id": action["id"],
        },
    )

    # Search finds retrospective (via action), lesson, risk, checklist
    search_res = client.get("/api/v1/search?q=キーワードXYZ")
    assert search_res.status_code == 200
    types_found = {item["entity_type"] for item in search_res.json()["items"]}
    assert types_found == {"retrospective", "lesson", "risk", "checklist"}

    # Mark action completed before export to verify roundtrip
    client.patch(
        f"/api/v1/ledgers/retrospective-actions/{action['id']}/flags",
        json={"is_completed": True},
    )

    # Export JSON v2.3 includes tags, actions, comment_checks, checklists
    exported = client.get("/api/v1/export?format=json")
    assert exported.status_code == 200
    payload = exported.json()
    assert payload["manifest"]["format_version"] == "2.4"
    assert payload["manifest"]["counts"]["retrospectives"] == 1
    assert payload["manifest"]["counts"]["retrospective_actions"] == 1
    assert payload["manifest"]["counts"]["retrospective_comment_checks"] == 1
    assert payload["manifest"]["counts"]["checklist_items"] == 1
    assert payload["data"]["task_comments"][0]["tags"] == ["keep", "knowledge"]

    # Roundtrip replace import
    imp = client.post(
        "/api/v1/import?mode=replace",
        files={"file": ("backup.json", exported.content, "application/json")},
    )
    assert imp.status_code == 200
    assert imp.json()["imported_counts"]["retrospective_actions"] == 1
    assert imp.json()["imported_counts"]["checklist_items"] == 1

    # Verify restored task comments keep tags and actions keep registered flags
    tasks_after = client.get("/api/v1/tasks").json()
    board_after = client.get(
        f"/api/v1/ledgers/tasks/{tasks_after[0]['id']}/retrospective"
    ).json()
    assert len(board_after["kpt_comments"]) == 1
    assert board_after["kpt_comments"][0]["tags"] == ["keep", "knowledge"]
    assert board_after["kpt_comments"][0]["checked_in_current"] is True
    assert len(board_after["actions"]) == 1
    assert board_after["actions"][0]["lesson_registered"] is True
    assert board_after["actions"][0]["checklist_registered"] is True
    assert board_after["actions"][0]["is_completed"] is True

    # Backward-compatible import of 1.9 backup containing retrospective_templates
    legacy_v19 = {
        "manifest": {"format_version": "1.9", "app": "track-flow", "includes_files": False},
        "data": {
            "tasks": [{"id": 1, "title": "旧タスク"}],
            "retrospective_templates": [{"id": 1, "name": "旧テンプレート", "framework": "kpt"}],
            "retrospectives": [
                {"id": 1, "task_id": 1, "template_id": 1, "title": "旧振り返り", "framework": "kpt"}
            ],
        },
    }
    imp_legacy = client.post(
        "/api/v1/import?mode=replace",
        files={
            "file": (
                "legacy19.json",
                json.dumps(legacy_v19).encode("utf-8"),
                "application/json",
            )
        },
    )
    assert imp_legacy.status_code == 200
    assert imp_legacy.json()["imported_counts"]["retrospectives"] == 1
