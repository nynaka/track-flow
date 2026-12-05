import { List } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { MarkdownTocItem } from "../utils/markdown";

interface MarkdownTocProps {
  items: readonly MarkdownTocItem[];
  containerEl?: HTMLElement | null;
}

const INDENT_CLASS_BY_DEPTH: Record<number, string> = {
  0: "pl-2.5",
  1: "pl-5",
  2: "pl-7",
  3: "pl-9",
  4: "pl-11",
  5: "pl-12",
};

export function MarkdownToc({ items, containerEl }: MarkdownTocProps) {
  const [activeId, setActiveId] = useState<string | null>(items[0]?.id ?? null);

  const minLevel = useMemo(
    () => (items.length > 0 ? Math.min(...items.map((item) => item.level)) : 1),
    [items],
  );

  useEffect(() => {
    setActiveId(items[0]?.id ?? null);
  }, [items]);

  useEffect(() => {
    if (!containerEl || items.length === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }

    const headings = items
      .map((item) => containerEl.querySelector<HTMLElement>(`[id="${CSS.escape(item.id)}"]`))
      .filter((el): el is HTMLElement => el !== null);

    if (headings.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0 && visible[0].target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      {
        rootMargin: "-10% 0px -75% 0px",
        threshold: 0,
      },
    );

    headings.forEach((h) => observer.observe(h));
    return () => observer.disconnect();
  }, [containerEl, items]);

  const handleJump = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    e.preventDefault();
    setActiveId(id);
    const target =
      (containerEl && typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? containerEl.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`)
        : null) ?? document.getElementById(id);
    if (target && typeof target.scrollIntoView === "function") {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <aside className="w-full shrink-0 lg:w-56 xl:w-64">
      <nav
        aria-label="目次"
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto"
      >
        <div className="mb-2 flex items-center gap-1.5 border-b border-slate-200 pb-2 text-xs font-bold tracking-wide text-slate-700">
          <List className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
          <span>目次</span>
        </div>
        {items.length === 0 ? (
          <p className="text-xs leading-relaxed text-slate-500">
            見出し（<code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px]">#</code> 〜{" "}
            <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px]">######</code>
            ）がありません。
          </p>
        ) : (
          <ul className="space-y-0.5 border-l border-slate-200">
            {items.map((item) => {
              const depth = Math.min(Math.max(item.level - minLevel, 0), 5);
              const indentClass = INDENT_CLASS_BY_DEPTH[depth] ?? "pl-12";
              const isActive = activeId === item.id;
              return (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    onClick={(e) => handleJump(e, item.id)}
                    className={`-ml-px block border-l-2 py-1 pr-2 text-xs leading-snug transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${indentClass} ${
                      isActive
                        ? "border-blue-600 font-semibold text-blue-700"
                        : "border-transparent text-slate-600 hover:border-slate-400 hover:text-slate-900"
                    }`}
                  >
                    {item.text}
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </nav>
    </aside>
  );
}
