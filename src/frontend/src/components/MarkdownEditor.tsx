import { useState } from "react";
import { MarkdownView } from "./MarkdownView";

export type MarkdownEditorMode = "write" | "preview" | "split";

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  label?: string;
  defaultMode?: MarkdownEditorMode;
  tabOrder?: readonly MarkdownEditorMode[];
}

const DEFAULT_TAB_ORDER: readonly MarkdownEditorMode[] = ["write", "preview", "split"];

const MODE_LABELS: Record<MarkdownEditorMode, string> = {
  write: "編集",
  preview: "プレビュー",
  split: "分割",
};

export function MarkdownEditor({
  value,
  onChange,
  placeholder = "Markdown 形式で記述できます（GFM / GitHub Alerts / MkDocs / Docusaurus / Mermaid / 数式対応）",
  rows = 6,
  label,
  defaultMode = "write",
  tabOrder = DEFAULT_TAB_ORDER,
}: MarkdownEditorProps) {
  const [mode, setMode] = useState<MarkdownEditorMode>(defaultMode);

  const tabBtn = (target: MarkdownEditorMode) => (
    <button
      key={target}
      type="button"
      onClick={() => setMode(target)}
      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
        mode === target
          ? "bg-white text-blue-700 shadow-xs"
          : "text-slate-600 hover:text-slate-900"
      }`}
    >
      {MODE_LABELS[target]}
    </button>
  );

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        {label ? <span className="text-xs font-semibold text-slate-700">{label}</span> : <span />}
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
          {tabOrder.map((tab) => tabBtn(tab))}
        </div>
      </div>

      <div className={mode === "split" ? "grid grid-cols-1 gap-3 md:grid-cols-2" : ""}>
        {(mode === "write" || mode === "split") && (
          <textarea
            value={value}
            onChange={(e) => onChange(e.target.value)}
            rows={rows}
            placeholder={placeholder}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        )}
        {(mode === "preview" || mode === "split") && (
          <div className="min-h-[140px] rounded-lg border border-slate-200 bg-white p-3">
            <MarkdownView content={value} emptyMessage="プレビューする内容がありません。" />
          </div>
        )}
      </div>
    </div>
  );
}
