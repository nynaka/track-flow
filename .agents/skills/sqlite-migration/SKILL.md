---
name: sqlite-migration
description: >-
  SQLite データベースのテーブル設計・モデル変更・マイグレーションを行う際の標準手順。
  新しいテーブル追加、カラム変更、インデックス追加、Alembic マイグレーション作成時に使用する。
---

# SQLite スキーマ変更・マイグレーション手順

このスキルは、SQLite を使用する `track-flow` バックエンドで安全にスキーマ変更を行うための手順と注意点を定義します。

## SQLite・本プロジェクト特有の注意点

- **外部キー制約**: SQLite は接続ごとに `PRAGMA foreign_keys = ON` が必要。アプリ本体（`app/core/database.py`）では常に `ON` にする一方、`alembic/env.py` では `batch_alter_table`（`DROP TABLE` + `RENAME`）実行中に `ON DELETE CASCADE` で子テーブル行が消えないよう、マイグレーション中は `PRAGMA foreign_keys = OFF` とし、完了後に `PRAGMA foreign_keys = ON` + `PRAGMA foreign_key_check` を実行する構成を維持する。
- **親ディレクトリの自動作成**: 新規環境では `data/` ディレクトリが未作成の場合がある。`alembic/env.py` の `run_migrations_online()` で接続前に `ensure_sqlite_parent_dir(settings.database_url)` を呼ぶ構成を維持する。
- **ALTER TABLE の制限**: SQLite はカラム削除・制約追加・型変更に制約があるため、`env.py` の `render_as_batch=True` を前提に `with op.batch_alter_table("...") as batch_op:` を使用する。
- **`Base.metadata.create_all()` 併用時の冪等性**: 開発中に `uvicorn --reload` が動作していると、新規テーブルが `create_all()` で先に作成され、`alembic upgrade head` で `table ... already exists` エラーになる場合がある。新規テーブル作成マイグレーションでは `sa.inspect(op.get_bind()).get_table_names()` で存在チェックを入れること。
- **将来の DB 移行**: `AUTOINCREMENT` の乱用や SQLite 固有型への依存を避け、標準的な ORM 型定義を使用する。

## 実装ステップ

1. **モデル定義の更新（`src/backend/app/models/`）**
   - テーブル名、カラム型、NULL 許容、デフォルト値、外部キー（`ON DELETE CASCADE` / `SET NULL` / `RESTRICT`）、CHECK 制約、インデックスを定義する。
   - タイムスタンプ（`created_at`, `updated_at`）は `utcnow` を用いて既存モデルと統一する。
   - 新規モデルを作成した場合は、以下の 3 箇所すべてにインポートを追加する：
     - `src/backend/app/models/__init__.py`
     - `src/backend/app/main.py`
     - `src/backend/alembic/env.py`
2. **マイグレーションの作成・適用（`src/backend/alembic/versions/`）**
   - 連番リビジョン（例: `0003_add_notes_and_folders.py`）でマイグレーションスクリプトを作成する。
   - 既存テーブルへ `NOT NULL` カラムを追加する場合は、既存レコードへのバックフィル値（`server_default`）と新規レコードのデフォルト値の違いに注意する（例: `tasks.status` は既存行 `'in_progress'`、新規行 `'new'`）。
   - 適用確認: `.venv/bin/alembic -c src/backend/alembic.ini upgrade head`
3. **ロールバック / 再適用の確認**
   - `.venv/bin/alembic -c src/backend/alembic.ini downgrade -1` → `.venv/bin/alembic -c src/backend/alembic.ini upgrade head` がエラーなく通ることを確認する。
4. **データ入出力（エクスポート / インポート）の同期確認**
   - 新規テーブルやカラムを追加した場合は、`src/backend/app/schemas/transfer.py`・`services/transfer_service.py` の `format_version` 更新および旧バックアップの後方互換インポートを検討・実装する。

## 検証チェックリスト

- [ ] `alembic upgrade head` → `downgrade -1` → `upgrade head` がすべて成功する。
- [ ] 新規モデルが `models/__init__.py`・`main.py`・`alembic/env.py` に登録されている。
- [ ] テストスイート（`.venv/bin/pytest -c src/backend/pyproject.toml`）と Lint（`ruff check`）がすべて通る。
- [ ] ローカル DB ファイル（`data/*.db`）をコミット対象に含めていない。
