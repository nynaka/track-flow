import { BookOpen, Check, Copy, Keyboard, X } from "lucide-react";
import { useState } from "react";
import { copyTextToClipboard } from "../utils/clipboard";

export type MarkdownHelpTab = "shortcuts" | "syntax";
type SyntaxPlatformFilter = "all" | "github" | "gitlab" | "mkdocs" | "docusaurus";

interface MarkdownHelpPanelProps {
  activeTab: MarkdownHelpTab;
  onSelectTab: (tab: MarkdownHelpTab) => void;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  altKeys?: string[];
  effect: string;
  example: string;
}

interface SyntaxSnippet {
  id: string;
  label: string;
  description: string;
  code: string;
}

interface PlatformSyntaxGuide {
  id: Exclude<SyntaxPlatformFilter, "all">;
  name: string;
  subtitle: string;
  badgeClass: string;
  note?: string;
  snippets: readonly SyntaxSnippet[];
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

const PLATFORM_FILTER_OPTIONS: readonly { id: SyntaxPlatformFilter; label: string }[] = [
  { id: "all", label: "すべて" },
  { id: "github", label: "GitHub" },
  { id: "gitlab", label: "GitLab" },
  { id: "mkdocs", label: "MkDocs" },
  { id: "docusaurus", label: "Docusaurus" },
];

const PLATFORM_GUIDES: readonly PlatformSyntaxGuide[] = [
  {
    id: "github",
    name: "GitHub 形式",
    subtitle: "Alerts / GFM",
    badgeClass: "bg-slate-800 text-white",
    note: "Alerts 種別: NOTE / TIP / IMPORTANT / WARNING / CAUTION",
    snippets: [
      {
        id: "github-alerts",
        label: "注意書き（GitHub Alerts）",
        description: "引用ブロックの先頭に [!種別] を記述します。",
        code: [
          "> [!NOTE]",
          "> 補足やメモをここに書きます。",
          "",
          "> [!WARNING]",
          "> 注意事項を強調して表示します。",
        ].join("\n"),
      },
      {
        id: "github-gfm",
        label: "タスクリスト・取り消し線・脚注",
        description: "GFM のチェックボックスやテーブル、脚注に対応しています。",
        code: [
          "- [x] 完了した項目",
          "- [ ] 未完了の項目（~~旧案~~）",
          "",
          "本文の補足[^1]",
          "",
          "[^1]: 脚注の説明",
        ].join("\n"),
      },
    ],
  },
  {
    id: "gitlab",
    name: "GitLab 形式",
    subtitle: "Mermaid / 数式 / 折りたたみ",
    badgeClass: "bg-orange-600 text-white",
    snippets: [
      {
        id: "gitlab-mermaid",
        label: "Mermaid 図表",
        description: "mermaid コードブロックでフローチャートやシーケンス図を描画します。",
        code: ["```mermaid", "flowchart LR", "  A[開始] --> B[完了]", "```"].join("\n"),
      },
      {
        id: "gitlab-math",
        label: "数式（KaTeX）",
        description: "インラインは $...$、ブロック数式は $$...$$ で囲みます。",
        code: [
          "インライン数式: $E = mc^2$",
          "",
          "$$",
          "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}",
          "$$",
        ].join("\n"),
      },
      {
        id: "gitlab-details",
        label: "折りたたみブロック",
        description: "HTML の details / summary タグで開閉できます。",
        code: [
          "<details>",
          "<summary>詳細を開く</summary>",
          "",
          "折りたたまれる本文をここに書きます。",
          "</details>",
        ].join("\n"),
      },
    ],
  },
  {
    id: "mkdocs",
    name: "MkDocs 形式",
    subtitle: "Admonitions（注意書き・折りたたみ）",
    badgeClass: "bg-blue-600 text-white",
    note: "対応種別: note / info / tip / important / warning / caution / danger",
    snippets: [
      {
        id: "mkdocs-basic",
        label: "通常ブロック（!!!）",
        description: "本文は 4 スペース（またはタブ）で字下げします。",
        code: ['!!! note "タイトル"', "    本文を 4 スペース字下げして書きます。"].join("\n"),
      },
      {
        id: "mkdocs-collapsible",
        label: "折りたたみブロック（??? / ???+）",
        description: "??? は初期閉じ、???+ は初期開きで表示されます。",
        code: [
          '??? tip "クリックで展開"',
          "    折りたたまれる補足内容です。",
          "",
          '???+ warning "最初から開いた状態"',
          "    初期表示で展開される警告内容です。",
        ].join("\n"),
      },
    ],
  },
  {
    id: "docusaurus",
    name: "Docusaurus 形式",
    subtitle: "コンテナ記法（:::）",
    badgeClass: "bg-emerald-600 text-white",
    note: "対応種別: note / info / tip / important / warning / caution / danger",
    snippets: [
      {
        id: "docusaurus-basic",
        label: "コンテナブロック（::: 〜 :::）",
        description: "種別の後ろにスペース区切り（または [タイトル]）で任意のタイトルを付けられます。",
        code: [
          ":::tip ヒントのタイトル",
          "ヒントや補足をここに書きます。",
          ":::",
          "",
          ":::danger[重要警告]",
          "削除すると元に戻せません。",
          ":::",
        ].join("\n"),
      },
    ],
  },
];

function KeyCombo({ keys }: { keys: readonly string[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-0.5">
      {keys.map((k, idx) => (
        <span key={`${k}-${idx}`} className="inline-flex items-center gap-0.5">
          {idx > 0 && <span className="text-[10px] text-slate-400">+</span>}
          <kbd className="rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 shadow-2xs">
            {k}
          </kbd>
        </span>
      ))}
    </span>
  );
}

function ShortcutList({ title, rows }: { title: string; rows: readonly ShortcutRow[] }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-[11px] font-bold tracking-wider text-slate-500">{title}</h3>
      <ul className="divide-y divide-slate-200/80 overflow-hidden rounded-lg border border-slate-200 bg-white">
        {rows.map((row) => (
          <li key={row.keys.join("+")} className="space-y-1 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1">
                <KeyCombo keys={row.keys} />
                {row.altKeys && (
                  <>
                    <span className="text-[10px] text-slate-400">/</span>
                    <KeyCombo keys={row.altKeys} />
                  </>
                )}
              </div>
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                {row.example}
              </code>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-600">{row.effect}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MarkdownHelpPanel({
  activeTab,
  onSelectTab,
  onClose,
}: MarkdownHelpPanelProps) {
  const [platformFilter, setPlatformFilter] = useState<SyntaxPlatformFilter>("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const visibleGuides =
    platformFilter === "all"
      ? PLATFORM_GUIDES
      : PLATFORM_GUIDES.filter((g) => g.id === platformFilter);

  const handleCopy = async (id: string, code: string) => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === id ? null : current));
      }, 1500);
    }
  };

  return (
    <aside
      aria-label="Markdown 編集ヘルプ"
      className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-slate-50/80 shadow-xs lg:w-80 xl:w-96 lg:max-h-[70vh]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-2.5 py-2">
        <div role="tablist" aria-label="ヘルプ種別" className="inline-flex rounded-lg bg-slate-100 p-0.5">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "shortcuts"}
            onClick={() => onSelectTab("shortcuts")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              activeTab === "shortcuts"
                ? "bg-white text-blue-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
            ショートカット
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "syntax"}
            onClick={() => onSelectTab("syntax")}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
              activeTab === "syntax"
                ? "bg-white text-blue-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            記法ヘルプ
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="ヘルプを閉じる"
          title="ヘルプを閉じる"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {activeTab === "shortcuts" ? (
          <>
            <p className="text-[11px] leading-relaxed text-slate-600">
              編集エリア内のキーボード操作一覧です（macOS は{" "}
              <kbd className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px]">
                Ctrl
              </kbd>{" "}
              →{" "}
              <kbd className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono text-[10px]">
                Cmd
              </kbd>
              ）。
            </p>
            <ShortcutList title="文字装飾・リンク" rows={FORMAT_SHORTCUTS} />
            <ShortcutList title="インデント・行操作" rows={EDIT_SHORTCUTS} />
          </>
        ) : (
          <>
            <div className="space-y-2">
              <p className="text-[11px] leading-relaxed text-slate-600">
                GitHub / GitLab / MkDocs / Docusaurus の注意書き（Alerts・Admonitions）や拡張記法をそのまま使えます。
              </p>
              <div className="flex flex-wrap gap-1" role="group" aria-label="形式フィルタ">
                {PLATFORM_FILTER_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={platformFilter === opt.id}
                    onClick={() => setPlatformFilter(opt.id)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                      platformFilter === opt.id
                        ? "bg-blue-600 text-white"
                        : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {visibleGuides.map((guide) => (
                <section
                  key={guide.id}
                  className="space-y-2 rounded-lg border border-slate-200 bg-white p-3"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${guide.badgeClass}`}
                    >
                      {guide.name}
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {guide.subtitle}
                    </span>
                  </div>

                  {guide.note && (
                    <p className="rounded bg-slate-50 px-2 py-1 text-[10px] text-slate-600">
                      {guide.note}
                    </p>
                  )}

                  <div className="space-y-2.5">
                    {guide.snippets.map((snippet) => {
                      const isCopied = copiedId === snippet.id;
                      return (
                        <div key={snippet.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-xs font-semibold text-slate-800">
                              {snippet.label}
                            </h4>
                            <button
                              type="button"
                              onClick={() => void handleCopy(snippet.id, snippet.code)}
                              aria-label={`${snippet.label}の書式をコピー`}
                              className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" />
                                  <span className="text-emerald-700">コピー済み</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                  <span>コピー</span>
                                </>
                              )}
                            </button>
                          </div>
                          <p className="text-[11px] text-slate-500">{snippet.description}</p>
                          <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-900 px-2.5 py-2 font-mono text-[11px] leading-relaxed text-slate-100">
                            <code>{snippet.code}</code>
                          </pre>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
