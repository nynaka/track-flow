# AGENTS.md - track-flow 開発ガイドライン

このファイルは、`track-flow`（タスク管理・WBS・カンバン・Markdown ノートツール）開発時に AI エージェントが常に遵守すべきルールとプロジェクト構成を定義します。

## プロジェクト概要

- **プロジェクト名**: track-flow
- **バックエンド**: Python 3.12+ / FastAPI / Pydantic v2 / SQLAlchemy 2.x / Alembic
- **データベース**: SQLite（WAL モード、`PRAGMA foreign_keys = ON`。将来の PostgreSQL 等への移行を見据え ORM 経由でアクセス）
- **フロントエンド**: React + TypeScript + Vite + Tailwind CSS v4（`lucide-react` / `unified` / `mermaid` / `katex`）
- **デプロイ**: Docker（マルチステージビルド）+ Docker Compose（`docker compose up -d --build`、既定ポート `localhost:8010`）

## ディレクトリ構成

```text
track-flow/
├── AGENTS.md                       # 本ファイル（プロジェクト共通ルール）
├── README.md                       # セットアップ・起動・デプロイ・バックアップ手順
├── Dockerfile                      # マルチステージビルド（Node + Python/FastAPI）
├── docker-compose.yml              # 本番デプロイ定義（8010:8000、./data 永続化）
├── .dockerignore
├── .agents/
│   └── skills/                     # 作業種別ごとの標準手順（Skills）
├── docs/
│   ├── requirements.md             # 要件定義書
│   └── architecture.md             # アーキテクチャ・詳細設計書
├── src/
│   ├── backend/                    # FastAPI バックエンド
│   │   ├── requirements.txt        # 実行用依存関係
│   │   ├── requirements-dev.txt    # 開発・テスト・Lint 用依存関係（-r requirements.txt）
│   │   ├── pyproject.toml          # pytest / ruff 設定（line-length = 100）
│   │   ├── alembic.ini
│   │   ├── alembic/                # DB マイグレーション
│   │   └── app/
│   │       ├── main.py             # FastAPI 初期化・ルーター登録・SPA 静的配信
│   │       ├── core/               # 設定・DB 接続（PRAGMA）・統一エラーハンドラ
│   │       ├── models/             # ORM モデル（task, work_item, comment, file, note）
│   │       ├── schemas/            # Pydantic 入出力スキーマ
│   │       ├── api/                # FastAPI ルーター
│   │       └── services/           # ビジネスロジック
│   └── frontend/                   # React + TypeScript + Tailwind CSS v4
│       ├── package.json
│       ├── vite.config.ts
│       └── src/
│           ├── api/                # REST API クライアント（client.ts）
│           ├── types/              # TypeScript 型定義（api.ts）
│           ├── utils/              # markdown, wbs, taskStatus, noteTree
│           ├── components/         # Layout, WbsGantt, MarkdownView/Editor, TaskStatusBadge 等
│           └── pages/              # TaskListPage, OtherTaskListPage, TaskDetailPage, NotesPage, FilesPage, TransferPage
├── tests/
│   ├── backend/                    # pytest テストスイート
│   └── frontend/                   # Vitest ユニットテスト
└── data/                           # ローカル SQLite DB・添付ファイル（.gitignore 対象）
```

## 開発・検証・デプロイコマンド

すべてプロジェクトルートから実行する。

- **Python 依存インストール**: `pip install -r src/backend/requirements-dev.txt`（実行のみは `requirements.txt`、`pip install -e` は不要）
- **DB マイグレーション**: `.venv/bin/alembic -c src/backend/alembic.ini upgrade head`
- **バックエンド起動（開発）**: `uvicorn app.main:app --app-dir src/backend --reload --host 127.0.0.1 --port 8000`
- **バックエンドテスト**: `.venv/bin/pytest -c src/backend/pyproject.toml`
- **Python Lint**: `.venv/bin/ruff check --config src/backend/pyproject.toml src/backend tests/backend`
- **フロントエンド依存インストール**: `npm --prefix src/frontend install`
- **フロントエンド起動（開発）**: `npm --prefix src/frontend run dev`
- **フロントエンドテスト**: `npm --prefix src/frontend test`
- **フロントエンド型チェック**: `npm --prefix src/frontend run typecheck`
- **フロントエンド本番ビルド**: `npm --prefix src/frontend run build`
- **Docker デプロイ / 更新**: `docker compose up -d --build`（`http://localhost:8010`）

## コーディング・設計ルール

### 全般・開発プロセス
- **テスト駆動開発（TDD）**: 新機能追加や仕様変更では、まず失敗するテスト（Red）を作成・確認し、最小限の実装でテストを通過させ（Green）、その後リファクタリング・全体検証を行う。
- **ドキュメントの役割分離と同期**: 要件は `docs/requirements.md`、詳細設計は `docs/architecture.md` に記録し、仕様変更や実装完了時に乖離を残さない。
- 変更は最小限かつ目的に沿った範囲に留め、関連しない既存コードのリファクタリングを混ぜない。
- 機密情報（API キー、パスワード等）やローカルの SQLite DB ファイル（`*.db`, `*.sqlite3`）をコミットしない。
- 日本語でコメント・ドキュメントを書く場合は簡潔かつ明確にする。

### バックエンド（Python / FastAPI）
- **型ヒント**: すべての関数・メソッドの引数と戻り値に型ヒントを記述する。
- **責務分離**: ルーター（`api/`）に複雑なビジネスロジックや直接の SQL を書かず、`services/` に分離する。
- **バリデーション**: リクエスト・レスポンスは必ず Pydantic スキーマ（`schemas/`）で定義し、ORM モデルをそのまま返却しない。
- **エラーハンドリング**: `app/core/exceptions.py` の `AppError` を使い、適切な HTTP ステータスコード（`400`, `404`, `409`, `413`, `422`）と一貫した JSON 形式（`{"error": {"code", "message", "details"}}`）を返す。
- **バックアップ互換性**: 新規テーブルやカラムを追加した際は、`transfer_service.py`（ZIP / JSON エクスポート・インポート）の `format_version` 更新および旧バージョンバックアップとの後方互換を必ず検討・反映する。
- **SPA 配信との共存**: `app/main.py` の SPA catch-all ルートは最後に登録し、`/api/*` が誤って `index.html` へフォールバックしない状態を維持する。

### データベース（SQLite）
- SQLite 固有の構文や挙動に強く依存するクエリを避け、将来別の RDB へ移行しやすい設計を心がける。
- 外部キー制約を有効化する（接続時に `PRAGMA foreign_keys = ON`・`WAL`・`busy_timeout` を自動設定）。
- 初回起動・マイグレーション時に親ディレクトリ（`data/`）がなくても動作するよう `ensure_sqlite_parent_dir()` を維持する。
- スキーマ変更時は既存データへの影響を確認し、Alembic マイグレーション（SQLite では `render_as_batch=True`）を最新に保つ。

### フロントエンド（React / TypeScript / Tailwind CSS v4）
- スタイリングは原則 Tailwind CSS のユーティリティクラスを使用し、動的クラス名結合（`bg-${color}-500`）は禁止し完全な静的クラス名マッピングを使う。
- レスポンシブ対応（モバイル〜デスクトップ）と基本的なアクセシビリティ（セマンティック HTML、フォーカスリング、`aria-label`、ドラッグ操作のキーボード／セレクト代替手段）を意識する。
- タスクの 5 ステータス（新規 / 進行中 / 完了 / 中断 / 先送り）の色・ラベルは `src/frontend/src/utils/taskStatus.ts` と `TaskStatusBadge.tsx` で一元管理する。
- Markdown / Mermaid の描画・編集は必ず共通コンポーネント（`MarkdownView.tsx` / `MarkdownEditor.tsx`）を再利用し、XSS サニタイズ漏れを防ぐ。

## 利用可能な Skills（`.agents/skills/`）

定型作業を行う際は、対応するスキルを参照して手順通りに進めてください。

- `fastapi-endpoint`: FastAPI の API エンドポイント追加・修正手順（TDD・統一エラー形式含む）
- `sqlite-migration`: SQLite スキーマ変更・Alembic マイグレーション手順（冪等性・バッチモード注意点含む）
- `tailwind-ui`: Tailwind CSS / React を用いた UI コンポーネント・画面実装手順
- `verify-project`: テスト・Lint・型チェック・ビルド・Docker 設定による総合動作確認手順
