---
name: tailwind-ui
description: >-
  Tailwind CSS を使ってタスク管理ツールの画面や UI コンポーネントを作成・修正する際の標準手順。
  タスク一覧、詳細、フォーム、モーダル、フィルタバーなどの UI 実装・スタイル調整時に使用する。
---

# Tailwind CSS / React UI 実装手順

このスキルは、`track-flow` フロントエンド（`src/frontend/`：React + TypeScript + Vite + Tailwind CSS v4 + `lucide-react`）で一貫性・保守性の高い UI を実装するための手順を定義します。

## 前提確認

1. 既存の共通コンポーネント・ユーティリティを確認し、重複実装を避ける：
   - **レイアウト・ナビゲーション**: `src/frontend/src/components/Layout.tsx`, `src/frontend/src/App.tsx`
   - **ステータス表示・変更**: `src/frontend/src/utils/taskStatus.ts`, `src/frontend/src/components/TaskStatusBadge.tsx`（5 ステータス配色を一元管理）
   - **Markdown / Mermaid 描画・編集**: `src/frontend/src/components/MarkdownView.tsx`, `MarkdownEditor.tsx`（4 プラットフォーム互換＋XSS サニタイズ＋Mermaid 対応済み）
   - **WBS / ツリー計算**: `src/frontend/src/utils/wbs.ts`, `src/frontend/src/utils/noteTree.ts`
   - **型・API クライアント**: `src/frontend/src/types/api.ts`, `src/frontend/src/api/client.ts`
2. ロジック（ツリー構築・グルーピング・クランプ・日付計算等）は `src/frontend/src/utils/` に純粋関数として切り出し、`tests/frontend/` に Vitest のユニットテストを先行作成（TDD）する。

## 実装ステップ

1. **構造（セマンティック HTML）の設計**
   - `main`, `aside`, `section`, `article`, `header`, `button`, `form`, `label` などの適切な要素を使用する。
   - アイコンのみのボタンやインラインセレクトには `aria-label` を付与する。
2. **Tailwind ユーティリティによるスタイリング**
   - 原則として Tailwind のユーティリティクラスで装飾を行う（リサイズ幅など動的な数値のみ CSS 変数／最小限のインラインスタイルを許容）。
   - モバイルファーストで記述し、`sm:`, `md:`, `lg:`, `xl:` ブレークポイントでレスポンシブ対応する。
   - インタラクティブ要素には `hover:`, `focus-visible:`, `disabled:` の状態スタイルを指定する。
3. **状態表現・操作性の網羅**
   - 各画面・フォームで「通常状態」「空状態（案内＋作成導線）」「ローディング状態」「エラー状態」「操作完了通知（`role="status"`）」を網羅する。
   - ドラッグ＆ドロップ（WBS バー・カンバンカード）や境界リサイズ（スプリッター）では、楽観的更新＋失敗時ロールバック、ドラッグ中の `select-none`、およびキーボード・セレクトによる代替操作を用意する。
4. **クラス名の動的生成に関する注意**
   - Tailwind のビルド時スキャンで検出できるよう、`bg-${color}-500` のような文字列結合でクラス名を動的生成しない。完全なクラス名文字列を定数マッピングで選択する。

## 検証チェックリスト

- [ ] `npm --prefix src/frontend test`（Vitest）がすべて通過する。
- [ ] `npm --prefix src/frontend run typecheck`（`tsc --noEmit`）がエラーなく完了する。
- [ ] `npm --prefix src/frontend run build`（Tailwind CSS 生成含む本番ビルド）がエラーなく完了する。
- [ ] モバイル幅・デスクトップ幅の両方でレイアウト崩れがない。
- [ ] キーボード操作とフォーカスリングが機能する。
