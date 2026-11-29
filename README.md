# track-flow

複数の作業項目から構成されるタスクを階層的（単独・親子関係）に管理し、WBS（ガントチャート）による予算（予定）・実績の可視化および進捗管理を行うタスク管理ツールです。

---

## 1. アプリの概要

### 主な機能
- **タスク階層管理**: 単独タスクの作成、親子関係（多階層ツリー）の後付け設定・変更・解除、循環参照の自動防止。
- **作業項目 & WBS（予算・実績管理）**:
  - 作業項目ごとの予定開始/終了日（予算）と実績開始/終了日の管理。
  - タスク一覧画面では配下作業項目（子孫タスク含む）の最初〜最後の日付を SQL 再帰 CTE で自動集約し WBS 表示。
  - タスク詳細画面では予算（予定）バーのマウスドラッグ移動・左右端リサイズによる直感的なスケジュール調整（日／週／月スケール切替対応）。
- **Markdown 記述・サニタイズ済み HTML 表示**:
  - タスク概要・タスクコメント・作業項目詳細・作業項目コメントのすべてで Markdown 入力（編集／プレビュー／分割表示）と HTML 表示に対応。
  - **4 プラットフォーム互換**: GitHub (GFM / Alerts)、GitLab (Mermaid / KaTeX 数式)、MkDocs (Admonitions / 折りたたみ)、Docusaurus (Admonitions) に対応し、XSS 対策のため必ずサニタイズして描画。
- **添付ファイル重複管理 & ファイル管理画面**:
  - SHA-256 ハッシュによる Content-Addressable Storage（`data/uploads/<h[0:2]>/<h[2:4]>/<h>`）で物理ファイルを一意管理。
  - 同一作業項目への同一ファイル重複添付を拒否（`409 Conflict`）、別作業項目・別タスクでは既存物理ファイルを上書きせず再利用リンク。
  - 専用ファイル管理画面で参照元タスク・作業項目の確認、ダウンロード、未参照（孤立）ファイルの一括削除が可能。
- **データ エクスポート / インポート**:
  - 全データ＋添付ファイル実体を同梱した ZIP アーカイブ、またはメタデータのみの JSON 出力。
  - 事前検証（Dry-Run）付きの `merge`（ID リマッピング＋既存ファイル再利用）および `replace`（完全置換）インポートに対応。

### 技術スタック・ディレクトリ構成

| 領域 | 採用技術 |
| :--- | :--- |
| フロントエンド | React + TypeScript + Vite + Tailwind CSS v4 |
| バックエンド | Python 3.12+ / FastAPI / Pydantic v2 / SQLAlchemy 2.x / Alembic |
| データベース | SQLite（WAL モード・`PRAGMA foreign_keys = ON`） |
| テスト | pytest（バックエンド） / Vitest（フロントエンド） |

```text
track-flow/
├── docs/                  # 要件定義書・アーキテクチャ設計書
├── src/
│   ├── backend/           # FastAPI バックエンド（app/, alembic/, requirements.txt, pyproject.toml）
│   └── frontend/          # React + Tailwind CSS フロントエンド
├── tests/
│   ├── backend/           # pytest テストスイート
│   └── frontend/          # Vitest ユニットテスト（Markdown/XSS・WBS計算）
└── data/                  # SQLite DB・アップロードファイル格納先（.gitignore 対象）
```

---

## 2. 環境構築

### 前提条件
- Python 3.12 以上（`pip` が利用可能なこと）
- Node.js 20 以上（`npm` が利用可能なこと）
- （任意）SQLite CLI（`sqlite3`：物理バックアップ手順で使用）

### バックエンドのセットアップ
プロジェクトルートで仮想環境を有効化した上で、依存パッケージをインストールします。

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r src/backend/requirements-dev.txt
```

> テスト・Lint ツールを含めずアプリ実行のみ行う場合は `pip install -r src/backend/requirements.txt` を使用してください。

初回またはスキーマ更新時に Alembic マイグレーションを実行して SQLite データベースを作成します。

```bash
alembic -c src/backend/alembic.ini upgrade head
```

> デフォルトではプロジェクトルート配下の `data/track_flow.db` に DB ファイル、`data/uploads/` に添付ファイルが保存されます。
> 環境変数 `TRACK_FLOW_DATABASE_URL` や `TRACK_FLOW_UPLOAD_DIR` で保存先を変更できます。

### フロントエンドのセットアップ

```bash
npm --prefix src/frontend install
```

---

## 3. 起動方法

バックエンドとフロントエンドをそれぞれ別のターミナルで起動します。

### 1. バックエンド起動（ポート 8000）

```bash
uvicorn app.main:app --app-dir src/backend --reload --host 127.0.0.1 --port 8000
```

- ヘルスチェック: `http://127.0.0.1:8000/health`
- OpenAPI (Swagger UI): `http://127.0.0.1:8000/docs`

### 2. フロントエンド起動（ポート 5173）

```bash
npm --prefix src/frontend run dev
```

ブラウザで `http://localhost:5173` にアクセスして利用します（`/api` へのリクエストは自動的にバックエンドへプロキシされます）。

### Docker Compose でのデプロイ・起動（本番向け）

フロントエンドのビルド・Alembic マイグレーション・FastAPI 起動を 1 コンテナで実行します。ソースコードを変更した際は以下のコマンドのみで再ビルド＆デプロイできます。

```bash
docker compose up -d --build
```

- アプリ画面: `http://localhost:8010`（ポート変更時は `TRACK_FLOW_PORT=8080 docker compose up -d --build`）
- ヘルスチェック: `http://localhost:8010/health`
- 永続データ: ホストの `./data` ディレクトリを `/app/data` にマウントするため、再ビルド後も DB・添付ファイルは保持されます。
- 停止する場合: `docker compose down`

### テスト・Lint・ビルドの実行

```bash
# バックエンドテスト & Lint
pytest -c src/backend/pyproject.toml
ruff check --config src/backend/pyproject.toml src/backend tests/backend

# フロントエンドテスト・型チェック・本番ビルド
npm --prefix src/frontend test
npm --prefix src/frontend run typecheck
npm --prefix src/frontend run build
```

---

## 4. DB データのバックアップ・リストア方法

本ツールでは、**① アプリ標準の ZIP エクスポート／インポート機能** と **② SQLite 物理ファイル直接バックアップ** の 2 通りの方法を利用できます。添付ファイルとの整合性を自動検証できる **① を推奨** します。

### 方法 ①：アプリ標準機能（ZIP アーカイブ・推奨）

DB の全レコード（タスク・作業項目・コメント・添付メタデータ）と `data/uploads/` 配下の物理ファイルを一括で整合性チェック付きでバックアップ／リストアできます。

#### バックアップ（エクスポート）
- **画面から**: ナビゲーションの「インポート / エクスポート」画面を開き、「ZIP でエクスポート」をクリックして `track-flow-export-YYYYMMDD-HHMMSS.zip` を保存します。
- **コマンド（curl）から**:
  ```bash
  curl -o track-flow-backup-$(date +%Y%m%d-%H%M%S).zip \
    "http://127.0.0.1:8000/api/v1/export?format=zip"
  ```

#### リストア（インポート）
- **画面から**: 「インポート / エクスポート」画面でバックアップ ZIP を選択し、「事前検証（Dry-Run）」で件数・エラーを確認後、以下のいずれかのモードで「インポート実行」をクリックします。
  - **マージ追加 (`merge`)**: 既存データを残したまま追加復元（同一ファイルハッシュは重複保存せず再利用）。
  - **完全置換 (`replace`)**: 既存データをクリアし、バックアップ時点の状態へ完全復元。
- **コマンド（curl）から**:
  ```bash
  # 事前検証（Dry-Run）
  curl -X POST -F "file=@track-flow-backup.zip" \
    "http://127.0.0.1:8000/api/v1/import/validate"

  # 完全置換でリストア（マージする場合は mode=merge）
  curl -X POST -F "file=@track-flow-backup.zip" \
    "http://127.0.0.1:8000/api/v1/import?mode=replace"
  ```

---

### 方法 ②：SQLite 物理ファイル直接バックアップ／リストア

`track-flow` の SQLite DB は WAL モード（`track_flow.db` / `track_flow.db-wal` / `track_flow.db-shm`）で動作するため、稼働中の単純な `cp` は不整合の原因になります。必ず `sqlite3` の `.backup`（または `VACUUM INTO`）を使用してください。

#### バックアップ手順

```bash
BACKUP_DIR="backups/$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BACKUP_DIR"

# 1. SQLite の一貫性スナップショットを取得
sqlite3 data/track_flow.db ".backup '$BACKUP_DIR/track_flow.db'"

# 2. 添付ファイル実体をコピー
cp -a data/uploads "$BACKUP_DIR/uploads"
```

#### リストア手順

```bash
# 1. バックエンド（uvicorn）を必ず停止する

# 2. 既存 DB（WAL/SHM ファイル含む）とアップロード領域を退避または削除
rm -f data/track_flow.db data/track_flow.db-wal data/track_flow.db-shm
rm -rf data/uploads

# 3. バックアップから復元
mkdir -p data
cp "$BACKUP_DIR/track_flow.db" data/track_flow.db
cp -a "$BACKUP_DIR/uploads" data/uploads

# 4. スキーマバージョンを確認（必要に応じてマイグレーション適用）
alembic -c src/backend/alembic.ini upgrade head

# 5. バックエンドを再起動
```
