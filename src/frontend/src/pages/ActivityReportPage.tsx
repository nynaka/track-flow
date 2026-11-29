import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  MessageSquare,
  Paperclip,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { MarkdownView } from "../components/MarkdownView";
import { PriorityBadge } from "../components/PriorityBadge";
import { TaskStatusBadge } from "../components/TaskStatusBadge";
import type { PeriodReportResponse } from "../types/api";
import {
  formatLocalDate,
  getCustomDateRange,
  getIsoWeekOfDate,
  getIsoWeekRange,
  getIsoWeeksInYear,
  getMonthRange,
  shiftDateRange,
  shiftIsoWeek,
  shiftMonth,
  type PeriodMode,
  type PeriodRange,
} from "../utils/period";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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

function formatPeriodText(start: string | null, end: string | null): string {
  if (!start && !end) return "未設定";
  return `${start ?? "未設定"} 〜 ${end ?? "未設定"}`;
}

const MODE_OPTIONS: readonly { value: PeriodMode; label: string }[] = [
  { value: "day", label: "日付指定" },
  { value: "week", label: "週指定" },
  { value: "month", label: "月指定" },
];

export function ActivityReportPage() {
  const today = useMemo(() => new Date(), []);
  const initialIsoWeek = useMemo(() => getIsoWeekOfDate(today), [today]);

  const [mode, setMode] = useState<PeriodMode>("week");
  const [dateFrom, setDateFrom] = useState<string>(() => formatLocalDate(today));
  const [dateTo, setDateTo] = useState<string>(() => formatLocalDate(today));
  const [weekYear, setWeekYear] = useState<number>(initialIsoWeek.isoYear);
  const [weekNumber, setWeekNumber] = useState<number>(initialIsoWeek.isoWeek);
  const [monthYear, setMonthYear] = useState<number>(today.getFullYear());
  const [monthNumber, setMonthNumber] = useState<number>(today.getMonth() + 1);

  const [report, setReport] = useState<PeriodReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const tzOffsetMinutes = useMemo(() => -new Date().getTimezoneOffset(), []);

  const weekOptions = useMemo(() => getIsoWeeksInYear(weekYear), [weekYear]);

  // Clamp weekNumber when switching from a 53-week year to a 52-week year
  const effectiveWeekNumber = Math.min(weekNumber, weekOptions.length);

  const yearChoices = useMemo(() => {
    const center = mode === "week" ? weekYear : monthYear;
    const baseYear = today.getFullYear();
    const minY = Math.min(baseYear - 3, center - 1);
    const maxY = Math.max(baseYear + 2, center + 1);
    const list: number[] = [];
    for (let y = minY; y <= maxY; y += 1) list.push(y);
    return list;
  }, [mode, weekYear, monthYear, today]);

  const periodRange: PeriodRange = useMemo(() => {
    if (mode === "day") {
      return getCustomDateRange(dateFrom, dateTo);
    }
    if (mode === "week") {
      return getIsoWeekRange(weekYear, effectiveWeekNumber);
    }
    return getMonthRange(monthYear, monthNumber);
  }, [mode, dateFrom, dateTo, weekYear, effectiveWeekNumber, monthYear, monthNumber]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getPeriodReport({
        date_from: periodRange.dateFrom,
        date_to: periodRange.dateTo,
        period_label: periodRange.label,
        tz_offset_minutes: tzOffsetMinutes,
      });
      setReport(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "作業レポートの取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [periodRange, tzOffsetMinutes]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const downloadUrl = useMemo(
    () =>
      api.getPeriodReportDownloadUrl({
        date_from: periodRange.dateFrom,
        date_to: periodRange.dateTo,
        period_label: periodRange.label,
        tz_offset_minutes: tzOffsetMinutes,
      }),
    [periodRange, tzOffsetMinutes],
  );

  const handleShiftPeriod = (delta: number) => {
    if (mode === "day") {
      const next = shiftDateRange(dateFrom, dateTo, delta);
      setDateFrom(next.dateFrom);
      setDateTo(next.dateTo);
    } else if (mode === "week") {
      const next = shiftIsoWeek(weekYear, effectiveWeekNumber, delta);
      setWeekYear(next.isoYear);
      setWeekNumber(next.isoWeek);
    } else {
      const next = shiftMonth(monthYear, monthNumber, delta);
      setMonthYear(next.year);
      setMonthNumber(next.month);
    }
  };

  const handleResetCurrent = () => {
    const now = new Date();
    if (mode === "day") {
      const todayStr = formatLocalDate(now);
      setDateFrom(todayStr);
      setDateTo(todayStr);
    } else if (mode === "week") {
      const iso = getIsoWeekOfDate(now);
      setWeekYear(iso.isoYear);
      setWeekNumber(iso.isoWeek);
    } else {
      setMonthYear(now.getFullYear());
      setMonthNumber(now.getMonth() + 1);
    }
  };

  const currentResetLabel = mode === "day" ? "今日" : mode === "week" ? "今週" : "今月";

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">作業レポート</h1>
          <p className="mt-1 text-sm text-slate-500">
            指定した期間に作業を行ったタスク・作業項目のメモ、コメント、添付ファイルをひとまとめで確認・出力できます。
          </p>
        </div>
        <a
          href={downloadUrl}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Markdown ダウンロード
        </a>
      </header>

      {/* Filter Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Mode Tabs */}
          <div
            role="tablist"
            aria-label="期間指定方法"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1"
          >
            {MODE_OPTIONS.map((opt) => {
              const active = mode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(opt.value)}
                  className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                    active
                      ? "bg-white text-blue-700 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Quick Nav */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleShiftPeriod(-1)}
              aria-label="前の期間"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              前へ
            </button>
            <button
              type="button"
              onClick={handleResetCurrent}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {currentResetLabel}
            </button>
            <button
              type="button"
              onClick={() => handleShiftPeriod(1)}
              aria-label="次の期間"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              次へ
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Period Pickers */}
        <div className="flex flex-wrap items-end gap-4">
          {mode === "day" && (
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label
                  htmlFor="report-date-from"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  開始日
                </label>
                <input
                  id="report-date-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (!next) return;
                    setDateFrom(next);
                    if (next > dateTo) {
                      setDateTo(next);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                />
              </div>
              <span className="pb-2 text-sm text-slate-500" aria-hidden="true">
                〜
              </span>
              <div>
                <label
                  htmlFor="report-date-to"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  終了日
                </label>
                <input
                  id="report-date-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => {
                    const next = e.target.value;
                    if (!next) return;
                    setDateTo(next);
                    if (next < dateFrom) {
                      setDateFrom(next);
                    }
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                />
              </div>
            </div>
          )}

          {mode === "week" && (
            <>
              <div>
                <label
                  htmlFor="report-week-year"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  年
                </label>
                <select
                  id="report-week-year"
                  value={weekYear}
                  onChange={(e) => setWeekYear(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {yearChoices.map((y) => (
                    <option key={y} value={y}>
                      {y}年
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-[280px] flex-1 max-w-md">
                <label
                  htmlFor="report-week-select"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  週（第何週・期間）
                </label>
                <select
                  id="report-week-select"
                  value={effectiveWeekNumber}
                  onChange={(e) => setWeekNumber(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {weekOptions.map((w) => (
                    <option key={w.isoWeek} value={w.isoWeek}>
                      {w.optionLabel}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          {mode === "month" && (
            <>
              <div>
                <label
                  htmlFor="report-month-year"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  年
                </label>
                <select
                  id="report-month-year"
                  value={monthYear}
                  onChange={(e) => setMonthYear(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {yearChoices.map((y) => (
                    <option key={y} value={y}>
                      {y}年
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="report-month-select"
                  className="mb-1 block text-xs font-semibold text-slate-700"
                >
                  月
                </label>
                <select
                  id="report-month-select"
                  value={monthNumber}
                  onChange={(e) => setMonthNumber(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m}>
                      {m}月
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div className="ml-auto flex items-center gap-2 rounded-lg bg-blue-50 px-3.5 py-2 text-sm font-medium text-blue-800">
            <Calendar className="h-4 w-4 text-blue-600" aria-hidden="true" />
            <span>対象期間: {periodRange.label}</span>
          </div>
        </div>
      </section>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Summary Cards */}
      {report && (
        <section
          aria-label="集計サマリー"
          className="grid grid-cols-2 gap-3 sm:grid-cols-4"
        >
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">該当タスク</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {report.summary.task_count}
              <span className="ml-1 text-xs font-normal text-slate-500">件</span>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">該当作業項目</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {report.summary.work_item_count}
              <span className="ml-1 text-xs font-normal text-slate-500">件</span>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">コメント</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {report.summary.comment_count}
              <span className="ml-1 text-xs font-normal text-slate-500">件</span>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-xs font-medium text-slate-500">添付ファイル</div>
            <div className="mt-1 text-2xl font-bold text-slate-900">
              {report.summary.attachment_count}
              <span className="ml-1 text-xs font-normal text-slate-500">件</span>
            </div>
          </div>
        </section>
      )}

      {/* Report Body */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
          読み込み中...
        </div>
      ) : !report || report.tasks.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">
            この期間に作業が行われたタスク・作業項目はありません。
          </p>
          <p className="text-xs text-slate-500">
            別の期間を選択するか、タスク・作業項目の実績期間・予定期間・コメント・添付ファイルを登録してください。
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {report.tasks.map((task) => (
            <article
              key={task.id}
              className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
            >
              {/* Task Header */}
              <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-4 space-y-2">
                {task.ancestors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    {task.ancestors.map((anc, idx) => (
                      <span key={anc.id} className="inline-flex items-center gap-1.5">
                        {idx > 0 && <span>/</span>}
                        <Link to={`/tasks/${anc.id}`} className="hover:text-blue-600">
                          {anc.title}
                        </Link>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Link
                      to={`/tasks/${task.id}`}
                      className="text-lg font-bold text-slate-900 hover:text-blue-600"
                    >
                      #{task.id} {task.title}
                    </Link>
                    <TaskStatusBadge status={task.status} />
                    <PriorityBadge priority={task.priority} />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {task.match_reasons.map((reason) => (
                      <span
                        key={reason}
                        className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700"
                      >
                        {reason}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="p-5 space-y-5">
                {/* Task Description / Memo */}
                <section className="space-y-2">
                  <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    タスク概要・メモ
                  </h2>
                  <div className="rounded-lg border border-slate-100 bg-slate-50/50 p-3.5">
                    <MarkdownView
                      content={task.description}
                      emptyMessage="タスク概要・メモは未入力です。"
                    />
                  </div>
                </section>

                {/* Task Attachments */}
                {task.attachments.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                      <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                      タスク添付ファイル ({task.attachments.length})
                    </h2>
                    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {task.attachments.map((att) => (
                        <li
                          key={att.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-sm"
                        >
                          <div className="space-y-0.5">
                            <a
                              href={api.getFileDownloadUrl(att.file_id, att.display_filename)}
                              className="font-medium text-blue-600 hover:underline"
                            >
                              {att.display_filename}
                            </a>
                            {att.description && (
                              <p className="text-xs text-slate-600">{att.description}</p>
                            )}
                          </div>
                          <span className="text-xs text-slate-400">
                            {formatFileSize(att.file_size)} ・ {att.content_type}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Task Comments */}
                {task.comments.length > 0 && (
                  <section className="space-y-2">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                      タスクコメント ({task.comments.length})
                    </h2>
                    <div className="space-y-2">
                      {task.comments.map((c) => (
                        <div
                          key={c.id}
                          className="rounded-lg border border-slate-200 bg-white p-3 space-y-1.5"
                        >
                          <div className="text-xs text-slate-400">
                            {formatTimestamp(c.created_at)}
                          </div>
                          <MarkdownView content={c.body} />
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {/* Matched Work Items */}
                {task.work_items.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                      該当作業項目 ({task.work_items.length})
                    </h2>
                    <div className="space-y-3">
                      {task.work_items.map((wi) => (
                        <div
                          key={wi.id}
                          className="rounded-lg border border-slate-200 bg-slate-50/40 p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-bold text-slate-900">
                                #{wi.id} {wi.title}
                              </h3>
                              <PriorityBadge priority={wi.priority} />
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {wi.match_reasons.map((reason) => (
                                <span
                                  key={reason}
                                  className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
                                >
                                  {reason}
                                </span>
                              ))}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600">
                            <span>
                              予定期間:{" "}
                              <strong className="font-medium text-slate-800">
                                {formatPeriodText(wi.planned_start_date, wi.planned_end_date)}
                              </strong>
                            </span>
                            <span>
                              実績期間:{" "}
                              <strong className="font-medium text-slate-800">
                                {formatPeriodText(wi.actual_start_date, wi.actual_end_date)}
                              </strong>
                            </span>
                          </div>

                          {/* Work item description */}
                          <div className="rounded-md border border-slate-200/80 bg-white p-3">
                            <div className="mb-1 text-xs font-semibold text-slate-500">
                              作業概要・メモ
                            </div>
                            <MarkdownView
                              content={wi.description}
                              emptyMessage="作業概要・メモは未入力です。"
                            />
                          </div>

                          {/* Work item attachments */}
                          {wi.attachments.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                                添付ファイル ({wi.attachments.length})
                              </div>
                              <ul className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
                                {wi.attachments.map((att) => (
                                  <li
                                    key={att.id}
                                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                                  >
                                    <div className="space-y-0.5">
                                      <a
                                        href={api.getFileDownloadUrl(
                                          att.file_id,
                                          att.display_filename,
                                        )}
                                        className="font-medium text-blue-600 hover:underline"
                                      >
                                        {att.display_filename}
                                      </a>
                                      {att.description && (
                                        <p className="text-slate-600">{att.description}</p>
                                      )}
                                    </div>
                                    <span className="text-slate-400">
                                      {formatFileSize(att.file_size)} ・ {att.content_type}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Work item comments */}
                          {wi.comments.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="flex items-center gap-1 text-xs font-semibold text-slate-500">
                                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                                コメント ({wi.comments.length})
                              </div>
                              <div className="space-y-1.5">
                                {wi.comments.map((c) => (
                                  <div
                                    key={c.id}
                                    className="rounded-md border border-slate-200 bg-white p-2.5 space-y-1"
                                  >
                                    <div className="text-xs text-slate-400">
                                      {formatTimestamp(c.created_at)}
                                    </div>
                                    <MarkdownView content={c.body} />
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
