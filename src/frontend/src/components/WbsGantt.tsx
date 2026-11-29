import { GripVertical, MessageSquare, Paperclip, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type { Priority, TaskStatus } from "../types/api";
import { getPrioritySurfaceClass } from "../utils/priority";
import {
  addDays,
  applyBarDragDelta,
  computeTimelineRange,
  diffDays,
  getDayWidthPx,
  type BarDragMode,
  type WbsScale,
} from "../utils/wbs";
import { PriorityBadge } from "./PriorityBadge";
import { TaskStatusBadge } from "./TaskStatusBadge";

export interface WbsRowItem {
  id: number;
  rowKey?: string;
  label: string;
  badgeLabel?: string;
  status?: TaskStatus;
  sublabel?: string;
  priority?: Priority;
  attachmentCount?: number;
  commentCount?: number;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  interactive?: boolean;
  reorderable?: boolean;
  deletable?: boolean;
}

interface WbsGanttProps {
  rows: WbsRowItem[];
  scale: WbsScale;
  onScaleChange: (scale: WbsScale) => void;
  interactive?: boolean;
  onScheduleCommit?: (id: number, plannedStart: string, plannedEnd: string) => Promise<void>;
  onRowClick?: (id: number, row: WbsRowItem) => void;
  onRowReorder?: (fromIndex: number, toIndex: number) => Promise<void>;
  onRowDelete?: (id: number, label: string) => void | Promise<void>;
}

interface DragState {
  id: number;
  rowKey: string;
  mode: BarDragMode;
  originX: number;
  origStart: string;
  origEnd: string;
  previewStart: string;
  previewEnd: string;
}

function getRowKey(row: WbsRowItem): string {
  return row.rowKey ?? String(row.id);
}

export function WbsGantt({
  rows,
  scale,
  onScaleChange,
  interactive = false,
  onScheduleCommit,
  onRowClick,
  onRowReorder,
  onRowDelete,
}: WbsGanttProps) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [draggingRowIdx, setDraggingRowIdx] = useState<number | null>(null);
  const [dragOverRowIdx, setDragOverRowIdx] = useState<number | null>(null);
  const reorderable = Boolean(onRowReorder);
  const hasInteractiveRows = interactive && rows.some((r) => r.interactive !== false);
  const hasReorderableRows = reorderable && rows.some((r) => r.reorderable !== false);

  const timeline = useMemo(() => {
    const ranges: Array<{ start: string | null; end: string | null }> = [];
    for (const r of rows) {
      ranges.push({ start: r.plannedStart, end: r.plannedEnd });
      ranges.push({ start: r.actualStart, end: r.actualEnd });
    }
    return computeTimelineRange(ranges);
  }, [rows]);

  const dayWidth = getDayWidthPx(scale);
  const totalWidth = timeline.totalDays * dayWidth;

  const headerTicks = useMemo(() => {
    const ticks: Array<{ iso: string; label: string; leftPx: number; widthPx: number }> = [];
    const step = scale === "day" ? 1 : scale === "week" ? 7 : 15;
    for (let i = 0; i < timeline.totalDays; i += step) {
      const iso = addDays(timeline.start, i);
      const label = scale === "month" ? iso.slice(0, 7) : iso.slice(5);
      ticks.push({
        iso,
        label,
        leftPx: i * dayWidth,
        widthPx: Math.min(step, timeline.totalDays - i) * dayWidth,
      });
    }
    return ticks;
  }, [timeline, scale, dayWidth]);

  const startDrag = (
    e: React.PointerEvent,
    row: WbsRowItem,
    mode: BarDragMode,
  ) => {
    if (!interactive || row.interactive === false || !row.plannedStart || !row.plannedEnd) return;
    e.stopPropagation();
    e.preventDefault();

    const initial: DragState = {
      id: row.id,
      rowKey: getRowKey(row),
      mode,
      originX: e.clientX,
      origStart: row.plannedStart,
      origEnd: row.plannedEnd,
      previewStart: row.plannedStart,
      previewEnd: row.plannedEnd,
    };
    dragRef.current = initial;
    setDrag(initial);

    const handleMove = (ev: PointerEvent) => {
      const current = dragRef.current;
      if (!current) return;
      const dx = ev.clientX - current.originX;
      const deltaDays = Math.round(dx / dayWidth);
      const next = applyBarDragDelta(current.origStart, current.origEnd, current.mode, deltaDays);
      const updated = { ...current, previewStart: next.start, previewEnd: next.end };
      dragRef.current = updated;
      setDrag(updated);
    };

    const handleUp = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      const finalDrag = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (
        finalDrag &&
        onScheduleCommit &&
        (finalDrag.previewStart !== finalDrag.origStart || finalDrag.previewEnd !== finalDrag.origEnd)
      ) {
        void onScheduleCommit(finalDrag.id, finalDrag.previewStart, finalDrag.previewEnd);
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  };

  const renderBar = (
    startIso: string | null,
    endIso: string | null,
    colorClass: string,
    topClass: string,
    row?: WbsRowItem,
    isPlannedInteractive = false,
  ) => {
    if (!startIso || !endIso) return null;
    const leftDays = diffDays(timeline.start, startIso);
    const spanDays = Math.max(1, diffDays(startIso, endIso) + 1);
    const left = leftDays * dayWidth;
    const width = Math.max(spanDays * dayWidth, 12);

    return (
      <div
        style={{ left: `${left}px`, width: `${width}px` }}
        title={`${startIso} 〜 ${endIso}`}
        onPointerDown={
          isPlannedInteractive && row ? (e) => startDrag(e, row, "move") : undefined
        }
        className={`absolute ${topClass} h-4 rounded-sm ${colorClass} ${
          isPlannedInteractive ? "cursor-grab active:cursor-grabbing group" : ""
        }`}
      >
        {isPlannedInteractive && row && (
          <>
            <div
              onPointerDown={(e) => startDrag(e, row, "resize-left")}
              className="absolute inset-y-0 left-0 w-2 cursor-ew-resize rounded-l-sm bg-blue-800/40 opacity-0 group-hover:opacity-100"
              aria-label="予定開始日をリサイズ"
            />
            <div
              onPointerDown={(e) => startDrag(e, row, "resize-right")}
              className="absolute inset-y-0 right-0 w-2 cursor-ew-resize rounded-r-sm bg-blue-800/40 opacity-0 group-hover:opacity-100"
              aria-label="予定終了日をリサイズ"
            />
          </>
        )}
      </div>
    );
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5">
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-xs bg-blue-500" />
            予算（予定）{hasInteractiveRows ? " ※ドラッグ/端リサイズ可" : ""}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-xs bg-emerald-500" />
            実績
          </span>
          {hasReorderableRows && (
            <span className="text-slate-500">※項目行ドラッグ（または Alt+↑/↓）で並替可</span>
          )}
        </div>
        <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5 text-xs">
          {(["day", "week", "month"] as WbsScale[]).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onScaleChange(s)}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                scale === s ? "bg-white text-blue-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {s === "day" ? "日" : s === "week" ? "週" : "月"}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="p-8 text-center text-sm text-slate-400">表示する WBS データがありません。</div>
      ) : (
        <div className="flex overflow-x-auto">
          <div className="w-64 shrink-0 border-r border-slate-200 bg-white">
            <div className="h-9 border-b border-slate-200 bg-slate-50 px-3 flex items-center text-xs font-semibold text-slate-600">
              項目名
            </div>
            {rows.map((row, idx) => {
              const rowKey = getRowKey(row);
              const rowReorderable = reorderable && row.reorderable !== false;
              const rowDeletable = Boolean(onRowDelete) && row.deletable !== false;
              const priorityBg = row.priority ? getPrioritySurfaceClass(row.priority) : "bg-white";
              const isDraggingRow = draggingRowIdx === idx;
              const isDropTarget =
                rowReorderable &&
                dragOverRowIdx === idx &&
                draggingRowIdx !== null &&
                draggingRowIdx !== idx;
              const dropIndicatorClass = isDropTarget
                ? draggingRowIdx < idx
                  ? "border-b-2 border-b-blue-500"
                  : "border-t-2 border-t-blue-500"
                : "";
              return (
                <div
                  key={rowKey}
                  draggable={rowReorderable}
                  tabIndex={rowReorderable ? 0 : undefined}
                  onKeyDown={
                    rowReorderable && onRowReorder
                      ? (e) => {
                          if (e.altKey && e.key === "ArrowUp" && idx > 0 && rows[idx - 1].reorderable !== false) {
                            e.preventDefault();
                            void onRowReorder(idx, idx - 1);
                          } else if (
                            e.altKey &&
                            e.key === "ArrowDown" &&
                            idx < rows.length - 1 &&
                            rows[idx + 1].reorderable !== false
                          ) {
                            e.preventDefault();
                            void onRowReorder(idx, idx + 1);
                          }
                        }
                      : undefined
                  }
                  onDragStart={
                    rowReorderable
                      ? (e) => {
                          setDraggingRowIdx(idx);
                          e.dataTransfer.setData("text/plain", String(idx));
                          e.dataTransfer.effectAllowed = "move";
                        }
                      : undefined
                  }
                  onDragOver={
                    rowReorderable
                      ? (e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverRowIdx !== idx) setDragOverRowIdx(idx);
                        }
                      : undefined
                  }
                  onDragLeave={
                    rowReorderable
                      ? () => {
                          if (dragOverRowIdx === idx) setDragOverRowIdx(null);
                        }
                      : undefined
                  }
                  onDrop={
                    rowReorderable && onRowReorder
                      ? (e) => {
                          e.preventDefault();
                          const raw = e.dataTransfer.getData("text/plain");
                          const fromIdx = draggingRowIdx ?? (raw ? Number(raw) : null);
                          setDraggingRowIdx(null);
                          setDragOverRowIdx(null);
                          if (
                            fromIdx === null ||
                            Number.isNaN(fromIdx) ||
                            fromIdx === idx ||
                            rows[fromIdx]?.reorderable === false
                          ) {
                            return;
                          }
                          void onRowReorder(fromIdx, idx);
                        }
                      : undefined
                  }
                  onDragEnd={
                    rowReorderable
                      ? () => {
                          setDraggingRowIdx(null);
                          setDragOverRowIdx(null);
                        }
                      : undefined
                  }
                  onClick={() => onRowClick?.(row.id, row)}
                  className={`h-14 border-b border-slate-100 px-2.5 flex items-center gap-1.5 transition-colors ${priorityBg} ${dropIndicatorClass} ${
                    isDraggingRow ? "opacity-50" : ""
                  } ${rowReorderable ? "cursor-grab active:cursor-grabbing select-none" : ""} ${
                    onRowClick && !rowReorderable ? "cursor-pointer hover:brightness-95" : "hover:brightness-95"
                  }`}
                >
                  {rowReorderable && (
                    <GripVertical
                      className="h-4 w-4 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 flex-1 flex flex-col justify-center">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate text-sm font-medium text-slate-800">{row.label}</span>
                      {row.badgeLabel && (
                        <span className="shrink-0 rounded-full border border-indigo-200 bg-indigo-50 px-1.5 py-0 text-[10px] font-medium text-indigo-700">
                          {row.badgeLabel}
                        </span>
                      )}
                      {row.status && (
                        <TaskStatusBadge status={row.status} className="shrink-0 text-[10px] px-1.5 py-0" />
                      )}
                      {row.priority && (
                        <PriorityBadge priority={row.priority} className="shrink-0 text-[10px] px-1.5 py-0" />
                      )}
                    </div>
                    {(row.sublabel ||
                      (row.attachmentCount ?? 0) > 0 ||
                      (row.commentCount ?? 0) > 0) && (
                      <div className="flex items-center gap-2 truncate text-xs text-slate-500">
                        {row.sublabel && <span className="truncate">{row.sublabel}</span>}
                        {(row.attachmentCount ?? 0) > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px]">
                            <Paperclip className="h-3 w-3" aria-hidden="true" />
                            {row.attachmentCount}
                          </span>
                        )}
                        {(row.commentCount ?? 0) > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px]">
                            <MessageSquare className="h-3 w-3" aria-hidden="true" />
                            {row.commentCount}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  {rowDeletable && onRowDelete && (
                    <button
                      type="button"
                      draggable={false}
                      onClick={(e) => {
                        e.stopPropagation();
                        void onRowDelete(row.id, row.label);
                      }}
                      aria-label={`${row.label} を削除`}
                      title="削除"
                      className="shrink-0 rounded p-1 text-slate-400 hover:bg-red-100/80 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="relative flex-1 overflow-x-auto">
            <div style={{ width: `${totalWidth}px` }}>
              <div className="relative h-9 border-b border-slate-200 bg-slate-50">
                {headerTicks.map((tick) => (
                  <div
                    key={tick.iso}
                    style={{ left: `${tick.leftPx}px`, width: `${tick.widthPx}px` }}
                    className="absolute inset-y-0 border-l border-slate-200 px-1.5 flex items-center text-[11px] text-slate-500 truncate"
                  >
                    {tick.label}
                  </div>
                ))}
              </div>

              {rows.map((row, idx) => {
                const rowKey = getRowKey(row);
                const rowInteractive = interactive && row.interactive !== false;
                const rowReorderable = reorderable && row.reorderable !== false;
                const isDraggingThis = drag?.rowKey === rowKey;
                const pStart = isDraggingThis ? drag.previewStart : row.plannedStart;
                const pEnd = isDraggingThis ? drag.previewEnd : row.plannedEnd;
                const priorityBg = row.priority ? getPrioritySurfaceClass(row.priority) : "bg-white";
                const isDropTarget =
                  rowReorderable &&
                  dragOverRowIdx === idx &&
                  draggingRowIdx !== null &&
                  draggingRowIdx !== idx;
                const dropIndicatorClass = isDropTarget
                  ? draggingRowIdx < idx
                    ? "border-b-2 border-b-blue-500"
                    : "border-t-2 border-t-blue-500"
                  : "";
                return (
                  <div
                    key={rowKey}
                    className={`relative h-14 border-b border-slate-100 ${priorityBg} ${dropIndicatorClass} ${
                      draggingRowIdx === idx ? "opacity-50" : ""
                    }`}
                  >
                    {headerTicks.map((tick) => (
                      <div
                        key={tick.iso}
                        style={{ left: `${tick.leftPx}px` }}
                        className="pointer-events-none absolute inset-y-0 border-l border-slate-100"
                      />
                    ))}
                    {renderBar(pStart, pEnd, "bg-blue-500/90 shadow-xs", "top-2", row, rowInteractive)}
                    {renderBar(row.actualStart, row.actualEnd, "bg-emerald-500/90", "top-7")}
                    {!pStart && !row.actualStart && (
                      <span className="absolute left-3 top-4 text-xs text-slate-300">期間未設定</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
