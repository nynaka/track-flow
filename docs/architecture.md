# track-flow アーキテクチャ設計書

本ドキュメントは、[要件定義書](./requirements.md) および追加要件（ファイル管理画面・データインポート/エクスポート・ハッシュベースのファイル重複管理・タスクステータス管理と一覧画面分割・ノート機能）に基づき、`track-flow` のシステムアーキテクチャ・データ設計・API 設計・主要処理フローを定義します。

---

## 1. システム全体構成

### 1.1 アーキテクチャ図

```mermaid
flowchart LR
    subgraph Client["フロントエンド (SPA)"]
        UI["Tailwind CSS + React / TypeScript"]
        WBS["WBS / ガント操作モジュール"]
        MD["Markdown レンダラ + サニタイザ"]
    end

    subgraph Server["バックエンド (Python / FastAPI)"]
        API["API ルーター層 (api/)"]
        SCH["Pydantic スキーマ (schemas/)"]
        SVC["サービス層 (services/)"]
        MDL["ORM モデル層 (models/)"]
    end

    subgraph Storage["永続化層"]
        DB[("SQLite (data/track_flow.db)")]
        FS["ファイルストレージ (data/uploads/)"]
    end

    UI --> API
    WBS --> API
    MD --> UI
    API --> SCH
    API --> SVC
    SVC --> MDL
    MDL --> DB
    SVC --> FS
```

### 1.2 採用技術スタック

| レイヤー | 採用技術 | 選定理由 |
| :--- | :--- | :--- |
| **フロントエンド** | React + TypeScript + Vite + Tailwind CSS | WBS バーの滑らかなドラッグ/リサイズ操作、リアルタイム Markdown プレビュー、複数画面（タスク・ファイル管理・データ入出力）の状態管理に適しているため。 |
| **バックエンド** | Python 3.12+ / FastAPI / Pydantic v2 | 型安全な REST API 設計、OpenAPI 自動生成、非同期 I/O・ファイルストリーミング処理の実装容易性。 |
| **ORM / マイグレーション** | SQLAlchemy 2.x + Alembic | 将来的な PostgreSQL 等への移行を見据えた標準 ORM。SQLite 向け `render_as_batch=True` を適用。 |
| **データベース** | SQLite（WAL モード、`PRAGMA foreign_keys = ON`） | 単一ファイルでローカル運用が容易。将来的に接続 URL 変更と軽微な調整で RDB 移行可能。 |
| **ファイルストレージ** | ローカルディスク（Content-Addressable 配置） | SHA-256 ハッシュ単位で物理ファイルを一意管理し、重複保存・上書きを防止。 |
| **デプロイ / コンテナ** | Docker（マルチステージビルド）+ Docker Compose | Node ビルド成果物を Python ランタイムへ同梱し、FastAPI から SPA と API を単一ポート（既定 `8010:8000`）で配信。`docker compose up -d --build` で即時更新。 |

---

## 2. ディレクトリ構成

`AGENTS.md` のガイドラインに準拠した構成とする。

```text
track-flow/
├── AGENTS.md
├── README.md
├── Dockerfile                   # マルチステージビルド（Node + Python/FastAPI）
├── docker-compose.yml           # 本番デプロイ定義（既定ポート 8010:8000、./data 永続化）
├── .dockerignore
├── docs/
│   ├── requirements.md          # 要件定義書
│   └── architecture.md          # 本設計書
├── src/
│   ├── backend/
│   │   ├── requirements.txt     # 実行用 Python 依存関係
│   │   ├── requirements-dev.txt # 開発・テスト・Lint 用依存関係（-r requirements.txt）
│   │   ├── pyproject.toml       # pytest / ruff 設定
│   │   ├── alembic.ini
│   │   ├── alembic/             # DB マイグレーション（0001〜0003）
│   │   └── app/
│   │       ├── main.py          # FastAPI アプリ初期化・ルーター登録・SPA 静的配信
│   │       ├── core/
│   │       │   ├── config.py    # 環境設定（DBパス、アップロード上限、SPA 配信パス等）
│   │       │   ├── database.py  # SQLAlchemy Engine/Session, PRAGMA, 親ディレクトリ自動作成
│   │       │   └── exceptions.py # 統一エラーレスポンスハンドラ
│   │       ├── models/          # ORM モデル（task, work_item, comment, file, note）
│   │       ├── schemas/         # Pydantic 入出力スキーマ
│   │       ├── services/        # ビジネスロジック（task, work_item, wbs, file, note, transfer）
│   │       └── api/             # FastAPI ルーター（tasks, work_items, comments, files, notes, transfer）
│   └── frontend/
│       ├── package.json
│       ├── vite.config.ts
│       └── src/
│           ├── api/             # API クライアント（client.ts）
│           ├── types/           # TypeScript 型定義（api.ts）
│           ├── utils/           # markdown.ts, wbs.ts, taskStatus.ts, noteTree.ts
│           ├── components/      # Layout, WbsGantt, MarkdownView/Editor, TaskStatusBadge, WorkItemModal
│           └── pages/           # TaskListPage, OtherTaskListPage, TaskDetailPage, NotesPage, FilesPage, TransferPage
├── tests/
│   ├── backend/                 # pytest テストスイート（models, tasks_wbs, work_items_comments, files, notes, transfer, spa_serving）
│   └── frontend/                # Vitest ユニットテスト（markdown, wbs, taskStatus, noteTree）
└── data/                        # .gitignore 対象（Docker 時は /app/data へマウント）
    ├── track_flow.db            # SQLite DB
    └── uploads/                 # ハッシュ配置された添付ファイル実体
```

---

## 3. データベース設計

### 3.1 ER 図

物理ファイル（`stored_files`）と作業項目への紐づけ（`work_item_attachments`）を分離し、多対多のリンク構造とする。

```mermaid
erDiagram
    tasks ||--o{ tasks : "parent_id"
    tasks ||--o{ work_items : "task_id"
    tasks ||--o{ task_comments : "task_id"
    work_items ||--o{ work_item_comments : "work_item_id"
    work_items ||--o{ work_item_attachments : "work_item_id"
    stored_files ||--o{ work_item_attachments : "file_id"
    note_folders ||--o{ note_folders : "parent_id"
    note_folders ||--o{ notes : "folder_id"

    tasks {
        int id PK
        int parent_id FK
        string title
        text description
        string status
        datetime created_at
        datetime updated_at
    }

    work_items {
        int id PK
        int task_id FK
        string title
        text description
        date planned_start_date
        date planned_end_date
        date actual_start_date
        date actual_end_date
        int sort_order
        datetime created_at
        datetime updated_at
    }

    stored_files {
        int id PK
        string sha256_hash UK
        string stored_path UK
        string original_filename
        string content_type
        int file_size
        datetime created_at
    }

    work_item_attachments {
        int id PK
        int work_item_id FK
        int file_id FK
        string display_filename
        text description
        datetime created_at
        datetime updated_at
    }

    task_comments {
        int id PK
        int task_id FK
        text body
        datetime created_at
        datetime updated_at
    }

    work_item_comments {
        int id PK
        int work_item_id FK
        text body
        datetime created_at
        datetime updated_at
    }

    note_folders {
        int id PK
        int parent_id FK
        string name
        datetime created_at
        datetime updated_at
    }

    notes {
        int id PK
        int folder_id FK
        string title
        text content
        datetime created_at
        datetime updated_at
    }
```

### 3.2 テーブル詳細と制約

#### `tasks`
- `parent_id`: `tasks.id` への外部キー（`ON DELETE SET NULL` により、親削除時に子タスクを単独タスクへ安全に昇格。設定により変更可）。
- `status`: `VARCHAR(32) NOT NULL DEFAULT 'new'`。タスクの進捗状態を表す。
  - CHECK 制約: `status IN ('new', 'in_progress', 'completed', 'on_hold', 'deferred')`
  - 既存データマイグレーション方針: 既存レコードは WBS 一覧から突然消えないよう移行時に `'in_progress'` を設定し、以降の新規作成時のデフォルト値は `'new'` とする（詳細は「8. タスクステータス管理・一覧画面分割の要件および設計」参照）。
- `priority`: `VARCHAR(16) NOT NULL DEFAULT 'normal'`。優先度（`'highest'` / `'high'` / `'normal'` / `'low'`）。
  - CHECK 制約: `priority IN ('highest', 'high', 'normal', 'low')`
- インデックス: `idx_tasks_parent_id (parent_id)`, `idx_tasks_status (status)`, `idx_tasks_priority (priority)`。

#### `work_items`
- `task_id`: `tasks.id` への外部キー（`ON DELETE CASCADE`）。
- `priority`: `VARCHAR(16) NOT NULL DEFAULT 'normal'`。優先度（`'highest'` / `'high'` / `'normal'` / `'low'`）。
- CHECK 制約:
  - `(planned_start_date IS NULL OR planned_end_date IS NULL OR planned_start_date <= planned_end_date)`
  - `(actual_start_date IS NULL OR actual_end_date IS NULL OR actual_start_date <= actual_end_date)`
  - `priority IN ('highest', 'high', 'normal', 'low')`
- インデックス: `idx_work_items_task_id_order (task_id, sort_order)`, `idx_work_items_priority (priority)`。
- 並び替え API: `PATCH /api/v1/tasks/{task_id}/work-items/reorder` で配下作業項目の `sort_order` を一括更新する（WBS 行ドラッグ＆ドロップ用）。
- バックアップ互換性: `format_version: "1.4"` で `tasks`・`work_items` の `priority` を出力し、`1.0`〜`1.3` の旧バックアップは `priority: "normal"` に補完して取り込む。
- `tasks.archive_state`（マイグレーション `0007_add_task_archive_state`）: `VARCHAR(16) NOT NULL DEFAULT 'active'`（CHECK 制約: `'active'`, `'archive'`, `'deep_archive'`、インデックス `idx_tasks_archive_state`）。タスクのステータスとは独立した格納先を表し、`format_version: "1.6"` で出力・復元する（旧バージョン `"1.0"`〜`"1.5"` は `"active"` で補完）。
- `tasks.sort_order`（マイグレーション `0008_add_task_sort_order`）: `INTEGER NOT NULL DEFAULT 0`（インデックス `idx_tasks_sort_order`）。WBS およびカンバンボード各入れ物内の表示順を保持し、`PATCH /api/v1/tasks/reorder` で部分集合のスロット置換により他グループの順序を保ちながら一括更新する（バックアップ `format_version: "1.7"` 対象）。

#### `stored_files`（物理ファイル実体）
- `sha256_hash`: `VARCHAR(64) NOT NULL UNIQUE`（小文字 hex の SHA-256 ダイジェスト）。
- `stored_path`: `VARCHAR(255) NOT NULL UNIQUE`（`data/uploads/` からの相対パス。例: `ab/cd/<sha256>`）。
- `original_filename`: 初回アップロード時のファイル名（管理画面での標準表示名）。
- `description`: `TEXT NOT NULL DEFAULT ''`（アップロードファイル自体に紐づく説明文。Markdown 対応、`PATCH /api/v1/files/{file_id}` で更新可能、バックアップ `format_version: "1.5"` 対象）。
- `content_type`: MIME タイプ。
- `file_size`: バイト数（`INTEGER NOT NULL`）。

#### `work_item_attachments`（作業項目とファイルのリンク）
- `work_item_id`: `work_items.id` への外部キー（`ON DELETE CASCADE`）。
- `file_id`: `stored_files.id` への外部キー（`ON DELETE RESTRICT`：参照が残っている物理ファイルの誤削除を DB レベルで防止）。
- **重複防止ユニーク制約**: `UNIQUE(work_item_id, file_id)` — **同一作業項目への同一ファイル重複添付を DB レベルでも厳格に拒否**する。
- `display_filename`: その作業項目上での表示ファイル名（アップロード時のファイル名を保持）。
- `description`: その作業項目におけるファイルの簡単な説明（同じ物理ファイルでも、異なる作業項目ごとに別の説明文を付与できる）。

#### `task_comments` / `work_item_comments`
- 親エンティティ削除時に `ON DELETE CASCADE`。
- インデックス: それぞれ `(task_id, created_at)`、`(work_item_id, created_at)`。

#### `note_folders`（ノートフォルダ）
- `parent_id`: `note_folders.id` への自己参照外部キー（`ON DELETE CASCADE`：親フォルダ削除時に配下の全子孫フォルダを再帰削除。ルート直下は `NULL`）。
- `name`: `VARCHAR(255) NOT NULL`。
- インデックス: `idx_note_folders_parent_id (parent_id)`。

#### `notes`（ノート）
- `folder_id`: `note_folders.id` への外部キー（`ON DELETE CASCADE`：所属フォルダ削除時に配下のノートを一括削除。ルート直下は `NULL`）。
- `title`: `VARCHAR(255) NOT NULL`（ツリービューに表示する表題）。
- `content`: `TEXT NOT NULL DEFAULT ''`（Markdown 本文）。
- インデックス: `idx_notes_folder_id (folder_id)`。

### 3.3 SQLite 接続設定
- SQLAlchemy の `connect` イベントフックで毎回以下を実行する：
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;`（読み書きの並行性向上）
  - `PRAGMA busy_timeout = 5000;`
- 初回起動・初回マイグレーション時に格納ディレクトリ（`data/`）が存在しない場合でもエラーにならないよう、アプリ本体（`database.py`）および `alembic/env.py` の双方で `ensure_sqlite_parent_dir()` を呼び出して親ディレクトリを自動作成する。

---

## 4. 添付ファイルの重複管理・ストレージ設計

### 4.1 物理ファイル保存ルール（Content-Addressable Storage）
- アップロードされたファイルは、元ファイル名ではなく **SHA-256 ハッシュ値** を用いて配置する。
  - 保存先例: `data/uploads/<hash[0:2]>/<hash[2:4]>/<hash>`
- 利点：
  - パストラバーサル攻撃やファイル名文字化け・衝突を構造的に排除できる。
  - 既存ファイルと同一ハッシュの場合は物理ディスクへの書き込み・上書きを一切行わない。

### 4.2 アップロード処理フロー

```mermaid
flowchart TD
    A["アップロード受信 (work_item_id, file, description)"] --> B["チャンク読込しつつ一時ファイルへ書出 & SHA-256計算"]
    B --> C{"サイズ上限超過?"}
    C -- Yes --> C1["一時ファイル削除 / 413 Payload Too Large"]
    C -- No --> D{"stored_files に同一 sha256 が存在?"}

    D -- Yes --> E{"同一 work_item_id に既にリンク済?"}
    E -- Yes --> E1["一時ファイル削除 / 409 Conflict で拒否"]
    E -- No --> F["一時ファイル削除 (既存物理ファイルは上書きしない)"]
    F --> G["work_item_attachments に新規リンク作成 (既存 file_id を参照)"]
    G --> H["201 Created (deduplicated: true)"]

    D -- No --> I["一時ファイルを data/uploads/xx/yy/hash へアトミック移動"]
    I --> J["stored_files 登録 + work_item_attachments 登録"]
    J --> K["201 Created (deduplicated: false)"]
```

### 4.3 競合・整合性対策
- **同時アップロード競合**: 異なる作業項目へ同時に同じファイルがアップロードされた場合、`stored_files.sha256_hash` の UNIQUE 制約違反（`IntegrityError`）をキャッチし、既存 `stored_files` レコードを再取得してリンク作成へフォールバックする。
- **リンク解除と物理削除の分離**:
  - 作業項目画面からの「添付削除」は `work_item_attachments` のレコードのみを削除する。他のタスク・作業項目からのリンクには一切影響しない。
  - 参照数（`reference_count`）が `0` になった物理ファイルは「未参照ファイル（孤立ファイル）」としてファイル管理画面で確認・削除（または一括クリーンアップ）できる。

---

## 5. ファイル管理画面の設計

アップロード済みの全物理ファイル（`stored_files`）を一元管理する専用画面を設ける。

### 5.1 提供機能
1. **ファイル一覧・検索・フィルタ**:
   - ファイル名、SHA-256（先頭短縮表示＋コピー）、サイズ、MIME タイプ、登録日時、**参照数（リンクされている作業項目数）**を一覧表示。
   - キーワード検索、MIME 種別フィルタ、「未参照ファイル」フィルタ、「フォルダ未割当てファイル」フィルタ。
2. **参照元（リンク先）の可視化**:
   - 各ファイルがどのタスク・どの作業項目からリンクされているか（タスク名 → 作業項目名 → 説明文）を展開表示し、該当タスク詳細へ直接遷移できる。
3. **既存ファイルの再利用リンク**:
   - タスク詳細画面および作業項目詳細モーダル／別ウィンドウの添付 UI から、共通コンポーネント `FilePickerField` / `FilePickerModal` を用いて、フォルダツリー・パンくずリスト・検索機能（全フォルダ横断／現在フォルダ配下限定）を備えたダイアログ経由でアップロード済みファイルを選択しリンクできる。
4. **プレビュー・ダウンロード**:
   - 画像（PNG/JPEG/WebP/SVG は安全対策の上）やテキスト・PDF のダウンロード（基本は `Content-Disposition: attachment`）。
5. **安全な削除・孤立ファイル整理**:
   - 参照数が `1` 以上のファイルは通常削除をブロック（誤って他タスクのリンクを壊すことを防止）。必要な場合は参照元一覧を確認の上、リンクを解除するか「参照リンクごと強制削除（確認モーダル必須）」を選択可能とする。
   - 参照数 `0` の未参照ファイルは個別削除および「未使用ファイルを一括削除」が可能。削除時は DB レコード削除後に物理ファイルを削除する。

---

## 6. データエクスポート・インポート設計

ローカル環境間の移行、バックアップ、別環境への復元を目的として、全登録データと添付ファイルを可搬性の高い形式で入出力する。

### 6.1 エクスポート形式

用途に応じて 2 モードを提供する。

1. **フルアーカイブ（ZIP 形式・推奨）**: `track-flow-export-YYYYMMDD-HHMMSS.zip`
   ```text
   track-flow-export-20261124-220000.zip
   ├── manifest.json        # フォーマットバージョン、出力日時、件数、チェックサム
   ├── data.json            # tasks, work_items, comments, stored_files, work_item_attachments, task_attachments, note_folders, notes
   └── files/
       └── <sha256_hash>    # 物理ファイル実体（重複なし）
   ```
2. **メタデータのみ（JSON 形式）**: 添付ファイル実体を除いた `data.json` のみの軽量エクスポート（構成確認・テキストバックアップ用）。

#### `manifest.json` 構造例
```json
{
  "format_version": "1.3",
  "app": "track-flow",
  "exported_at": "2026-11-24T22:00:00+09:00",
  "includes_files": true,
  "counts": {
    "tasks": 12,
    "work_items": 45,
    "task_comments": 18,
    "work_item_comments": 30,
    "stored_files": 8,
    "work_item_attachments": 14,
    "task_attachments": 4,
    "note_folders": 5,
    "notes": 20
  }
}
```
> **後方互換性**: `format_version: "1.1"` から `data.json` の各タスクに `status` フィールドを含め、`"1.2"` から `note_folders`・`notes` を、`"1.3"` から `task_attachments` を含める。旧バージョン（`"1.0"` / `"1.1"` / `"1.2"`）のバックアップで未存在のフィールドがある場合は、インポート時にデフォルト値（`status = "in_progress"`, `task_attachments = []`, `note_folders = []`, `notes = []`）を補完して安全に取り込めるようにする。

### 6.2 インポート処理設計

#### インポートモード
- **マージ追加（`merge`・デフォルト）**: 既存データを保持したままインポートデータを追加する。
  - タスク・作業項目・コメントは新規 ID を採番し、インポート内の `parent_id` / `task_id` / `work_item_id` の参照関係を **ID リマッピングテーブル**で維持して復元する。
  - 添付ファイルは `sha256_hash` で照合し、既存環境に同一ハッシュのファイルが存在すれば**上書きせず既存 `stored_files` へリンク**する。
- **完全置換（`replace`）**: 確認操作の上、既存の全データ（および必要に応じて未参照ファイル）をクリアしてからインポートデータで再構築する。

#### 検証・安全性（インポート処理フロー）
1. **ZIP 安全性検証**: ZIP ボム対策として展開総サイズ上限・エントリ数上限・パストラバーサル（`..` を含むパス）をチェック。
2. **スキーマ・整合性検証（Dry-Run 対応）**:
   - `manifest.json` の `format_version` 互換性チェック。
   - Pydantic による全レコードの型・日付整合性検証。
   - タスク親子関係の循環参照チェック。
   - 同一作業項目内での `file_id`（ハッシュ）重複チェック。
   - ZIP 内 `files/<sha256>` の実ファイルハッシュ再計算による改ざん・破損検知。
3. **トランザクション実行**:
   - DB 投入は単一トランザクション内で実行し、途中でエラーが発生した場合はすべてロールバックする。
   - 物理ファイルは一時領域で検証後に未存在ハッシュのみ `data/uploads/` へ配置し、ロールバック時は新規配置分を掃除する。

---

## 7. WBS・Markdown の詳細設計

### 7.1 WBS 期間集計（タスク一覧画面）
- タスク一覧・WBS 画面では、**ステータスが「進行中（`in_progress`）」のタスクのみ**を表示対象とする。
- 各タスクについて「配下の最初の開始日（MIN）」〜「配下の最後の終了日（MAX）」を算出する。
- SQLite の再帰 CTE（`WITH RECURSIVE`）を用い、子タスクが存在する場合は子孫タスク配下の作業項目も含めて 1 クエリで集計する（N+1 回避）。
  - 予定期間: `MIN(planned_start_date)` 〜 `MAX(planned_end_date)`
  - 実績期間: `MIN(actual_start_date)` 〜 `MAX(actual_end_date)`
  - 進捗率（`progress`）: 配下作業項目の予定日数（未設定時はウェイト 1）による加重平均（0〜100%、作業項目 0 件時は `null`）
  - 子タスクに「完了」など進行中以外のステータスが混在する場合でも、親タスク全体の計画・実績期間（特に完了済み子タスクの実績）を正確に可視化するため、集計自体は全配下タスクの作業項目を対象とする。
- タスク詳細画面での予算バー操作（ドラッグ移動・左右リサイズ）は、`PATCH /api/v1/work-items/{id}/schedule` で `planned_start_date` / `planned_end_date` を更新し、画面側は楽観的更新＋失敗時ロールバックを行う。
- **イナズマ線（進捗線）**: `WbsGantt.tsx` 上で `computeLightningLine()`（`src/frontend/src/utils/wbs.ts`）により基準日（デフォルト＝今日、変更可）と各行の予定バー上の進捗位置を結ぶ SVG オーバーレイを描画する（表示 ON/OFF トグル付き）。過去の完了済み（100%）および未来の未着手（0%）は基準日ライン上を通過する。
- **項目名列の視認性と幅リサイズ**: `WbsGantt.tsx` の項目名列は 1 行目を項目名専用（`title` ツールチップ付き）、2 行目にバッジ類・サブ情報・進捗率・添付/コメント数を配置し、タイムラインとの境界スプリッターで幅をドラッグ／キーボード調整できる（`clampWbsLabelWidth()` で `180px`〜`560px` にクランプし、`localStorage` に保持）。
- バックアップフォーマット（`transfer_service.py`）は `format_version = "1.8"` で `work_items.progress` を出力し、旧バージョン（`1.0`〜`1.7`）インポート時は `0` にフォールバックする。

### 7.2 循環参照防止アルゴリズム
- タスクの `parent_id` 更新時、`task_service.py` にて以下を検証する：
  1. `new_parent_id == task_id` の場合は `400 Bad Request`。
  2. `new_parent_id` から親を辿り、ルート（`NULL`）に到達するまでに `task_id` が現れた場合は循環参照とみなして `400 Bad Request`。

### 7.3 Markdown パイプライン（4 プラットフォーム互換）
フロントエンド側で統一パイプライン（`unified` + `remark` / `rehype` ベース）を構築し、編集プレビューと閲覧表示の見た目を完全一致させる。

| 対応書式 | 変換アプローチ |
| :--- | :--- |
| CommonMark / GFM（表・タスクリスト・取消線・脚注） | `remark-gfm` |
| GitHub Alerts（`> [!NOTE]` 等） | `remark-github-blockquote-alert`（または専用 remark プラグイン） |
| GitLab 数式（`$...$`, `$$...$$`） | `remark-math` + `rehype-katex` |
| GitLab Mermaid（```` ```mermaid ````） | 専用コードブロックハンドラで `mermaid.js` による SVG 描画 |
| MkDocs Admonitions（`!!! note`, `??? tip`） | カスタム remark プラグインで共通 Admonition AST へ変換 |
| Docusaurus Admonitions（`:::note` 〜 `:::`） | `remark-directive` + カスタムプラグインで共通 Admonition AST へ変換 |
| コードハイライト | `rehype-highlight` または `shiki` |
| **XSS サニタイズ（必須）** | `rehype-sanitize`（許可タグ・属性を明示したカスタムスキーマ）または `DOMPurify` を必ず最終段に通す |
| **リンクの別タブ表示** | サニタイズ後のカスタム rehype プラグイン（`rehypeOpenLinksInNewTab`）で、ページ内アンカー（`#...`）以外の `href` を持つ `<a>` 要素に `target="_blank"` と `rel="noopener noreferrer"` を付与 |

---

## 8. タスクステータス管理・一覧画面分割の要件および設計

タスクのライフサイクルを明確にし、日々の WBS 進捗管理を「進行中」のタスクに集中させるため、すべてのタスクにステータスを導入し、表示画面を役割別に分割する。

### 8.1 ステータス定義

| コード値 (`status`) | 日本語ラベル | 意味・用途 | 表示される一覧画面 | UI バッジ色（Tailwind 統一基準） |
| :--- | :--- | :--- | :--- | :--- |
| `new` | 新規 | 登録直後・未着手のタスク（API 作成時のデフォルト値） | カンバンボード | `bg-slate-100 text-slate-700 border-slate-200`（グレー系） |
| `in_progress` | 進行中 | 現在対応中のタスク | **タスク一覧・WBS** ＋ カンバンボード | `bg-blue-100 text-blue-700 border-blue-200`（ブルー系） |
| `completed` | 完了 | 作業が完了したタスク | カンバンボード | `bg-emerald-100 text-emerald-700 border-emerald-200`（グリーン系） |
| `on_hold` | 中断 | 一時的に作業を停止しているタスク | カンバンボード | `bg-amber-100 text-amber-700 border-amber-200`（アンバー系） |
| `deferred` | 先送り | 優先度や時期調整により後ろ倒しにしたタスク | カンバンボード | `bg-purple-100 text-purple-700 border-purple-200`（パープル系） |

- ステータス間の遷移制限（ワークフロー強制）は設けず、任意のステータスから別のステータスへ柔軟に変更可能とする。

### 8.2 機能要件（タスクステータス・画面分割）

| ID | 機能 | 詳細要件 |
| :--- | :--- | :--- |
| F-STS-01 | ステータス保持・変更 | すべてのタスクに上記 5 種類のいずれかのステータスを持たせ、タスク作成時・タスク詳細画面・各タスク一覧画面から変更できる。 |
| F-STS-02 | タスク一覧・WBS の絞り込み | タスク一覧・WBS 画面（`/`）には、ステータスが「進行中（`in_progress`）」のタスクのみを表示する。 |
| F-STS-03 | 全タスク カンバンボード画面 | 進行中を含む全 5 ステータス（`new`, `in_progress`, `on_hold`, `deferred`, `completed`）を横断的に管理する 5 カラムのカンバンボード画面（`/other-tasks`）を提供する。 |
| F-STS-04 | ドラッグ＆ドロップおよび件数表示 | カンバンボードの各カラムヘッダーに件数バッジと `+` 新規追加ボタンを配置し、カードのドラッグ＆ドロップによるカラム間移動（楽観的更新＋失敗時ロールバック）に対応する。 |
| F-STS-05 | 一覧からのクイックステータス変更 | タスク一覧・WBS 画面およびカンバンボード画面のカード／行からドロップダウンで直接ステータスを変更できる。WBS 画面で進行中以外に変更された場合は一覧から外れ、カンバンボードへの案内通知を表示する。 |

### 8.3 画面設計・ナビゲーション構成

グローバルナビゲーションは以下の 5 画面構成とする。

| ナビゲーション名 | パス | 対象データ | 表示形式・主な操作 |
| :--- | :--- | :--- | :--- |
| **タスク・WBS** | `/` | `in_progress` のタスクのみ | 階層ツリー ＋ WBS ガントチャート（日／週／月スケール）、キーワード・期間フィルタ、新規作成、クイックステータス変更 |
| **カンバンボード** | `/other-tasks` | 全ステータスのタスク（5 種） | ステータス別 5 カラム（新規／進行中／中断／先送り／完了）のカンバンボード形式（件数表示・カラム内 `+` 追加・ドラッグ＆ドロップ移動・カード内ステータスセレクト・キーワード検索） |
| **ノート** | `/notes` | 全ノートフォルダ・ノート | 2 ペイン（階層ツリー＋リサイズ境界＋HTML/Mermaid 閲覧＆Markdown 編集）・個別 `.md` ダウンロード |
| **ファイル管理** | `/files` | 全添付ファイル | 参照数・参照元リンク・ダウンロード・孤立ファイル整理 |
| **インポート / エクスポート** | `/transfer` | 全データ | ZIP / JSON 入出力（`status`・`note_folders`・`notes` 含む） |

> タスク詳細画面（`/tasks/:taskId`）は全ステータス共通とし、ヘッダーにステータス変更セレクトボックス、パンくずに祖先タスクのステータスバッジを配置する。

### 8.4 親子階層・エッジケースの設計方針

1. **親タスクと子タスクのステータスが異なる場合のツリー表示**:
   - **親が進行中以外・子が進行中**の場合、タスク一覧・WBS 画面（`/`）の表示対象には親が含まれない。子タスクが表示漏れしないよう、一覧内に親が存在しないタスクは**ルートレベルに配置**しつつ、`親: <親タスク名> [<親ステータス>]` の補助バッジ／リンクを表示する。
   - カンバンボード（`/other-tasks`）の各カード上でも、親タスクが存在する場合は `親: <親タスク名> [<親ステータス>]` リンクを併記して階層関係を把握できるようにする。
2. **タスク新規作成時の初期ステータス**:
   - API（`POST /api/v1/tasks`）のデフォルトは `new` とする。
   - UI のタスク作成モーダルではステータス選択欄を設け、タスク・WBS 画面からは `in_progress`、カンバンボードからは `new`（カラム内 `+` ボタン経由時は当該カラムのステータス）を初期選択とする。
3. **親タスク選択プルダウンの候補範囲**:
   - タスク作成・編集時に親タスクを選択するプルダウンでは、ステータスに関わらず全タスク（`GET /api/v1/tasks` フィルタなし）を取得し、各候補にステータスラベルを併記する（例: `[進行中] #1 〇〇`、`[新規] #2 △△`）。
4. **既存データのマイグレーション**:
   - Alembic マイグレーション（`0002_add_task_status`）で `tasks.status` を追加する際、既存レコードには `'in_progress'` を設定し、バージョンアップ直後に既存タスクが WBS 画面から消える混乱を防ぐ。マイグレーション後の新規タスク作成デフォルトは `'new'` とする。

### 8.5 確定済み設計方針

1. **新規タスク作成時の初期ステータス**: タスク・WBS 画面からは `in_progress`、カンバンボード画面からは `new`（またはカラムのステータス）を初期選択とし、モーダル内で変更可能とした。
2. **カンバンボードの表示形式**: 当初の「進行中以外のタブ＋テーブル一覧」から発展させ、進行中を含む全 5 ステータス（`新規` → `進行中` → `中断` → `先送り` → `完了`）のカンバンボード方式を採用した。
3. **既存タスクのマイグレーション時初期値**: 既存タスクは `'in_progress'` として移行し、既存 WBS 画面の表示を維持した。

### 8.6 詳細実装設計（ファイル別変更計画）

#### 1. データベース・Alembic マイグレーション

| 対象ファイル | 種別 | 実装内容 |
| :--- | :--- | :--- |
| `src/backend/app/models/task.py` | 修正 | `TaskStatus(StrEnum)`（`NEW="new"`, `IN_PROGRESS="in_progress"`, `COMPLETED="completed"`, `ON_HOLD="on_hold"`, `DEFERRED="deferred"`）を定義。`Task` モデルに `status: Mapped[str] = mapped_column(String(32), nullable=False, default=TaskStatus.NEW.value)` を追加し、`__table_args__` に `CheckConstraint("status IN ('new', 'in_progress', 'completed', 'on_hold', 'deferred')", name="ck_tasks_status")` と `Index("idx_tasks_status", "status")` を追加。 |
| `src/backend/alembic/versions/0002_add_task_status.py` | 新規 | SQLite 向け `render_as_batch=True` で `op.batch_alter_table("tasks")` を使用し、`status` カラム・CHECK 制約・`idx_tasks_status` を追加。既存レコードへ `'in_progress'` をバックフィルした上で、新規レコードのデフォルトを `'new'` とする。`downgrade()` ではインデックス・制約・カラムを安全に削除。 |

#### 2. バックエンド（スキーマ・サービス・API・データ入出力）

| 対象ファイル | 種別 | 実装内容 |
| :--- | :--- | :--- |
| `src/backend/app/schemas/task.py` | 修正 | ・`TaskCreate`: `status: TaskStatus = TaskStatus.NEW` を追加。<br>・`TaskUpdate`: `status: TaskStatus | None = None` を追加。<br>・`TaskAncestor`: `status: TaskStatus` を追加。<br>・`TaskSummary`: `status: TaskStatus` に加え、親タスクがフィルタ対象外になった場合の補助表示用に `parent_title: str | None = None`, `parent_status: TaskStatus | None = None` を追加。<br>・`TaskDetail`: `status: TaskStatus` を追加。 |
| `src/backend/app/services/task_service.py` | 修正 | ・`list_tasks`: 引数に `statuses: list[TaskStatus] | None = None`, `exclude_statuses: list[TaskStatus] | None = None` を追加。全タスクマップ（`{t.id: t}`）から O(1) で `parent_title` / `parent_status` を補完した上で、ステータス条件による絞り込みを実施（N+1 回避）。<br>・`create_task`: `payload.status.value` を保存し、`TaskSummary` に `status`・親情報を設定して返却。<br>・`get_task_detail`: `TaskDetail` および `ancestors` に `status` を設定。<br>・`update_task`: `status` が指定された場合に `task.status` を更新。 |
| `src/backend/app/api/tasks.py` | 修正 | `GET /api/v1/tasks` にクエリパラメータ `status: list[TaskStatus] | None = Query(default=None)` と `exclude_status: list[TaskStatus] | None = Query(default=None)` を追加。不正なステータス値は Pydantic / FastAPI により `422 Unprocessable Entity` で自動拒否。 |
| `src/backend/app/schemas/transfer.py` | 修正 | `ExportTaskRecord` に `status: TaskStatus = TaskStatus.IN_PROGRESS` を追加（旧 `1.0` データで `status` が欠落している場合のフォールバック値）。 |
| `src/backend/app/services/transfer_service.py` | 修正 | `SUPPORTED_FORMAT_VERSION = "1.1"`、`ACCEPTED_FORMAT_VERSIONS = {"1.0", "1.1"}` に更新。`build_export_bundle` で `t.status` を出力し、`execute_import` で `Task(..., status=t.status.value)` として復元。 |

#### 3. フロントエンド（型・API クライアント・共通 UI・画面）

| 対象ファイル | 種別 | 実装内容 |
| :--- | :--- | :--- |
| `src/frontend/src/types/api.ts` | 修正 | `export type TaskStatus = "new" \| "in_progress" \| "completed" \| "on_hold" \| "deferred";` を追加。`TaskSummary`（`status`, `parent_title`, `parent_status`）、`TaskAncestor`（`status`）、`TaskDetail`（`status`）を更新。 |
| `src/frontend/src/utils/taskStatus.ts` | 新規 | 5 ステータスのメタデータ（日本語ラベル、Tailwind バッジクラス、カンバンカラムアクセント色、`KANBAN_ALL_STATUSES`、`groupTasksByStatus` 等）を一元定義。 |
| `src/frontend/src/components/TaskStatusBadge.tsx` | 新規 | 統一スタイルのステータスバッジ（`TaskStatusBadge`）およびインライン変更用セレクト（`TaskStatusSelect`、`aria-label`・キーボードフォーカス対応）を提供。 |
| `src/frontend/src/api/client.ts` | 修正 | `listTasks` に `status?: TaskStatus[]`, `exclude_status?: TaskStatus[]` を追加（`URLSearchParams.append` で複数指定を送信）。`createTask` / `updateTask` の payload に `status?: TaskStatus` を追加。 |
| `src/frontend/src/components/Layout.tsx` | 修正 | グローバルナビゲーションに「カンバンボード」（`/other-tasks`）および「ノート」（`/notes`）リンクを追加。 |
| `src/frontend/src/App.tsx` | 修正 | `<Route path="/other-tasks" element={<OtherTaskListPage />} />` を追加（`/tasks/:taskId` とのパス競合を回避）。 |
| `src/frontend/src/pages/TaskListPage.tsx` | 修正 | ・`api.listTasks({ q, date_from, date_to, status: ["in_progress"] })` で進行中タスクのみ取得。<br>・既存の `buildTaskTree` は一覧に存在しない `parent_id` を自動でルート扱いするため、`node.depth === 0 && node.item.parent_id !== null` の行に `親: {parent_title} [{parent_status}]` リンクバッジを表示。<br>・各行に `TaskStatusSelect` を配置し、`in_progress` 以外へ変更時に一覧から除去＋「カンバンボード」へのリンク付き案内通知を表示。<br>・新規作成モーダルにステータス選択欄（初期値 `in_progress`）を追加し、親タスク候補は全ステータスから取得して `[ステータス] #id タイトル` 形式で表示。 |
| `src/frontend/src/pages/OtherTaskListPage.tsx` | 新規 | ・`api.listTasks({ q })` で進行中を含む全ステータスのタスクを取得し、`groupTasksByStatus` で 5 カラム（`新規` → `進行中` → `中断` → `先送り` → `完了`）のカンバンボードとして表示。<br>・カード間のドラッグ＆ドロップ（楽観的更新＋エラー時ロールバック）およびカード内 `TaskStatusSelect` によるステータス変更に対応（`in_progress` カードには WBS 画面へのリンクを表示）。<br>・各カラムヘッダーに件数バッジと `+` ボタン（当該ステータス初期選択の作成モーダル）を配置。 |
| `src/frontend/src/pages/TaskDetailPage.tsx` | 修正 | ・ヘッダーに `TaskStatusSelect` を配置し、`PATCH /api/v1/tasks/{task_id}` で即時更新。<br>・パンくず（`ancestors`）に `TaskStatusBadge` を併記。<br>・親タスク変更プルダウンの各候補にステータスラベルを併記。<br>・WBS セクションに「子タスクを追加」ボタンと作成モーダル（`parent_id` に当該タスク ID を自動指定）、および直下子タスクの集計期間（予定・実績の開始〜終了）バー表示（ステータス・優先度バッジ付き、クリックで子タスク詳細へ遷移、読み取り専用）を配置。 |

#### 4. テストファイル

| 対象ファイル | 種別 | テスト観点 |
| :--- | :--- | :--- |
| `tests/backend/test_tasks_wbs.py` | 修正 | デフォルトステータス（`new`）、ステータス指定作成・更新、不正ステータス `422`、`?status=` / `?exclude_status=` フィルタ、`parent_title` / `parent_status` 補完、親子でステータスが異なる場合の WBS 再帰 CTE 集計。 |
| `tests/backend/test_transfer.py` | 修正 | `status` を含む ZIP/JSON ラウンドトリップ（`merge` / `replace`）、旧 `format_version: "1.0"`（`status` 欠落）の後方互換インポート。 |
| `tests/frontend/` | 追加 | `taskStatus.ts` のラベル・スタイル定義検証、親がフィルタ外にあるタスク配列に対する `buildTaskTree` のルート昇格検証。 |

### 8.7 実装ステップ

1. **Step 1（DB・マイグレーション）**: `TaskStatus` Enum・`Task.status` モデル追加 → Alembic マイグレーション `0002_add_task_status` 作成・`upgrade head` 確認。
2. **Step 2（バックエンド API・Transfer）**: `schemas/task.py`・`services/task_service.py`・`api/tasks.py`・`schemas/transfer.py`・`services/transfer_service.py` 更新 → `pytest` / `ruff` 実行。
3. **Step 3（フロントエンド）**: `types/api.ts`・`utils/taskStatus.ts`・`components/TaskStatusBadge.tsx`・`api/client.ts`・`Layout.tsx`・`App.tsx`・`TaskListPage.tsx`・`OtherTaskListPage.tsx`・`TaskDetailPage.tsx` 実装。
4. **Step 4（総合検証）**: バックエンド（`alembic upgrade head`, `pytest`, `ruff`）およびフロントエンド（`npm test`, `npm run typecheck`, `npm run build`）の全通過を確認。

---

## 9. ノート（メモ）機能の詳細設計

タスクとは独立してちょっとしたメモや技術ナレッジを階層フォルダで整理し、Markdown（GitHub / GitLab / MkDocs / Docusaurus / Mermaid 対応）で記述・閲覧・個別ダウンロードできるノート機能を設計する。

### 9.1 主要設計方針

1. **ルートフォルダの特別扱い（`/` 非表示）**:
   - DB 上ではルート直下のフォルダを `note_folders.parent_id = NULL`、ルート直下のノートを `notes.folder_id = NULL` で表現する。
   - UI のツリービューでは Unix の `/` のような仮想ルートノードを描画せず、トップレベル（深さ 0）にルート直下のフォルダ群とノート群を直接並べて表示する（同一階層内はフォルダを先、ノートを後に表示し、それぞれ名前順／表題順で整列）。
   - ツリーヘッダーの「＋フォルダ」「＋ノート」ボタンからルート直下に直接作成でき、各フォルダ行のアクションからサブフォルダ・配下ノートを作成できる。
2. **フォルダの再帰的削除と循環参照防止**:
   - SQLite 接続時に `PRAGMA foreign_keys = ON` を常時有効化しているため、`note_folders.parent_id` および `notes.folder_id` の双方に `ON DELETE CASCADE` を設定することで、フォルダ削除時に配下の全子孫フォルダとノートを DB レベルで原子的・再帰的に削除する。
   - 削除前の誤操作防止として、フロントエンド側でツリー構造から配下の「子孫フォルダ数・ノート数」を算出し、確認ダイアログに件数を明示する。
   - フォルダの親変更（`parent_id` 更新）時は `task_service` と同様の祖先走査で循環参照（自分自身または子孫への移動）を検知し、`400 CIRCULAR_REFERENCE` を返す。
3. **Markdown / Mermaid レンダリングの共通化**:
   - 既存の `MarkdownView.tsx`（`unified` + `remark-gfm` + GitHub Alerts + `remark-math`/`rehype-katex` + MkDocs/Docusaurus Admonitions + `rehype-sanitize` + `mermaid.render(..., securityLevel: "strict")`）および `MarkdownEditor.tsx`（編集／プレビュー／分割表示）をそのまま再利用し、タスク機能と完全に同一の描画品質・XSS 対策を担保する。
4. **個別 Markdown ダウンロード**:
   - `GET /api/v1/notes/{note_id}/download` エンドポイントを提供し、`Content-Type: text/markdown; charset=utf-8` および `Content-Disposition: attachment; filename="note.md"; filename*=UTF-8''<url_encoded_title>.md` でダウンロードさせる。
   - ファイル名はノートの表題から OS 禁止文字（`/ \ : * ? " < > |` 等）や制御文字を除去して安全な `<表題>.md` とする。本文は `content` をそのまま出力する。

### 9.2 ペイン境界リサイズ設計（スプリッター）

- **デスクトップ（`md:` 以上）**: 2 ペイン（左: フォルダツリー、中央: リサイズハンドル、右: ノート閲覧・編集領域）の横並びレイアウト。
  - 左ペイン幅 `sidebarWidth` は `MIN_SIDEBAR_WIDTH = 180`（px）〜 `MAX_SIDEBAR_WIDTH = 560`（px）、初期値 `280`（px）にクランプする。
  - リサイズハンドル（`role="separator"`, `aria-orientation="vertical"`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, `tabIndex={0}`）のマウスドラッグ（`mousedown` → `window` の `mousemove` / `mouseup`）で滑らかに幅を更新し、ドラッグ中は `select-none` で誤選択を防ぐ。キーボード左右矢印（`ArrowLeft` / `ArrowRight`）での微調整にも対応する。
  - 調整後の幅は `localStorage`（キー: `track_flow_notes_sidebar_width`）に保存し、再訪問時に復元する。
- **モバイル（`< md`）**: ツリーとノート領域を縦積み／トグル切替とし、狭い画面でも快適に閲覧・編集できるようにする。

### 9.3 詳細実装設計（ファイル別変更計画）

#### 1. データベース・Alembic マイグレーション

| 対象ファイル | 種別 | 実装内容 |
| :--- | :--- | :--- |
| `src/backend/app/models/note.py` | 新規 | `NoteFolder`（`id`, `parent_id` [FK `note_folders.id` CASCADE], `name`, `created_at`, `updated_at`, `idx_note_folders_parent_id`）と `Note`（`id`, `folder_id` [FK `note_folders.id` CASCADE], `title`, `content`, `created_at`, `updated_at`, `idx_notes_folder_id`）を定義。 |
| `src/backend/app/models/__init__.py` | 修正 | `NoteFolder`, `Note` をエクスポートに追加。 |
| `src/backend/alembic/env.py` | 修正 | `NoteFolder`, `Note` をメタデータ認識用にインポート追加。 |
| `src/backend/alembic/versions/0003_add_notes_and_folders.py` | 新規 | `note_folders`・`notes` テーブルおよびインデックス（`idx_note_folders_parent_id`, `idx_notes_folder_id`）を作成するマイグレーションと `downgrade()` を実装。`sa.inspect(bind).get_table_names()` で既存テーブル有無を確認し、`create_all()` との併用時にも冪等に動作するよう配慮。 |

#### 2. バックエンド（スキーマ・サービス・API・データ入出力）

| 対象ファイル | 種別 | 実装内容 |
| :--- | :--- | :--- |
| `src/backend/app/schemas/note.py` | 新規 | `NoteFolderCreate`, `NoteFolderUpdate`, `NoteFolderRead`, `NoteCreate`, `NoteUpdate`, `NoteSummary`（ツリー一覧用の軽量 DTO：`content` なし）, `NoteDetail`（`content`, `ancestors` 含む）, `NoteTreeResponse`（`folders: list[NoteFolderRead]`, `notes: list[NoteSummary]`）を定義。 |
| `src/backend/app/services/note_service.py` | 新規 | ・`get_note_tree(db)`: フォルダ一覧とノートサマリー一覧を一括返却。<br>・`create_folder` / `update_folder`（循環参照検証あり） / `delete_folder`（CASCADE 再帰削除）。<br>・`create_note` / `get_note_detail`（祖先パンくず構築） / `update_note` / `delete_note`。<br>・`build_markdown_filename(title)`: 禁止文字除去・`.md` 拡張子付与の安全なファイル名生成。 |
| `src/backend/app/api/notes.py` | 新規 | ルーター（`/note-folders`, `/notes`）を実装し、`GET /notes/tree`, `POST/PATCH/DELETE /note-folders`, `POST/GET/PATCH/DELETE /notes`, `GET /notes/{id}/download` を公開。 |
| `src/backend/app/main.py` | 修正 | `NoteFolder`, `Note` のインポートおよび `notes.router` の登録を追加。 |
| `src/backend/app/schemas/transfer.py` / `src/backend/app/services/transfer_service.py` | 修正 | `SUPPORTED_FORMAT_VERSION = "1.2"`、`ACCEPTED_FORMAT_VERSIONS = {"1.0", "1.1", "1.2"}` に拡張。`ExportNoteFolderRecord`, `ExportNoteRecord` を追加し、`merge`（ID リマッピング付き）/`replace` の両モードで `note_folders`・`notes` を入出力（旧 `"1.0"`/`"1.1"` バックアップとの後方互換維持）。 |

#### 3. フロントエンド（型・API クライアント・ユーティリティ・画面）

| 対象ファイル | 種別 | 実装内容 |
| :--- | :--- | :--- |
| `src/frontend/src/types/api.ts` | 修正 | `NoteFolder`, `NoteSummary`, `NoteDetail`, `NoteTreeResponse` 型を追加し、`ExportCounts` に `note_folders`, `notes` を追加。 |
| `src/frontend/src/api/client.ts` | 修正 | `getNoteTree`, `createNoteFolder`, `updateNoteFolder`, `deleteNoteFolder`, `createNote`, `getNote`, `updateNote`, `deleteNote`, `getNoteDownloadUrl` を追加。 |
| `src/frontend/src/utils/noteTree.ts` | 新規 | 純粋関数群を実装：<br>・`buildNoteTree(folders, notes)`: `/` ルートを持たない多階層ツリー構築（フォルダ優先・名前順）<br>・`collectFolderDescendantIds(folderId, folders)`: 自身と全子孫フォルダ ID 集合の抽出<br>・`canDropOnFolder(item, targetFolderId, folders, notes)`: ドラッグ＆ドロップ移動可否判定（循環参照・同一親への無効ドロップ防止）<br>・`countFolderDescendants(folderId, folders, notes)`: フォルダ削除確認用の子孫フォルダ数・ノート数集計<br>・`clampSidebarWidth(width, min, max)`: ペイン幅クランプ<br>・`filterNoteTree(folders, notes, keyword)`: キーワード一致ノートおよびその祖先フォルダの抽出 |
| `src/frontend/src/pages/NotesPage.tsx` | 新規 | 2 ペイン＋ドラッグリサイズ境界のノート画面を実装。左ペイン（ルート直下作成ボタン・検索・階層ツリー・ドラッグ＆ドロップによるフォルダ／ノート移動とルート直下ドロップゾーン・フォルダ作成/編集（名前・親フォルダ）/削除・ノート選択）、右ペイン（閲覧モード：HTML/Mermaid 表示＋編集/ダウンロード/削除ボタン、編集モード：表題・フォルダ選択・`MarkdownEditor`）。 |
| `src/frontend/src/components/Layout.tsx` / `src/frontend/src/App.tsx` | 修正 | ナビゲーションに「ノート」（`/notes`、`FileText` または `NotebookPen` アイコン）と `<Route path="/notes" element={<NotesPage />} />` を追加。 |

#### 4. テストファイル（TDD）

| 対象ファイル | 種別 | テスト観点 |
| :--- | :--- | :--- |
| `tests/backend/test_notes.py` | 新規 | ルート直下・ネストフォルダ作成、フォルダリネーム・移動・循環参照拒否（`400`）、フォルダ削除による子孫フォルダ＆ノートの再帰的 CASCADE 削除、ノート CRUD、Mermaid 含む Markdown 保存・取得、`.md` ダウンロードの `Content-Type` / `Content-Disposition`・ファイル名サニタイズ。 |
| `tests/backend/test_transfer.py` | 修正 | `note_folders`・`notes` を含む `format_version: "1.2"` の ZIP/JSON ラウンドトリップ（`merge` / `replace`）、旧 `"1.0"` / `"1.1"` の後方互換インポート。 |
| `tests/frontend/noteTree.test.ts` | 新規 | ルート非表示でのツリー構築（フォルダとノート混在・ソート順）、子孫フォルダ・ノート件数集計、ドラッグ＆ドロップ移動可否判定（循環参照防止含む）、検索フィルタ時の祖先展開保持、ペイン幅クランプ境界値。 |
| `tests/frontend/notesDragDrop.test.tsx` | 新規 | ノート画面でのフォルダ／ノートのドラッグ＆ドロップ移動（別フォルダ・ルート直下）、子孫フォルダへの循環ドロップ防止、API 失敗時ロールバック、フォルダ編集モーダルによる親フォルダ変更。 |

### 9.4 実装ステップ（TDD）

1. **Step 1（バックエンド TDD Red → Green）**: `tests/backend/test_notes.py`・`test_transfer.py` 作成 → `models/note.py`・`0003_add_notes_and_folders.py`・`schemas/note.py`・`services/note_service.py`・`api/notes.py`・`transfer` 実装 → `alembic upgrade/downgrade/upgrade`, `pytest`, `ruff` 通過確認。
2. **Step 2（フロントエンド TDD Red → Green）**: `tests/frontend/noteTree.test.ts` 作成 → `utils/noteTree.ts`・`types/api.ts`・`api/client.ts`・`pages/NotesPage.tsx`・`Layout.tsx`・`App.tsx` 実装。
3. **Step 3（総合検証）**: バックエンド（`pytest`, `ruff`）およびフロントエンド（`vitest`, `typecheck`, `build`）の全通過を確認。

---

## 10. REST API エンドポイント設計

ベースパスは `/api/v1` とする。

### 10.1 タスク（`api/tasks.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/tasks` | タスク一覧取得（親子ツリー情報 + 集約 WBS 期間 + `status` + `archive_state` を含む。検索・期間フィルタに加え、`?status=`・`?exclude_status=`・`?archive_state=`・`?include_archived=true` に対応。既定では `active` のみ返却） |
| `POST` | `/api/v1/tasks` | タスク新規作成（単独または `parent_id` 指定、`status` 任意・デフォルト `new`） |
| `GET` | `/api/v1/tasks/{task_id}` | タスク詳細取得（`status`・作業項目一覧・添付メタデータ・コメント含む） |
| `PATCH` | `/api/v1/tasks/{task_id}` | タスク情報更新（タイトル・概要・`status`・`parent_id` 変更/解除 ※循環参照チェックあり） |
| `DELETE` | `/api/v1/tasks/{task_id}` | タスク削除 |
| `GET` | `/api/v1/tasks/{task_id}/export` | タスク個別 ZIP エクスポート（子孫タスクをフォルダ階層で表現し、各タスクに `index.md`（Mermaid WBS 含む）・`work_items/*.md`・`attachments/*`・`attachments.md` および復元用メタデータ `task-export.json` を同梱） |
| `POST` | `/api/v1/tasks/import` | タスク個別エクスポート ZIP からのインポート（`multipart/form-data`: `file` と任意の `parent_id`。`task-export.json` によるロスレス復元および Markdown のみ ZIP のフォールバック復元に対応、添付ファイルは SHA-256 重複排除） |
| `PATCH` | `/api/v1/tasks/reorder` | タスク表示順序の一括更新（WBS・カンバンボード各ステータス列・Archive / Deep Archive 内のドラッグ＆ドロップ並び替え用） |

### 10.2 作業項目（`api/work_items.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `POST` | `/api/v1/tasks/{task_id}/work-items` | 作業項目追加 |
| `GET` | `/api/v1/work-items/{item_id}` | 作業項目詳細取得（添付ファイル・コメント含む） |
| `PATCH` | `/api/v1/work-items/{item_id}` | 作業項目更新（タイトル・詳細・予定/実績日付・並び順） |
| `PATCH` | `/api/v1/work-items/{item_id}/schedule` | WBS ドラッグ/リサイズ用の予定期間専用更新 |
| `DELETE` | `/api/v1/work-items/{item_id}` | 作業項目削除 |

### 10.3 コメント（`api/comments.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `POST` | `/api/v1/tasks/{task_id}/comments` | タスクコメント追加 |
| `PATCH` | `/api/v1/task-comments/{comment_id}` | タスクコメント修正 |
| `DELETE` | `/api/v1/task-comments/{comment_id}` | タスクコメント削除 |
| `POST` | `/api/v1/work-items/{item_id}/comments` | 作業項目コメント追加 |
| `PATCH` | `/api/v1/work-item-comments/{comment_id}` | 作業項目コメント修正 |
| `DELETE` | `/api/v1/work-item-comments/{comment_id}` | 作業項目コメント削除 |

### 10.4 添付・ファイル管理（`api/files.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `POST` | `/api/v1/work-items/{item_id}/attachments` | ファイルアップロード＆リンク作成（同一作業項目×同一ハッシュは `409 Conflict`、他と重複時は既存物理ファイルへリンク） |
| `POST` | `/api/v1/work-items/{item_id}/attachments/link` | 既存 `stored_files.id` を指定して作業項目へリンク追加 |
| `PATCH` | `/api/v1/attachments/{attachment_id}` | 添付リンクの「簡単な説明」「表示ファイル名」を修正 |
| `DELETE` | `/api/v1/attachments/{attachment_id}` | 作業項目からの添付リンク解除（物理ファイルは維持） |
| `POST` | `/api/v1/tasks/{task_id}/attachments` | タスクへのファイルアップロード＆リンク作成（同一タスク×同一ハッシュは `409 Conflict`、他と重複時は既存物理ファイルへリンク） |
| `POST` | `/api/v1/tasks/{task_id}/attachments/link` | 既存 `stored_files.id` を指定してタスクへリンク追加 |
| `PATCH` | `/api/v1/task-attachments/{attachment_id}` | タスク添付リンクの「簡単な説明」「表示ファイル名」を修正 |
| `DELETE` | `/api/v1/task-attachments/{attachment_id}` | タスクからの添付リンク解除（物理ファイルは維持） |
| `GET` | `/api/v1/file-folders` | ファイル管理フォルダ一覧取得 |
| `POST` | `/api/v1/file-folders` | ファイル管理フォルダ作成 |
| `PATCH` | `/api/v1/file-folders/{folder_id}` | ファイル管理フォルダ名・親フォルダ更新（循環参照は `400`） |
| `DELETE` | `/api/v1/file-folders/{folder_id}` | ファイル管理フォルダをゴミ箱へ移動（配下に参照中ファイルがある場合は `409`、`?force=true` でリンク解除して移動） |
| `GET` | `/api/v1/file-folders/trash` | ゴミ箱ファイルフォルダ一覧取得 |
| `POST` | `/api/v1/file-folders/{folder_id}/restore` | ゴミ箱からファイル管理フォルダを復元 |
| `DELETE` | `/api/v1/file-folders/{folder_id}/permanent` | ゴミ箱のファイル管理フォルダを永続削除 |
| `GET` | `/api/v1/files` | 全アップロードファイル一覧取得（`folder_id`・参照数・検索・未参照フィルタ対応） |
| `GET` | `/api/v1/files/{file_id}` | ファイル詳細および参照元タスク・作業項目一覧の取得 |
| `PATCH` | `/api/v1/files/{file_id}` | ファイルの説明・所属フォルダ（`folder_id`）更新 |
| `GET` | `/api/v1/files/{file_id}/download` | ファイルダウンロード（`Content-Disposition: attachment`） |
| `DELETE` | `/api/v1/files/{file_id}` | ファイルをゴミ箱へ移動（参照ありの場合は `409 Conflict`、`?force=true` のみリンク含め移動） |

### 10.5 インポート・エクスポート（`api/transfer.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/export` | データエクスポート（`?format=zip` でファイル同梱アーカイブ、`?format=json` でメタデータのみ） |
| `POST` | `/api/v1/import/validate` | インポートファイルの事前検証（Dry-Run：件数・警告・重複ファイル数・エラー一覧を返却） |
| `POST` | `/api/v1/import` | データインポート実行（`mode=merge` または `mode=replace`） |

### 10.6 ノート（`api/notes.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/notes/tree` | 全ノートフォルダ一覧とノートサマリー一覧を取得（ツリー構築用） |
| `POST` | `/api/v1/note-folders` | ノートフォルダ作成（`parent_id: null` でルート直下） |
| `PATCH` | `/api/v1/note-folders/{folder_id}` | ノートフォルダ名変更・親フォルダ移動（※循環参照チェックあり） |
| `DELETE` | `/api/v1/note-folders/{folder_id}` | ノートフォルダおよび配下の子孫フォルダ・ノートを再帰的に全削除 |
| `POST` | `/api/v1/notes` | ノート新規作成（表題・内容・所属 `folder_id`、`null` でルート直下） |
| `GET` | `/api/v1/notes/{note_id}` | ノート詳細取得（表題・Markdown 内容・祖先フォルダパンくず含む） |
| `PATCH` | `/api/v1/notes/{note_id}` | ノート更新（表題・Markdown 内容・所属フォルダ変更） |
| `DELETE` | `/api/v1/notes/{note_id}` | ノート個別削除 |
| `GET` | `/api/v1/notes/{note_id}/download` | ノートの個別 Markdown ファイル（`.md`）ダウンロード |

### 10.7 期間別作業レポート（`api/reports.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/reports/period` | 指定期間（`date_from`〜`date_to`）に作業が行われたタスク・作業項目（メモ・コメント・添付ファイル含む）と集計サマリーを取得 |
| `GET` | `/api/v1/reports/period/markdown` | 指定期間の作業レポートを Markdown ファイル（`.md`）としてダウンロード |

### 10.8 横断テキスト検索（`api/search.py`）
| Method | Endpoint | 概要 |
| :--- | :--- | :--- |
| `GET` | `/api/v1/search` | タスク概要・作業項目・コメント・添付ファイル説明・ノートを横断検索し、タイムスタンプ降順で本文・リンク先を返却（空クエリ時は全件を新着順で返却、`types` で種別絞り込み可） |

---

## 11. エラーハンドリング・テスト戦略

### 11.1 統一エラーレスポンス
FastAPI の例外ハンドラで一貫した JSON 形式を返す：
```json
{
  "error": {
    "code": "DUPLICATE_ATTACHMENT",
    "message": "同一のファイルが既にこの作業項目に添付されています。",
    "details": {
      "work_item_id": 10,
      "sha256_hash": "..."
    }
  }
}
```
主な HTTP ステータスコード：
- `400 Bad Request`: 循環参照、開始日 > 終了日、不正なインポート形式
- `404 Not Found`: 対象リソース未存在
- `409 Conflict`: 同一作業項目への同一ファイル重複アップロード、参照中ファイルの通常削除
- `413 Payload Too Large`: ファイルサイズ上限超過
- `422 Unprocessable Entity`: Pydantic バリデーションエラー

### 11.2 テスト戦略
- **バックエンド（`pytest`）**:
  - テストごとに SQLite インメモリ DB（または `tmp_path` の一時 DB + 一時 `uploads/` ディレクトリ）をフィクスチャで分離。
  - 重点テストケース：
    - タスクステータスの作成デフォルト（`new`）・更新・不正値拒否（`422`）・`status` / `exclude_status` フィルタ動作
    - タスク親子関係の後付け変更・解除・循環参照拒否
    - 再帰 CTE による WBS の MIN/MAX 集約計算（親子でステータスが異なるケース含む）
    - 同一ファイル×同一作業項目のアップロード拒否（`409`）
    - 同一ファイル×別作業項目（または別タスク）での非上書きリンク共有・参照カウント検証・片方削除時に他方が壊れないこと
    - ノートフォルダ階層 CRUD・循環参照拒否・フォルダ削除時の子孫フォルダおよびノートの再帰的 CASCADE 削除・個別 `.md` ダウンロード
    - ZIP エクスポート → 別 DB へのインポート（`merge` / `replace`）のラウンドトリップ検証（`status`・`note_folders`・`notes` 保持および旧 `format_version: "1.0"` / `"1.1"` 後方互換含む）と異常ファイル時のロールバック検証
    - 本番 Docker 配信用の SPA 静的ファイル配信・React Router フォールバック・`/api/*` 404 維持（`test_spa_serving.py`）
- **フロントエンド**:
  - TypeScript 型チェック（`tsc --noEmit`）＋本番ビルド検証（`npm run build`）
  - Markdown サニタイズ（XSS ペイロード除去）と各種記法変換（Mermaid 含む）、WBS 期間計算、5 カラムカンバン用ステータスグルーピング（`taskStatus.test.ts`）、ノートツリー構築・子孫件数集計・ペイン幅クランプ（`noteTree.test.ts`）のユニットテスト

---

## 12. デプロイ・インフラ設計（Docker Compose）

ソース変更時に `docker compose up -d --build` の単一コマンドでビルド・DB マイグレーション・再起動を完結させる単一コンテナ構成を採用する。

### 12.1 マルチステージビルド構成（`Dockerfile`）

| ステージ | ベースイメージ | 役割 |
| :--- | :--- | :--- |
| **Stage 1 (`frontend-builder`)** | `node:22-alpine` | `src/frontend/package*.json` を先にコピーして `npm ci`（レイヤキャッシュ活用）→ `npm run build` で本番 SPA アセット（`dist/`）を生成。 |
| **Stage 2 (`runtime`)** | `python:3.12-slim` | `src/backend/requirements.txt` を `pip install --no-cache-dir` → `src/backend/` と Stage 1 の `dist/`（`/app/static`）を配置。 |

### 12.2 起動シーケンスと SPA 配信

1. **コンテナ起動コマンド**:
   ```sh
   alembic -c src/backend/alembic.ini upgrade head && exec uvicorn app.main:app --app-dir src/backend --host 0.0.0.0 --port 8000
   ```
   - 起動のたびに未適用の Alembic マイグレーションを自動適用してから FastAPI を起動する。
2. **FastAPI による SPA 静的配信（`app/main.py`）**:
   - 環境変数 `TRACK_FLOW_FRONTEND_DIST_DIR=/app/static` が設定され `index.html` が存在する場合、`/assets` を `StaticFiles` でマウントし、API・`/health` 以外の任意パス（`/other-tasks`, `/notes`, `/tasks/:id` 等）を `index.html` へフォールバックする。
   - `/api/*` パスへの未定義アクセスは SPA フォールバックせず `404 Not Found` を返す。静的ファイル探索時は `candidate.is_relative_to(dist_dir)` によりパストラバーサルを防止する。
   - ローカル開発時（`TRACK_FLOW_FRONTEND_DIST_DIR` 未設定）は SPA 配信が無効となり、従来どおり Vite dev server（`:5173`）＋ FastAPI（`:8000`）の構成で動作する。

### 12.3 Docker Compose 設定（`docker-compose.yml`）

- **公開ポート**: `${TRACK_FLOW_PORT:-8010}:8000`（デフォルト `http://localhost:8010`）。
- **データ永続化**: ホストの `./data` を `/app/data` にバインドマウントし、SQLite DB（`track_flow.db`）と添付ファイル（`uploads/`）を再ビルド後も保持する。
- **ヘルスチェック**: Python 標準ライブラリ（`urllib.request`）で `http://127.0.0.1:8000/health` を 30 秒間隔で監視（追加パッケージ不要）。
- **ビルド最適化（`.dockerignore`）**: `.venv/`, `node_modules/`, `data/`, `docs/`, `tests/`, キャッシュ類を除外してビルドコンテキストを最小化。

### 12.4 Python 依存管理方針
- 実行用依存は `src/backend/requirements.txt`、テスト・Lint 用依存は `src/backend/requirements-dev.txt`（`-r requirements.txt` を含む）で管理し、editable install（`pip install -e`）なしでローカル開発・Docker ビルド双方から `pip install -r` で統一インストールできるようにしている。
- `src/backend/pyproject.toml` は `pytest`（`pythonpath = ["."]`）および `ruff` の設定ファイルとして維持する。

---

## 13. 管理台帳モジュール設計（コメントタグ・タスク別 KPTA 振り返り・教訓・リスク・チェックリスト）

- **データモデル（`app/models/comment.py`, `app/models/ledger.py`, マイグレーション `0010_add_ledgers`, `0011_kpta_tags_checklists`, `0012_add_action_completed`）**:
  - `task_comments.tags` / `work_item_comments.tags`: JSON 配列テキスト（デフォルト `'[]'`、`keep` / `problem` / `try` / `knowledge` の複数選択）。
  - `retrospectives`: `UNIQUE(task_id)` により 1 タスクにつき 1 振り返りを保証（`retrospective_templates` と `template_id` は `0011` で廃止）。
  - `retrospective_comment_checks`: 振り返りごとのコメント処理済みチェック（`retrospective_id`, `comment_type`, `comment_id` のユニーク制約）。子孫タスクのチェック状態を親タスクの振り返りボードに反映する。
  - `retrospective_actions`: 振り返りの Action 項目（`title`, `description`, `targets`（`lesson` / `risk` / `checklist` / `knowledge` 複数選択）、各登録済み／反映済みフラグ `lesson_registered` / `risk_registered` / `checklist_registered` / `note_reflected`、処理済みフラグ `is_completed`、および参照先 ID `lesson_id` / `risk_id` / `checklist_item_id`）。
  - `lessons_learned`: 教訓台帳テーブル。
  - `risks`: リスク管理台帳テーブル。
  - `checklist_items`: 8 フェーズ（`requirements`, `basic_design`, `detailed_design`, `implementation_original`, `implementation_ai`, `automated_test`, `manual_test`, `integration_acceptance_test`）別のチェックリスト台帳テーブル。
- **API（`app/api/ledgers.py`, `app/services/ledger_service.py`）**:
  - `/api/v1/ledgers/tasks/{task_id}/retrospective`（`GET`: ボード取得、`POST`: 未作成時は初期作成して取得。全子孫タスク＋配下作業項目のタグ付きコメントを集約し、自タスクおよび子孫タスクの処理済みチェック状態を返却）
  - `/api/v1/ledgers/retrospectives/{retrospective_id}/comment-checks`（`PUT`: コメント処理済みチェック ON/OFF）
  - `/api/v1/ledgers/retrospectives/{retrospective_id}/actions`・`/api/v1/ledgers/retrospective-actions/{action_id}`・`/flags`（Action CRUD・フラグ手動更新）
  - `/api/v1/ledgers/action-candidates?target=lesson|risk|checklist|knowledge&include_completed=false`（各台帳・ノート向け登録項目候補一覧）
  - `/api/v1/ledgers/lessons`・`/risks`・`/checklists`（各台帳 CRUD、`source_action_id` 指定時に元 Action の登録済みフラグを自動設定）
- **フロントエンド（`components/AttachmentDialogs.tsx`, `components/CommentEditorDialog.tsx`, `components/CommentTagSelector.tsx`, `components/RetrospectiveKanbanTab.tsx`, `components/ActionCandidatesPanel.tsx`, `pages/LedgersPage.tsx`, `pages/NotesPage.tsx`, `pages/TaskDetailPage.tsx`, `components/WorkItemModal.tsx`）**:
  - タスク詳細・作業項目詳細（モーダル／別ウィンドウ）の添付ファイル・コメントセクションは閲覧一覧を基本とし、ファイルの新規アップロード／既存ファイルリンク／説明編集は `AttachmentDialogs`（既存ファイル選択の `FilePickerModal` は `z-[70]` で最前面表示）、コメントの新規作成・編集は `CommentEditorDialog`（複数タグ選択・`MarkdownEditor` の編集／プレビュー／分割切替・誤閉じ防止のため「×」／キャンセルボタンのみで閉じる）で実施。
  - `/ledgers?tab=retrospectives|lessons|risks|checklists` で 4 タブ構成を提供。振り返りタブは横幅確保と編集性向上のため、ボード内を 3 タブ（「KPT（Keep / Problem / Try の 3 カラム）」「Knowledge」「Action」）で切り替える構成とし、各タブに未処理／総件数バッジを表示する。各カードに処理済みチェックボックスを備え、デフォルトで未処理項目を表示しつつ種別（カラム）ごとに未処理／処理済みを独立して切り替えられる（自タスク・子タスク処理済みコメントも背景色とバッジで識別可能）。また Keep / Problem / Try / Knowledge の各カードから分類（複数可）を選んで「そのままコピー」または「編集してコピー」（自動で Action タブへ切替）で Action へ直接転記できる。
  - 教訓・リスク管理・チェックリスト各タブ上部に `ActionCandidatesPanel` を配置し、候補からの登録および通常の新規登録の両方を提供。
  - ノート画面（`/notes`）上部に未反映の Knowledge Action 候補一覧を表示し、手動でノートへ反映後に「反映済みにする」ボタンで非表示化する。
- **横断連携**:
  - `search_service.py` に `checklist` を追加し、`retrospective` の検索対象に Action 本文を含める。
  - `transfer_service.py` の `SUPPORTED_FORMAT_VERSION` を `"2.2"` に更新し、コメントタグ・コメントチェック・Action（`is_completed` 含む）・チェックリスト、およびゴミ箱の `deleted_at`（`note_folders` / `notes` / `stored_files`）を含む全データのエクスポート／インポートおよび旧 `"1.0"`〜`"2.1"` バックアップの後方互換インポートを維持する。

## 14. ノート・ファイル管理 ゴミ箱機能設計

- **データモデル（マイグレーション `0013_add_trash_deleted_at`）**:
  - `note_folders.deleted_at`, `notes.deleted_at`, `stored_files.deleted_at`（`DateTime(timezone=True)`, `nullable=True`, 各インデックス付与）を追加。
- **サービス・自動パージ（`note_service.py`, `file_service.py`）**:
  - 保持期間定数 `TRASH_RETENTION_DAYS = 90`。通常一覧／ゴミ箱一覧の取得時に `deleted_at <= now - 90日` のレコードを自動永続削除（ファイルはストレージ上の物理ファイルも削除）する。
  - ノートフォルダの通常削除時は配下の子孫フォルダ・ノートへ同一タイムスタンプで `deleted_at` を付与。子ノートの単独復元時に親フォルダがゴミ箱内であれば `folder_id = None` へ昇格して復元する。
  - ファイル管理でゴミ箱内のファイルと同一 SHA-256 ハッシュが再アップロードされた場合は、`deleted_at = None` に戻して自動復元・重複排除リンクする。
  - `search_service.py` は `deleted_at IS NULL` のノートおよびファイルのみを検索対象とする。
- **API（`app/api/notes.py`, `app/api/files.py`）**:
  - ノート: `GET /api/v1/notes/trash`, `POST /api/v1/notes/{id}/restore`, `POST /api/v1/note-folders/{id}/restore`, `DELETE /api/v1/notes/{id}/permanent`, `DELETE /api/v1/note-folders/{id}/permanent`, `POST /api/v1/notes/trash/purge`
  - ファイル: `GET /api/v1/files/trash`, `POST /api/v1/files/{id}/restore`, `DELETE /api/v1/files/{id}/permanent`, `POST /api/v1/files/trash/purge`
- **フロントエンド（`pages/NotesPage.tsx`, `pages/FilesPage.tsx`, `utils/trash.ts`）**:
  - 各画面に「一覧 / ゴミ箱（件数バッジ）」タブを配置し、90 日自動削除の案内、削除日時・残り日数表示、個別復元・個別完全削除、および複数選択による一括完全削除 UI を提供。

## 15. ノート バージョン管理・差分表示設計

- **データモデル（マイグレーション `0014_add_note_versions`）**:
  - `note_versions` テーブル（`id`, `note_id` FK `ON DELETE CASCADE`, `version_number`（`UNIQUE(note_id, version_number)`）, `title`, `content`, `created_at`）。
- **サービス・API（`note_service.py`, `app/api/notes.py`）**:
  - `update_note` で `title` または `content` に差分がある場合、更新前のスナップショットを次の連番で `note_versions` に保存。
  - `GET /api/v1/notes/{note_id}/versions`（降順の履歴一覧）、`POST /api/v1/notes/{note_id}/versions/{version_id}/restore`（復元前の現在内容を自動スナップショットしてから指定版へ復元）。`NoteDetail` に `version_count` を含める。
  - `transfer_service.py` の `SUPPORTED_FORMAT_VERSION` を `"2.3"` に更新し、`note_versions` のエクスポート／インポートおよび旧 `"1.0"`〜`"2.2"` との後方互換を維持。
- **フロントエンド（`utils/diff.ts`, `components/NoteVersionHistoryModal.tsx`, `pages/NotesPage.tsx`）**:
  - `computeLineDiff`（LCS ベースの行単位差分計算）で「最新版との差分」「直前の版との差分」を行番号・`+`/`-` ハイライト・増減行数付きで表示し、ワンクリック（確認付き）で復元できるモーダルを提供。

## 16. ファイル管理 フォルダ階層化・ドラッグ＆ドロップ移動設計

- **データモデル（マイグレーション `0015_add_file_folders`）**:
  - `file_folders` テーブル（`id`, `parent_id` FK `ON DELETE SET NULL`, `name`, `deleted_at`, `created_at`, `updated_at`）を追加し、`stored_files.folder_id`（FK `file_folders.id` `ON DELETE SET NULL`）とインデックスを追加。
- **サービス・API（`file_service.py`, `app/api/files.py`）**:
  - `file-folders` CRUD・ゴミ箱（ソフトデリート／復元／永続削除）・循環参照防止チェック、`POST /api/v1/files` によるファイル管理画面からの直接アップロード（説明・フォルダ指定・SHA-256 重複排除対応）、`PATCH /api/v1/files/{file_id}` による `folder_id` 移動、および `/files/trash/purge` の `folder_ids` 対応を追加。
  - `DELETE /api/v1/files/orphans`（未使用ファイル一括ゴミ箱移動）を廃止し、`GET /api/v1/files?orphans_only=true`（未参照フィルタ）および `GET /api/v1/files?unassigned_only=true`（フォルダ未割当てフィルタ）を提供。
  - `transfer_service.py` の `SUPPORTED_FORMAT_VERSION` を `"2.4"` に更新し、`file_folders` および `stored_files.folder_id` のエクスポート／インポートと旧 `"1.0"`〜`"2.3"` との後方互換を維持。
- **フロントエンド（`utils/fileTree.ts`, `utils/pagination.ts`, `pages/FilesPage.tsx`）**:
  - 左ペインにフォルダ階層ツリー（「すべてのファイル」「ルート（未分類）」・再帰ツリー・ゴミ箱ドロップゾーン）を配置し、右ペインのファイル／サブフォルダ行と合わせてドラッグ＆ドロップによるフォルダ移動・ルート移動・ゴミ箱投入（`ゴミ箱` タブおよびサイドバーのドロップゾーン両対応）を実装。
  - 検索結果の一覧表示にクライアントサイドページネーション（既定 20 件、`[10, 20, 50, 100, 200, all]` 選択ドロップダウン、前へ／次へ・ページ番号切替）を実装。
  - アクセシビリティ代替手段として、ファイル詳細モーダルの「所属フォルダ」セレクトおよびフォルダ編集モーダルの「親フォルダ」セレクトを提供。

## 17. WBS 画面メモ・備忘録バナー設計

- **データモデル（マイグレーション `0017_add_app_settings`）**:
  - `app_settings` テーブル（`key` PK, `value`, `created_at`, `updated_at`）を追加し、キー `wbs_banner` で Markdown 本文を永続化。
- **サービス・API（`setting_service.py`, `app/api/settings.py`）**:
  - `GET /api/v1/settings/wbs-banner`（未設定時は空文字返却）、`PUT /api/v1/settings/wbs-banner`（作成・更新・空文字クリア）を提供。
  - `transfer_service.py` の `SUPPORTED_FORMAT_VERSION` を `"2.6"` に更新し、`app_settings` のエクスポート／インポートと旧 `"1.0"`〜`"2.5"` との後方互換を維持。
- **フロントエンド（`components/WbsBannerDialog.tsx`, `pages/TaskListPage.tsx`）**:
  - 内容未設定時はヘッダーに「メモバナーを追加」ボタンのみを表示し、内容設定時は検索バー上部に折りたたみ／展開・編集ボタン付きの Markdown バナーを表示。編集はコメント専用ダイアログと同一操作感の `WbsBannerDialog` で実施。

## 18. ファイル管理 簡易バージョン管理・テキスト差分表示設計

- **データモデル（マイグレーション `0018_add_file_versions`）**:
  - `stored_file_versions` テーブル（`id`, `file_id` FK `stored_files.id` `ON DELETE CASCADE`, `version_number`（`UNIQUE(file_id, version_number)`）, `sha256_hash`, `stored_path`, `original_filename`, `description`, `content_type`, `file_size`, `created_at`）を追加。
  - バージョン復元や別フォルダでの同一内容更新でも競合しないよう、`stored_files.sha256_hash` / `stored_path` の UNIQUE 制約を通常インデックス（`idx_stored_files_sha256_hash`, `idx_stored_files_stored_path`）へ移行し、物理ファイル削除時は `stored_files` と `stored_file_versions` の双方で未参照となったパスのみディスク削除（`_unlink_unreferenced_paths`）する。
- **サービス・API（`file_service.py`, `app/api/files.py`）**:
  - `POST /api/v1/files` で同一フォルダ・同一ファイル名（アクティブ）の既存ファイルがある場合に SHA-256 を比較し、内容が異なれば現行状態を `stored_file_versions` へ退避した上で最新版を更新（`new_version_created: true`）。`StoredFileRead` に `version_count`, `current_version`, `is_text` を含める。
  - `POST /api/v1/tasks/{task_id}/attachments` および `POST /api/v1/work-items/{item_id}/attachments` でも、アップロード対象タスクから最上位親タスクを辿って同一タスクツリー全体（親・子・孫タスクおよび配下の作業項目）の添付済みアクティブファイルから同一ファイル名（`display_filename` または `original_filename`）を検索（アップロード先直接添付 → 同一タスク → ツリー内他タスクの優先順）。内容が異なる場合は同様に `stored_file_versions` へ旧版を退避して最新版を更新し、未リンクであればアップロード先へ添付リンクを作成して `new_version_created: true` を返す。
  - `GET /api/v1/files/{file_id}/versions`（降順の過去バージョン一覧）、`GET /api/v1/files/{file_id}/text` / `GET /api/v1/files/{file_id}/versions/{version_id}/text`（テキスト系判定・2MB 上限・バイナリ保護・UTF-8/CP932/EUC-JP デコード対応）、`GET /api/v1/files/{file_id}/versions/{version_id}/download`（`<stem>_v<N><ext>` ダウンロード）、`POST /api/v1/files/{file_id}/versions/{version_id}/restore`（現行版を履歴へ退避して復元）を提供。
  - `transfer_service.py` の `SUPPORTED_FORMAT_VERSION` を `"2.7"` に更新し、`stored_file_versions` および過去バージョンの物理ファイル実体を ZIP / JSON エクスポート・インポートに含め、旧 `"1.0"`〜`"2.6"` との後方互換を維持。
- **フロントエンド（`components/FileVersionHistoryModal.tsx`, `pages/FilesPage.tsx`, `utils/diff.ts`）**:
  - 既存の `computeLineDiff` を再利用した `FileVersionHistoryModal` を追加し、過去バージョン一覧・最新版／直前版との差分・テキスト内容プレビュー・過去版ダウンロード・復元を提供。`FilesPage` の一覧行バージョンバッジおよび詳細モーダルの「履歴・差分」ボタンから起動できる。
