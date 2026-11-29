---
name: fastapi-endpoint
description: >-
  FastAPI バックエンドで新しい API エンドポイントを追加・修正する際の標準手順。
  タスク CRUD などの API 実装、Pydantic スキーマ作成、ルーター登録、pytest によるテスト作成を行うときに使用する。
---

# FastAPI エンドポイント実装手順

このスキルは、`track-flow` バックエンド（`src/backend/`）に API エンドポイントを追加・変更する際の標準ワークフロー（TDD ベース）を定義します。

## 前提確認

1. 既存のコード構成（`src/backend/app/api/`, `schemas/`, `models/`, `services/`）と `tests/backend/` のフィクスチャ（`conftest.py`）を確認し、命名規則・依存性注入（`Depends(get_db)`）・レスポンス形式を踏襲する。
2. DB スキーマの変更が必要な場合は、先に `sqlite-migration` スキルを参照してモデル・マイグレーションを整える。
3. 新たな Python パッケージが必要な場合は `src/backend/requirements.txt`（テスト・Lint 用は `requirements-dev.txt`）に追記する。

## 実装ステップ（TDD）

1. **テスト先行作成（`tests/backend/` — Red）**
   - `TestClient` フィクスチャを用い、正常系・異常系（`400` / `404` / `409` / `422` 等）のテストを先に記述する。
   - `.venv/bin/pytest -c src/backend/pyproject.toml` を実行し、期待通りの理由でテストが失敗（Red）することを確認する。
2. **スキーマ定義（`src/backend/app/schemas/`）**
   - リクエスト用（`Create`, `Update`）とレスポンス用（`Summary`, `Read`, `Detail`）の Pydantic v2 モデルを定義する。
   - 必須項目、デフォルト値、文字数制限、`StrEnum` / `Literal` 等のバリデーション制約を明示する。
3. **ビジネスロジック実装（`src/backend/app/services/`）**
   - DB 操作、循環参照チェック、権限・整合性検証などの業務ルールをサービス層に実装する。
   - エラー時は生の `HTTPException` ではなく、`app/core/exceptions.py` の `AppError(status_code=..., code=..., message=..., details=...)` を送出して統一エラー形式を維持する。
4. **ルーター実装・登録（`src/backend/app/api/` & `app/main.py`）**
   - `APIRouter` を使用し、`response_model`、`status_code`（作成 `201`、削除 `204` 等）、`summary` を設定する。
   - 新規ルーターは `src/backend/app/main.py` の `cfg.api_prefix`（`/api/v1`）配下に、SPA フォールバックルートより前で登録する。
5. **テスト・Lint 実行（Green）**
   - `.venv/bin/pytest -c src/backend/pyproject.toml` ですべてのテストが通過することを確認する。
   - `.venv/bin/ruff check --config src/backend/pyproject.toml src/backend tests/backend`（1 行 100 文字以内）でエラーが出ないことを確認する。

## 検証チェックリスト

- [ ] 正常系・異常系（400/404/409/422）の pytest テストを追加し、全件通過する。
- [ ] `ruff check` で警告・エラーが 0 件である。
- [ ] エクスポート／インポート対象のデータに変更がある場合、`transfer_service.py` と `test_transfer.py` も更新した。
- [ ] OpenAPI スキーマ（`/docs` / `/openapi.json`）に意図したパス・スキーマが反映されている。
