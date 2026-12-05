import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { copyTextToClipboard } from "../utils/clipboard";
import {
  applyMarkdownTabIndent,
  getCurrentLineForCopy,
  insertMarkdownLink,
  toggleMarkdownInlineFormat,
  type TabIndentResult,
} from "../utils/markdownIndent";
import { MarkdownView } from "./MarkdownView";

export type MarkdownEditorMode = "write" | "preview" | "split";

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  label?: string;
  headerAction?: ReactNode;
  textareaClassName?: string;
  previewClassName?: string;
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
  headerAction,
  textareaClassName = "",
  previewClassName = "",
  defaultMode = "write",
  tabOrder = DEFAULT_TAB_ORDER,
}: MarkdownEditorProps) {
  const [mode, setMode] = useState<MarkdownEditorMode>(defaultMode);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingSelectionRef = useRef<{ start: number; end: number } | null>(null);

  useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    const el = textareaRef.current;
    if (pending && el) {
      el.setSelectionRange(pending.start, pending.end);
      pendingSelectionRef.current = null;
    }
  }, [value]);

  const applyEditResult = (el: HTMLTextAreaElement, result: TabIndentResult) => {
    if (result.value === value) {
      el.setSelectionRange(result.selectionStart, result.selectionEnd);
      return;
    }
    pendingSelectionRef.current = {
      start: result.selectionStart,
      end: result.selectionEnd,
    };
    onChange(result.value);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }
    const el = e.currentTarget;

    if (e.key === "Tab") {
      e.preventDefault();
      applyEditResult(
        el,
        applyMarkdownTabIndent(value, el.selectionStart, el.selectionEnd, e.shiftKey),
      );
      return;
    }

    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    // Alt+S (VS Code-style) or Ctrl/Cmd+Shift+S -> strikethrough
    if ((e.altKey && !mod && key === "s") || (mod && e.shiftKey && !e.altKey && key === "s")) {
      e.preventDefault();
      applyEditResult(
        el,
        toggleMarkdownInlineFormat(value, el.selectionStart, el.selectionEnd, "~~"),
      );
      return;
    }

    if (!mod || e.altKey || e.shiftKey) {
      return;
    }

    if (key === "b") {
      e.preventDefault();
      applyEditResult(
        el,
        toggleMarkdownInlineFormat(value, el.selectionStart, el.selectionEnd, "**"),
      );
    } else if (key === "i") {
      e.preventDefault();
      applyEditResult(
        el,
        toggleMarkdownInlineFormat(value, el.selectionStart, el.selectionEnd, "*"),
      );
    } else if (key === "e" || e.key === "`") {
      e.preventDefault();
      applyEditResult(
        el,
        toggleMarkdownInlineFormat(value, el.selectionStart, el.selectionEnd, "`"),
      );
    } else if (key === "k") {
      e.preventDefault();
      applyEditResult(el, insertMarkdownLink(value, el.selectionStart, el.selectionEnd));
    }
  };

  const handleCopy = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    if (el.selectionStart !== el.selectionEnd) {
      return;
    }
    const lineWithNewline = getCurrentLineForCopy(value, el.selectionStart);
    e.preventDefault();
    if (e.clipboardData) {
      e.clipboardData.setData("text/plain", lineWithNewline);
    } else {
      void copyTextToClipboard(lineWithNewline);
    }
  };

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          {label ? <span className="text-xs font-semibold text-slate-700">{label}</span> : null}
          {headerAction}
        </div>
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
          {tabOrder.map((tab) => tabBtn(tab))}
        </div>
      </div>

      <div className={mode === "split" ? "grid grid-cols-1 gap-3 md:grid-cols-2" : ""}>
        {(mode === "write" || mode === "split") && (
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onCopy={handleCopy}
            rows={rows}
            placeholder={placeholder}
            className={`w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 shadow-xs focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 ${textareaClassName}`.trim()}
          />
        )}
        {(mode === "preview" || mode === "split") && (
          <div
            className={`min-h-[140px] rounded-lg border border-slate-200 bg-white p-3 ${previewClassName}`.trim()}
          >
            <MarkdownView content={value} emptyMessage="プレビューする内容がありません。" />
          </div>
        )}
      </div>
    </div>
  );
}
