import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { WorkItemModal } from "../components/WorkItemModal";
import type { WorkItemDetail } from "../types/api";
import { broadcastWorkItemUpdated } from "../utils/workItemPopout";

export function WorkItemPopoutPage() {
  const { itemId: itemIdParam } = useParams<{ itemId: string }>();
  const itemId = Number(itemIdParam);

  const [item, setItem] = useState<WorkItemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadItem = useCallback(async () => {
    if (!Number.isFinite(itemId) || itemId <= 0) {
      setError("無効な作業項目 ID です。");
      setLoading(false);
      return;
    }
    setError(null);
    try {
      const detail = await api.getWorkItem(itemId);
      setItem(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "作業項目の読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    void loadItem();
  }, [loadItem]);

  useEffect(() => {
    if (item) {
      document.title = `${item.title} - track-flow`;
    }
    return () => {
      document.title = "track-flow";
    };
  }, [item]);

  const handleUpdated = useCallback(async () => {
    const detail = await api.getWorkItem(itemId);
    setItem(detail);
    broadcastWorkItemUpdated(detail.task_id, detail.id);
  }, [itemId]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-400">
        読み込み中...
      </div>
    );
  }

  if (error || !item) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 p-6 text-center">
        <p className="text-sm text-red-600">{error ?? "作業項目が見つかりませんでした。"}</p>
        <a
          href="/"
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          タスク一覧へ戻る
        </a>
      </div>
    );
  }

  return (
    <WorkItemModal
      variant="page"
      item={item}
      onClose={() => window.close()}
      onUpdated={handleUpdated}
    />
  );
}
