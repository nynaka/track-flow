from fastapi.testclient import TestClient


def test_wbs_banner_get_update_clear(client: TestClient) -> None:
    # Default when not set
    res = client.get("/api/v1/settings/wbs-banner")
    assert res.status_code == 200
    body = res.json()
    assert body["content"] == ""
    assert body["updated_at"] is None

    # Save banner markdown content
    put_res = client.put(
        "/api/v1/settings/wbs-banner",
        json={"content": "## 備忘録\n- 来週までに環境確認"},
    )
    assert put_res.status_code == 200
    updated = put_res.json()
    assert updated["content"] == "## 備忘録\n- 来週までに環境確認"
    assert updated["updated_at"] is not None

    # Persists across GET
    get_res = client.get("/api/v1/settings/wbs-banner")
    assert get_res.status_code == 200
    assert get_res.json()["content"] == "## 備忘録\n- 来週までに環境確認"

    # Clear banner with empty string
    clear_res = client.put("/api/v1/settings/wbs-banner", json={"content": ""})
    assert clear_res.status_code == 200
    assert clear_res.json()["content"] == ""


def test_wbs_banner_backup_roundtrip(client: TestClient) -> None:
    res = client.put("/api/v1/settings/wbs-banner", json={"content": "重要な共有メモ"})
    assert res.status_code == 200

    # Export JSON
    exp_res = client.get("/api/v1/export", params={"format": "json"})
    assert exp_res.status_code == 200
    bundle = exp_res.json()
    assert bundle["manifest"]["format_version"] == "2.6"
    assert bundle["manifest"]["counts"]["app_settings"] == 1
    assert any(
        s["key"] == "wbs_banner" and s["value"] == "重要な共有メモ"
        for s in bundle["data"]["app_settings"]
    )

    # Overwrite locally, then restore via replace import
    client.put("/api/v1/settings/wbs-banner", json={"content": "一時的な内容"})
    imp_res = client.post(
        "/api/v1/import",
        params={"mode": "replace"},
        files={"file": ("backup.json", exp_res.content, "application/json")},
    )
    assert imp_res.status_code == 200

    after = client.get("/api/v1/settings/wbs-banner").json()
    assert after["content"] == "重要な共有メモ"
