from fastapi.testclient import TestClient


def test_retrospective_template_crud_and_seed_defaults(client: TestClient) -> None:
    # Initially empty
    res = client.get("/api/v1/ledgers/retrospective-templates")
    assert res.status_code == 200
    assert res.json() == []

    # Seed defaults (KPT and KPTA)
    seed = client.post("/api/v1/ledgers/retrospective-templates/seed-defaults")
    assert seed.status_code == 201
    seeded = seed.json()
    assert len(seeded) == 2
    frameworks = {t["framework"] for t in seeded}
    assert frameworks == {"kpt", "kpta"}

    # Idempotent seeding does not duplicate existing default names
    seed_again = client.post("/api/v1/ledgers/retrospective-templates/seed-defaults")
    assert seed_again.status_code == 201
    assert len(seed_again.json()) == 2

    # Create custom template
    created = client.post(
        "/api/v1/ledgers/retrospective-templates",
        json={
            "name": "カスタムYWT",
            "framework": "other",
            "content": "## やったこと\n-\n## わかったこと\n-\n## 次やること\n-",
            "is_default": False,
        },
    )
    assert created.status_code == 201
    tpl_id = created.json()["id"]

    # Update template
    updated = client.patch(
        f"/api/v1/ledgers/retrospective-templates/{tpl_id}",
        json={"name": "カスタムYWT v2", "is_default": True},
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "カスタムYWT v2"
    assert updated.json()["is_default"] is True

    # Delete template
    deleted = client.delete(f"/api/v1/ledgers/retrospective-templates/{tpl_id}")
    assert deleted.status_code == 204
    assert client.delete(f"/api/v1/ledgers/retrospective-templates/{tpl_id}").status_code == 404


def test_retrospective_crud_with_template_and_task(client: TestClient) -> None:
    task = client.post(
        "/api/v1/tasks",
        json={"title": "認証基盤刷新", "status": "completed"},
    ).json()
    tpl = client.post(
        "/api/v1/ledgers/retrospective-templates",
        json={
            "name": "KPTA標準",
            "framework": "kpta",
            "content": "## Keep\n-\n\n## Problem\n-\n\n## Try\n-\n\n## Action\n-",
        },
    ).json()

    # Create from template with empty content -> auto-fills template content & framework
    created = client.post(
        "/api/v1/ledgers/retrospectives",
        json={
            "title": "認証基盤刷新の振り返り",
            "task_id": task["id"],
            "template_id": tpl["id"],
            "retrospective_date": "2026-12-03",
        },
    )
    assert created.status_code == 201
    retro = created.json()
    assert retro["task_id"] == task["id"]
    assert retro["task_title"] == "認証基盤刷新"
    assert retro["template_id"] == tpl["id"]
    assert retro["template_name"] == "KPTA標準"
    assert retro["framework"] == "kpta"
    assert "## Action" in retro["content"]

    # Filter by task_id
    listed = client.get(f"/api/v1/ledgers/retrospectives?task_id={task['id']}")
    assert listed.status_code == 200
    assert len(listed.json()) == 1

    # Update content
    updated = client.patch(
        f"/api/v1/ledgers/retrospectives/{retro['id']}",
        json={"content": "## Keep\n- 設計レビューが機能した"},
    )
    assert updated.status_code == 200
    assert "設計レビューが機能した" in updated.json()["content"]

    # Invalid task_id -> 404
    bad = client.post(
        "/api/v1/ledgers/retrospectives",
        json={"title": "不正タスク", "task_id": 999999},
    )
    assert bad.status_code == 404

    # Delete task -> retrospective remains with task_id = None (ON DELETE SET NULL)
    assert client.delete(f"/api/v1/tasks/{task['id']}").status_code == 204
    fetched = client.get(f"/api/v1/ledgers/retrospectives/{retro['id']}")
    assert fetched.status_code == 200
    assert fetched.json()["task_id"] is None

    # Delete retrospective
    assert client.delete(f"/api/v1/ledgers/retrospectives/{retro['id']}").status_code == 204


def test_lessons_learned_crud_and_retrospective_link(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "DB移行"}).json()
    retro = client.post(
        "/api/v1/ledgers/retrospectives",
        json={"title": "DB移行振り返り", "task_id": task["id"], "framework": "kpt"},
    ).json()

    created = client.post(
        "/api/v1/ledgers/lessons",
        json={
            "title": "マイグレーション前にバックアップを必ず取得する",
            "task_id": task["id"],
            "retrospective_id": retro["id"],
            "category": "process",
            "lesson_type": "failure",
            "situation": "本番同等データでマイグレーション失敗",
            "root_cause": "事前検証とロールバック手順の確認不足",
            "countermeasure": "チェックリストに downgrade 確認を追加する",
        },
    )
    assert created.status_code == 201
    lesson = created.json()
    assert lesson["task_title"] == "DB移行"
    assert lesson["retrospective_title"] == "DB移行振り返り"
    assert lesson["lesson_type"] == "failure"
    assert lesson["category"] == "process"

    # Filter by lesson_type and keyword
    filtered = client.get("/api/v1/ledgers/lessons?lesson_type=failure&q=ロールバック")
    assert filtered.status_code == 200
    assert len(filtered.json()) == 1

    # Update
    updated = client.patch(
        f"/api/v1/ledgers/lessons/{lesson['id']}",
        json={"lesson_type": "improvement", "category": "quality"},
    )
    assert updated.status_code == 200
    assert updated.json()["lesson_type"] == "improvement"
    assert updated.json()["category"] == "quality"

    # Delete
    assert client.delete(f"/api/v1/ledgers/lessons/{lesson['id']}").status_code == 204
    assert client.get(f"/api/v1/ledgers/lessons/{lesson['id']}").status_code == 404


def test_risks_crud_and_filtering(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "外部API連携"}).json()

    created = client.post(
        "/api/v1/ledgers/risks",
        json={
            "title": "外部APIのレート制限超過",
            "task_id": task["id"],
            "description": "バッチ集中時に429エラーが発生する恐れがある",
            "probability": "high",
            "impact": "high",
            "status": "mitigating",
            "mitigation_plan": "リクエスト間隔にスロットリングを入れる",
            "contingency_plan": "指数バックオフでリトライしアラート通知する",
            "due_date": "2026-12-20",
        },
    )
    assert created.status_code == 201
    risk = created.json()
    assert risk["task_title"] == "外部API連携"
    assert risk["probability"] == "high"
    assert risk["impact"] == "high"
    assert risk["status"] == "mitigating"

    # Filter by status
    res = client.get("/api/v1/ledgers/risks?status=mitigating&probability=high")
    assert res.status_code == 200
    assert len(res.json()) == 1

    # Update status to closed
    updated = client.patch(
        f"/api/v1/ledgers/risks/{risk['id']}",
        json={"status": "closed"},
    )
    assert updated.status_code == 200
    assert updated.json()["status"] == "closed"

    # Delete
    assert client.delete(f"/api/v1/ledgers/risks/{risk['id']}").status_code == 204
    assert client.get(f"/api/v1/ledgers/risks/{risk['id']}").status_code == 404


def test_search_and_transfer_include_ledgers(client: TestClient) -> None:
    task = client.post("/api/v1/tasks", json={"title": "リリース準備"}).json()
    tpl = client.post(
        "/api/v1/ledgers/retrospective-templates",
        json={"name": "標準KPT", "framework": "kpt", "content": "## Keep\n"},
    ).json()
    retro = client.post(
        "/api/v1/ledgers/retrospectives",
        json={
            "title": "リリース振り返り",
            "task_id": task["id"],
            "template_id": tpl["id"],
            "content": "レトロ検索キーワードXYZ",
        },
    ).json()
    client.post(
        "/api/v1/ledgers/lessons",
        json={
            "title": "教訓検索キーワードXYZ",
            "task_id": task["id"],
            "retrospective_id": retro["id"],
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

    # Search finds all 3 ledger entity types
    search_res = client.get("/api/v1/search?q=キーワードXYZ")
    assert search_res.status_code == 200
    types_found = {item["entity_type"] for item in search_res.json()["items"]}
    assert types_found == {"retrospective", "lesson", "risk"}

    # Export JSON includes ledgers and format_version 1.9
    exported = client.get("/api/v1/export?format=json")
    assert exported.status_code == 200
    payload = exported.json()
    assert payload["manifest"]["format_version"] == "1.9"
    assert payload["manifest"]["counts"]["retrospective_templates"] == 1
    assert payload["manifest"]["counts"]["retrospectives"] == 1
    assert payload["manifest"]["counts"]["lessons_learned"] == 1
    assert payload["manifest"]["counts"]["risks"] == 1

    # Import in replace mode preserves ledger records and task/retro links
    raw = exported.content
    imp = client.post(
        "/api/v1/import?mode=replace",
        files={"file": ("backup.json", raw, "application/json")},
    )
    assert imp.status_code == 200
    imp_json = imp.json()
    assert imp_json["imported_counts"]["retrospective_templates"] == 1
    assert imp_json["imported_counts"]["retrospectives"] == 1
    assert imp_json["imported_counts"]["lessons_learned"] == 1
    assert imp_json["imported_counts"]["risks"] == 1

    lessons_after = client.get("/api/v1/ledgers/lessons").json()
    assert len(lessons_after) == 1
    assert lessons_after[0]["task_title"] == "リリース準備"
    assert lessons_after[0]["retrospective_title"] == "リリース振り返り"
