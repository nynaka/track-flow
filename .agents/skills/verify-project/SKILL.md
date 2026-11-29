---
name: verify-project
description: >-
  変更完了後にプロジェクト全体のテスト・Lint・ビルドを実行して品質を確認する標準手順。
  機能実装やバグ修正の仕上げ、PR 作成前の最終確認時に使用する。
---

# プロジェクト検証手順

このスキルは、変更後にバックエンド・フロントエンド・Docker 設定・ドキュメントの健全性を一括で確認するための手順を定義します。

## 検証ステップ

1. **DB マイグレーション検証（スキーマ変更時）**
   ```bash
   .venv/bin/alembic -c src/backend/alembic.ini upgrade head
   .venv/bin/alembic -c src/backend/alembic.ini downgrade -1
   .venv/bin/alembic -c src/backend/alembic.ini upgrade head
   ```
2. **バックエンド検証（Python / FastAPI）**
   ```bash
   .venv/bin/pytest -c src/backend/pyproject.toml
   .venv/bin/ruff check --config src/backend/pyproject.toml src/backend tests/backend
   ```
3. **フロントエンド検証（Vitest / TypeScript / Vite + Tailwind CSS v4）**
   ```bash
   npm --prefix src/frontend test
   npm --prefix src/frontend run typecheck
   npm --prefix src/frontend run build
   ```
4. **Docker / デプロイ構成検証（`Dockerfile` / `docker-compose.yml` 変更時）**
   ```bash
   docker compose config
   ```
   - 公開ポート（既定 `8010:8000`）と `./data:/app/data` のマウント設定が意図通りであることを確認する。
5. **ドキュメント・成果物チェック**
   - 機能追加・仕様変更がある場合、`docs/requirements.md`・`docs/architecture.md`・`README.md` に古い記述が残っていないか確認する。
   - ローカルの SQLite DB ファイル（`data/*.db`, `*.sqlite3`）、`.env`、デバッグ用 `print` / `console.log`、不要な一時ファイルが混入していないか点検する。

## 失敗時の対応

- エラーが発生した場合は、原因を特定して修正した後、該当する検証ステップを再実行してグリーンになることを確認する。
- 環境未構築などでスキップした項目がある場合は、完了報告時にその旨を明記する。
