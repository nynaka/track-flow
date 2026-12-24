import io
import zipfile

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


def test_export_task_not_found(client: TestClient) -> None:
    res = client.get("/api/v1/tasks/99999/export")
    assert res.status_code == 404
    body = res.json()
    assert body["error"]["code"] == "TASK_NOT_FOUND"


def test_export_task_hierarchy_wbs_work_items_and_attachments(client: TestClient) -> None:
    # Create parent -> child -> grandchild hierarchy
    parent = _create_task(
        client,
        title="親タスク/企画",
        description="親タスクの概要です。\n\n- 項目1",
        status="in_progress",
        priority="high",
    )
    child = _create_task(
        client,
        title="子タスク:設計",
        description="子タスクの概要です。",
        parent_id=parent["id"],
        status="new",
        priority="highest",
    )
    grandchild = _create_task(
        client,
        title="孫タスク",
        description="孫タスクの概要です。",
        parent_id=child["id"],
        status="completed",
        priority="low",
    )

    # Add work items to parent (planned & actual dates, same-day date, and undated)
    wi1 = _create_work_item(
        client,
        parent["id"],
        title="要件整理",
        description="要件を整理する作業です。",
        priority="high",
        planned_start_date="2026-04-01",
        planned_end_date="2026-04-05",
        actual_start_date="2026-04-01",
        actual_end_date="2026-04-04",
    )
    wi2 = _create_work_item(
        client,
        parent["id"],
        title="レビュー会議",
        description="1日で終わるレビュー。",
        priority="normal",
        planned_start_date="2026-04-06",
        planned_end_date="2026-04-06",
    )
    wi3 = _create_work_item(
        client,
        parent["id"],
        title="未定作業",
        description="日程未定の作業。",
        priority="low",
    )

    # Add comments to parent task and work item
    c_task = client.post(
        f"/api/v1/tasks/{parent['id']}/comments",
        json={"body": "親タスクへのコメント本文"},
    )
    assert c_task.status_code == 201
    c_wi = client.post(
        f"/api/v1/work-items/{wi1['id']}/comments",
        json={"body": "作業項目へのコメント本文"},
    )
    assert c_wi.status_code == 201

    # Upload attachments: task attachment & work item attachment
    task_file_bytes = b"parent task attachment content"
    att_task = client.post(
        f"/api/v1/tasks/{parent['id']}/attachments",
        files={"file": ("spec.txt", task_file_bytes, "text/plain")},
        data={"description": "親タスクの仕様書"},
    )
    assert att_task.status_code == 201
    att_task_data = att_task.json()

    wi_file_bytes = b"work item attachment content"
    att_wi = client.post(
        f"/api/v1/work-items/{wi1['id']}/attachments",
        files={"file": ("design.pdf", wi_file_bytes, "application/pdf")},
        data={"description": "要件整理の設計資料"},
    )
    assert att_wi.status_code == 201
    att_wi_data = att_wi.json()

    # Attach two distinct files with duplicate display filename to child task (different content)
    child_file1_bytes = b"child file version 1"
    child_file2_bytes = b"child file version 2"
    res_c1 = client.post(
        f"/api/v1/tasks/{child['id']}/attachments",
        files={"file": ("memo_a.txt", child_file1_bytes, "text/plain")},
        data={"description": "メモ1"},
    )
    assert res_c1.status_code == 201
    assert (
        client.patch(
            f"/api/v1/task-attachments/{res_c1.json()['id']}",
            json={"display_filename": "memo.txt"},
        ).status_code
        == 200
    )
    child_wi = _create_work_item(client, child["id"], title="子作業")
    res_c2 = client.post(
        f"/api/v1/work-items/{child_wi['id']}/attachments",
        files={"file": ("memo_b.txt", child_file2_bytes, "text/plain")},
        data={"description": "メモ2"},
    )
    assert res_c2.status_code == 201
    assert (
        client.patch(
            f"/api/v1/attachments/{res_c2.json()['id']}",
            json={"display_filename": "memo.txt"},
        ).status_code
        == 200
    )

    # Export parent task as ZIP
    res = client.get(f"/api/v1/tasks/{parent['id']}/export")
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/zip"
    assert "attachment;" in res.headers["content-disposition"]
    assert f"task-{parent['id']}.zip" in res.headers["content-disposition"]

    with zipfile.ZipFile(io.BytesIO(res.content), "r") as zf:
        names = set(zf.namelist())

        parent_dir = f"task-{parent['id']}_親タスク_企画"
        child_dir = f"{parent_dir}/task-{child['id']}_子タスク_設計"
        grandchild_dir = f"{child_dir}/task-{grandchild['id']}_孫タスク"

        # 1. Hierarchy folders and index.md / attachments.md exist
        assert f"{parent_dir}/index.md" in names
        assert f"{parent_dir}/attachments.md" in names
        assert f"{child_dir}/index.md" in names
        assert f"{child_dir}/attachments.md" in names
        assert f"{grandchild_dir}/index.md" in names
        assert f"{grandchild_dir}/attachments.md" in names

        # 2. Check parent index.md content
        parent_index = zf.read(f"{parent_dir}/index.md").decode("utf-8")
        assert "# 親タスク/企画" in parent_index
        assert "進行中" in parent_index
        assert "高優先" in parent_index
        assert "親タスクの概要です。" in parent_index
        assert "親タスクへのコメント本文" in parent_index
        # Mermaid WBS gantt chart
        assert "```mermaid" in parent_index
        assert "gantt" in parent_index
        assert "2026-04-01, 2026-04-05" in parent_index
        assert "2026-04-01, 2026-04-04" in parent_index
        assert "2026-04-06, 1d" in parent_index
        # Link to work item detail md files from WBS
        wi1_rel = f"work_items/01_wi-{wi1['id']}_要件整理.md"
        wi2_rel = f"work_items/02_wi-{wi2['id']}_レビュー会議.md"
        wi3_rel = f"work_items/03_wi-{wi3['id']}_未定作業.md"
        assert f"{parent_dir}/{wi1_rel}" in names
        assert f"{parent_dir}/{wi2_rel}" in names
        assert f"{parent_dir}/{wi3_rel}" in names
        assert f"./{wi1_rel}" in parent_index
        assert f"./{wi2_rel}" in parent_index
        assert f"./{wi3_rel}" in parent_index
        # Link to child task index.md and attachments.md
        assert f"./task-{child['id']}_子タスク_設計/index.md" in parent_index
        assert "./attachments.md" in parent_index

        # 3. Check work item detail md content
        wi1_md = zf.read(f"{parent_dir}/{wi1_rel}").decode("utf-8")
        assert "# 要件整理" in wi1_md
        assert "要件を整理する作業です。" in wi1_md
        assert "2026-04-01" in wi1_md
        assert "2026-04-05" in wi1_md
        assert "作業項目へのコメント本文" in wi1_md
        assert "../index.md" in wi1_md
        assert "../attachments/design.pdf" in wi1_md
        assert "../attachments.md" in wi1_md

        # 4. Check physical attachments in parent
        assert f"{parent_dir}/attachments/spec.txt" in names
        assert f"{parent_dir}/attachments/design.pdf" in names
        assert zf.read(f"{parent_dir}/attachments/spec.txt") == task_file_bytes
        assert zf.read(f"{parent_dir}/attachments/design.pdf") == wi_file_bytes

        # 5. Check attachments.md in parent
        parent_att_md = zf.read(f"{parent_dir}/attachments.md").decode("utf-8")
        assert "spec.txt" in parent_att_md
        assert "親タスクの仕様書" in parent_att_md
        assert att_task_data["sha256_hash"] in parent_att_md
        assert "design.pdf" in parent_att_md
        assert "要件整理の設計資料" in parent_att_md
        assert att_wi_data["sha256_hash"] in parent_att_md
        assert "./attachments/spec.txt" in parent_att_md
        assert "./attachments/design.pdf" in parent_att_md

        # 6. Check duplicate filenames in child task are both preserved without overwriting
        child_att_files = [
            n for n in names if n.startswith(f"{child_dir}/attachments/") and not n.endswith("/")
        ]
        assert len(child_att_files) == 2
        child_att_contents = {zf.read(n) for n in child_att_files}
        assert child_att_contents == {child_file1_bytes, child_file2_bytes}

        # 7. Check grandchild without work items or attachments still has clean markdown
        grandchild_index = zf.read(f"{grandchild_dir}/index.md").decode("utf-8")
        assert "# 孫タスク" in grandchild_index
        assert "```mermaid" not in grandchild_index
        grandchild_att_md = zf.read(f"{grandchild_dir}/attachments.md").decode("utf-8")
        assert "添付ファイルはありません" in grandchild_att_md


def test_export_task_with_undated_work_items_omits_broken_mermaid(client: TestClient) -> None:
    task = _create_task(client, title="日程なしタスク")
    wi = _create_work_item(client, task["id"], title="調査作業", description="日程未設定")

    res = client.get(f"/api/v1/tasks/{task['id']}/export")
    assert res.status_code == 200

    with zipfile.ZipFile(io.BytesIO(res.content), "r") as zf:
        root = f"task-{task['id']}_日程なしタスク"
        index_md = zf.read(f"{root}/index.md").decode("utf-8")
        assert "```mermaid" not in index_md
        assert f"./work_items/01_wi-{wi['id']}_調査作業.md" in index_md


def test_import_task_from_exported_zip_roundtrip_and_parent_attach(client: TestClient) -> None:
    parent = _create_task(
        client,
        title="インポート元親タスク",
        description="親の概要メモ\n\n- 箇条書き",
        status="in_progress",
        priority="high",
    )
    child = _create_task(
        client,
        title="インポート元子タスク",
        description="子の概要メモ",
        parent_id=parent["id"],
        status="completed",
        priority="low",
    )
    wi = _create_work_item(
        client,
        parent["id"],
        title="設計作業",
        description="作業項目の詳細メモ",
        priority="highest",
        planned_start_date="2026-05-01",
        planned_end_date="2026-05-05",
        actual_start_date="2026-05-02",
        actual_end_date="2026-05-04",
    )
    assert (
        client.post(
            f"/api/v1/tasks/{parent['id']}/comments", json={"body": "親タスクコメント"}
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/work-items/{wi['id']}/comments", json={"body": "作業項目コメント"}
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/tasks/{parent['id']}/attachments",
            files={"file": ("readme.txt", b"hello task file", "text/plain")},
            data={"description": "タスク添付説明"},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/work-items/{wi['id']}/attachments",
            files={"file": ("spec.md", b"# spec", "text/markdown")},
            data={"description": "作業添付説明"},
        ).status_code
        == 201
    )

    # Export as ZIP
    exp = client.get(f"/api/v1/tasks/{parent['id']}/export")
    assert exp.status_code == 200
    zip_bytes = exp.content

    # Delete original parent (child becomes root, delete child too) so we test clean re-import
    assert client.delete(f"/api/v1/tasks/{parent['id']}").status_code == 204
    assert client.delete(f"/api/v1/tasks/{child['id']}").status_code == 204

    # Import from ZIP
    imp = client.post(
        "/api/v1/tasks/import",
        files={"file": ("exported.zip", zip_bytes, "application/zip")},
    )
    assert imp.status_code == 201, imp.text
    result = imp.json()
    assert result["root_task_title"] == "インポート元親タスク"
    assert result["imported_tasks"] == 2
    assert result["imported_work_items"] == 1
    assert result["imported_comments"] == 2
    assert result["imported_attachments"] == 2

    # Verify imported root task detail
    detail = client.get(f"/api/v1/tasks/{result['root_task_id']}").json()
    assert detail["title"] == "インポート元親タスク"
    assert detail["description"] == "親の概要メモ\n\n- 箇条書き"
    assert detail["status"] == "in_progress"
    assert detail["priority"] == "high"
    assert len(detail["comments"]) == 1
    assert detail["comments"][0]["body"] == "親タスクコメント"
    assert len(detail["attachments"]) == 1
    assert detail["attachments"][0]["display_filename"] == "readme.txt"
    assert detail["attachments"][0]["description"] == "タスク添付説明"
    assert len(detail["work_items"]) == 1
    wi_imp = detail["work_items"][0]
    assert wi_imp["title"] == "設計作業"
    assert wi_imp["priority"] == "highest"
    assert wi_imp["planned_start_date"] == "2026-05-01"
    assert wi_imp["planned_end_date"] == "2026-05-05"
    assert wi_imp["actual_start_date"] == "2026-05-02"
    assert wi_imp["actual_end_date"] == "2026-05-04"
    assert len(wi_imp["comments"]) == 1
    assert wi_imp["comments"][0]["body"] == "作業項目コメント"
    assert len(wi_imp["attachments"]) == 1
    assert wi_imp["attachments"][0]["display_filename"] == "spec.md"
    assert wi_imp["attachments"][0]["description"] == "作業添付説明"

    # Verify child task hierarchy preserved
    assert len(detail["children_ids"]) == 1
    child_detail = client.get(f"/api/v1/tasks/{detail['children_ids'][0]}").json()
    assert child_detail["title"] == "インポート元子タスク"
    assert child_detail["status"] == "completed"
    assert child_detail["priority"] == "low"

    # Verify Markdown-only legacy ZIP (without task-export.json) can also be imported
    legacy_buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as src_zf:
        with zipfile.ZipFile(legacy_buf, "w", compression=zipfile.ZIP_DEFLATED) as dst_zf:
            for item in src_zf.infolist():
                if item.filename == "task-export.json":
                    continue
                dst_zf.writestr(item, src_zf.read(item.filename))

    legacy_imp = client.post(
        "/api/v1/tasks/import",
        files={"file": ("legacy.zip", legacy_buf.getvalue(), "application/zip")},
        data={"parent_id": str(result["root_task_id"])},
    )
    assert legacy_imp.status_code == 201, legacy_imp.text
    legacy_res = legacy_imp.json()
    assert legacy_res["imported_tasks"] == 2
    assert legacy_res["imported_work_items"] == 1
    legacy_root = client.get(f"/api/v1/tasks/{legacy_res['root_task_id']}").json()
    assert legacy_root["parent_id"] == result["root_task_id"]
    assert legacy_root["title"] == "インポート元親タスク"
    assert legacy_root["status"] == "in_progress"
    assert legacy_root["priority"] == "high"


def test_import_task_invalid_zip_returns_400(client: TestClient) -> None:
    res = client.post(
        "/api/v1/tasks/import",
        files={"file": ("not_a_zip.zip", b"not zip content", "application/zip")},
    )
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "INVALID_ARCHIVE"
