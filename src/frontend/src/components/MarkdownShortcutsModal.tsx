import { Keyboard, X } from "lucide-react";
import { useEffect } from "react";

interface MarkdownShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  altKeys?: string[];
  effect: string;
  example: string;
}

const FORMAT_SHORTCUTS: readonly ShortcutRow[] = [
  {
    keys: ["Ctrl", "B"],
    altKeys: ["Cmd", "B"],
    effect: "太字（選択文字を囲む／再押下で解除）",
    example: "**text**",
  },
  {
    keys: ["Ctrl", "I"],
    altKeys: ["Cmd", "I"],
    effect: "斜体（選択文字を囲む／再押下で解除）",
    example: "*text*",
  },
  {
    keys: ["Ctrl", "Shift", "S"],
    altKeys: ["Alt", "S"],
    effect: "取り消し線（選択文字を囲む／再押下で解除）",
    example: "~~text~~",
  },
  {
    keys: ["Ctrl", "E"],
    altKeys: ["Ctrl", "`"],
    effect: "インラインコード（選択文字を囲む／再押下で解除）",
    example: "`code`",
  },
  {
    keys: ["Ctrl", "K"],
    altKeys: ["Cmd", "K"],
    effect: "リンク挿入（選択文字をラベルにし url を選択状態に）",
    example: "[text](url)",
  },
];

const EDIT_SHORTCUTS: readonly ShortcutRow[] = [
  {
    keys: ["Tab"],
    effect: "次の 4 スペース区切りまで空白挿入（複数行選択時は各行頭へ 4 スペース一括インデント）",
    example: "    - item",
  },
  {
    keys: ["Shift", "Tab"],
    effect: "現在行または選択行の先頭から最大 4 スペースをインデント解除",
    example: "- item",
  },
  {
    keys: ["Ctrl", "C"],
    altKeys: ["Cmd", "C"],
    effect: "未選択時にカーソル行を改行付きで 1 行コピー（VS Code 互換）",
    example: "現在行 + 改行",
  },
];

function KeyCombo({ keys }: { keys: readonly string[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {keys.map((k, idx) => (
        <span key={`${k}-${idx}`} className="inline-flex items-center gap-1">
          {idx > 0 && <span className="text-[11px] text-slate-400">+</span>}
          <kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700 shadow-2xs">
            {k}
          </kbd>
        </span>
      ))}
    </span>
  );
}

function ShortcutTable({ title, rows }: { title: string; rows: readonly ShortcutRow[] }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h3>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 font-semibold">キー操作</th>
              <th className="px-3 py-2 font-semibold">効果</th>
              <th className="px-3 py-2 font-semibold">変換例</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.keys.join("+")} className="align-top">
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <div className="flex flex-col gap-1">
                    <KeyCombo keys={row.keys} />
                    {row.altKeys && (
                      <div className="flex items-center gap-1 text-[11px] text-slate-400">
                        <span>/</span>
                        <KeyCombo keys={row.altKeys} />
                      </div>
                    )}
                  </div>
                </td>
                <td className="px-3 py-2.5 text-slate-700">{row.effect}</td>
                <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                  {row.example}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function MarkdownShortcutsModal({ isOpen, onClose }: MarkdownShortcutsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Markdown 編集ショートカット一覧"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2">
            <Keyboard className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">
              Markdown 編集ショートカット（簡易マニュアル）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <p className="text-xs text-slate-600">
            Markdown 編集エリア内で利用できるキーボードショートカット一覧です（macOS では{" "}
            <kbd className="rounded border border-slate-300 bg-slate-50 px-1 py-0.5 font-mono text-[11px]">
              Ctrl
            </kbd>{" "}
            を{" "}
            <kbd className="rounded border border-slate-300 bg-slate-50 px-1 py-0.5 font-mono text-[11px]">
              Cmd
            </kbd>{" "}
            に読み替えて利用できます）。
          </p>

          <ShortcutTable title="文字装飾・リンク" rows={FORMAT_SHORTCUTS} />
          <ShortcutTable title="インデント・行操作" rows={EDIT_SHORTCUTS} />
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
