import { ArrowRightCircle, CheckCircle2, Circle, Inbox } from "lucide-react";
import type { ActionTarget, RetrospectiveAction } from "../types/api";
import { ACTION_TARGET_LABELS } from "../utils/ledger";
import { MarkdownView } from "./MarkdownView";

interface ActionCandidatesPanelProps {
  target: Exclude<ActionTarget, "knowledge">;
  candidates: RetrospectiveAction[];
  includeCompleted: boolean;
  onToggleIncludeCompleted: (next: boolean) => void;
  onSelectCandidate: (action: RetrospectiveAction) => void;
  onToggleRegistered: (action: RetrospectiveAction, nextValue: boolean) => Promise<void>;
}

function isTargetRegistered(
  action: RetrospectiveAction,
  target: Exclude<ActionTarget, "knowledge">,
): boolean {
  if (target === "lesson") return action.lesson_registered;
  if (target === "risk") return action.risk_registered;
  return action.checklist_registered;
}

export function ActionCandidatesPanel({
  target,
  candidates,
  includeCompleted,
  onToggleIncludeCompleted,
  onSelectCandidate,
  onToggleRegistered,
}: ActionCandidatesPanelProps) {
  const targetLabel = ACTION_TARGET_LABELS[target];
  const unregisteredCount = candidates.filter((a) => !isTargetRegistered(a, target)).length;

  return (
    <section
      aria-label={`${targetLabel}の登録項目候補`}
      className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Inbox className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-900">
            振り返り Action からの登録項目候補（未登録 {unregisteredCount} 件）
          </h2>
        </div>
        <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={includeCompleted}
            onChange={(e) => onToggleIncludeCompleted(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          登録済みも表示
        </label>
      </div>

      {candidates.length === 0 ? (
        <p className="text-xs text-slate-500">
          {includeCompleted
            ? `${targetLabel}に分類された Action はまだありません。`
            : `未登録の${targetLabel}候補はありません。`}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
          {candidates.map((action) => {
            const registered = isTargetRegistered(action, target);
            return (
              <div
                key={action.id}
                className={`rounded-lg border p-3 space-y-2 transition-colors ${
                  registered
                    ? "border-emerald-200 bg-emerald-50/60"
                    : "border-indigo-200/80 bg-white"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {registered ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          登録済み
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                          <Circle className="h-2.5 w-2.5" aria-hidden="true" />
                          未登録
                        </span>
                      )}
                      {action.task_title && (
                        <span className="truncate text-[11px] text-slate-500">
                          タスク: {action.task_title}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-slate-900">{action.title}</h3>
                  </div>
                </div>

                {action.description.trim() && (
                  <div className="max-h-24 overflow-y-auto rounded bg-slate-50/80 px-2 py-1 text-xs">
                    <MarkdownView content={action.description} />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onSelectCandidate(action)}
                    className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    <ArrowRightCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    {registered ? "再度この候補から登録" : `${targetLabel}に登録`}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleRegistered(action, !registered)}
                    className="text-[11px] text-slate-500 hover:text-slate-800 hover:underline"
                  >
                    {registered ? "未登録に戻す" : "登録済みにする"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
