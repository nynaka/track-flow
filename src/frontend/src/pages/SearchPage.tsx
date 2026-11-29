import { Clock, ExternalLink, Paperclip, Search, X } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { ArchiveStateBadge } from "../components/ArchiveStateBadge";
import type { SearchEntityType, SearchResponse, SearchResultItem } from "../types/api";
import {
  SEARCH_ENTITY_META,
  buildSnippet,
  getSearchEntityMeta,
  splitHighlightSegments,
  tokenizeQuery,
} from "../utils/search";

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function HighlightedText({ text, tokens }: { text: string; tokens: string[] }) {
  const segments = useMemo(() => splitHighlightSegments(text, tokens), [text, tokens]);
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark
            key={idx}
            className="rounded bg-yellow-200/80 px-0.5 text-slate-900 font-medium"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

function getItemKey(item: SearchResultItem): string {
  return `${item.entity_type}-${item.entity_id}`;
}

export function SearchPage() {
  const [inputValue, setInputValue] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [selectedType, setSelectedType] = useState<SearchEntityType | "all">("all");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());

  const tokens = useMemo(() => tokenizeQuery(submittedQuery), [submittedQuery]);

  const runSearch = useCallback(
    async (query: string, typeFilter: SearchEntityType | "all") => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.searchTexts({
          q: query,
          types: typeFilter === "all" ? undefined : [typeFilter],
        });
        setResult(data);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "検索の実行に失敗しました。");
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void runSearch(submittedQuery, selectedType);
  }, [runSearch, submittedQuery, selectedType]);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const next = inputValue.trim();
    if (next === submittedQuery) {
      void runSearch(next, selectedType);
    } else {
      setSubmittedQuery(next);
    }
  };

  const handleClear = () => {
    setInputValue("");
    setSubmittedQuery("");
  };

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">テキスト検索</h1>
        <p className="mt-1 text-sm text-slate-500">
          タスク概要・作業項目・コメント・添付ファイルの簡単な説明・ノートを横断検索できます。キーワードが空の場合は更新日時が新しい順に表示します。
        </p>
      </header>

      {/* Search Form & Type Filters */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[240px]">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              id="global-search-input"
              type="search"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder="キーワードを入力（スペース区切りでAND検索・空欄で新着一覧）"
              aria-label="検索キーワード"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            />
            {inputValue && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="検索キーワードをクリア"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            検索
          </button>
        </form>

        {/* Entity Type Filter Chips */}
        <div
          role="group"
          aria-label="検索対象の絞り込み"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => setSelectedType("all")}
            aria-pressed={selectedType === "all"}
            className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              selectedType === "all"
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
            }`}
          >
            すべて
          </button>
          {SEARCH_ENTITY_META.map((meta) => {
            const active = selectedType === meta.type;
            return (
              <button
                key={meta.type}
                type="button"
                onClick={() => setSelectedType(meta.type)}
                aria-pressed={active}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  active
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                }`}
              >
                {meta.label}
              </button>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Results Header */}
      {!loading && result && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            {submittedQuery
              ? `「${submittedQuery}」の検索結果: ${result.total} 件（新しい順）`
              : `全テキスト一覧: ${result.total} 件（新しい順）`}
          </span>
        </div>
      )}

      {/* Results List */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          検索中...
        </div>
      ) : !result || result.items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">
            該当するテキスト情報が見つかりませんでした。
          </p>
          <p className="text-xs text-slate-500">
            キーワードや種別フィルタを変更するか、空欄で検索して新着データを確認してください。
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {result.items.map((item) => {
            const meta = getSearchEntityMeta(item.entity_type);
            const key = getItemKey(item);
            const isExpanded = expandedKeys.has(key);
            const snippet = buildSnippet(item.text, tokens, 220);
            const canExpand = item.text.trim().length > 220;
            const displayBody = isExpanded ? item.text.trim() : snippet;

            return (
              <article
                key={key}
                className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                    {item.task_archive_state && item.task_archive_state !== "active" && (
                      <ArchiveStateBadge state={item.task_archive_state} />
                    )}
                    <Link
                      to={item.link}
                      className="inline-flex items-center gap-1 text-sm font-bold text-slate-900 hover:text-blue-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                    >
                      <HighlightedText text={item.title} tokens={tokens} />
                      <ExternalLink className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    </Link>
                  </div>
                  <div className="flex items-center gap-1 text-xs text-slate-400">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <time dateTime={item.timestamp}>{formatTimestamp(item.timestamp)}</time>
                  </div>
                </div>

                {/* Context links */}
                {(item.task_id || item.work_item_id || item.file_id) && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    {item.task_id && item.entity_type !== "task" && (
                      <span>
                        タスク:{" "}
                        <Link
                          to={`/tasks/${item.task_id}`}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          #{item.task_id} {item.task_title ?? ""}
                        </Link>
                      </span>
                    )}
                    {item.task_id &&
                      item.work_item_id &&
                      item.entity_type !== "work_item" && (
                        <span>
                          作業項目:{" "}
                          <Link
                            to={`/tasks/${item.task_id}?workItemId=${item.work_item_id}`}
                            className="font-medium text-blue-600 hover:underline"
                          >
                            #{item.work_item_id} {item.work_item_title ?? ""}
                          </Link>
                        </span>
                      )}
                    {item.file_id && (
                      <a
                        href={api.getFileDownloadUrl(
                          item.file_id,
                          item.display_filename ?? undefined,
                        )}
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                      >
                        <Paperclip className="h-3 w-3" aria-hidden="true" />
                        ダウンロード
                      </a>
                    )}
                  </div>
                )}

                {/* Text body preview */}
                <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-700 whitespace-pre-wrap break-words">
                  {displayBody ? (
                    <HighlightedText text={displayBody} tokens={tokens} />
                  ) : (
                    <span className="text-xs text-slate-400">（テキスト本文なし）</span>
                  )}
                </div>

                {canExpand && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => toggleExpand(key)}
                      className="text-xs font-medium text-blue-600 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                    >
                      {isExpanded ? "折りたたむ" : "全文を表示"}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
