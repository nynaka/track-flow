import mermaid from "mermaid";
import { useEffect, useMemo, useState } from "react";
import { copyTextToClipboard } from "../utils/clipboard";
import { renderMarkdownWithToc } from "../utils/markdown";
import { MarkdownToc } from "./MarkdownToc";

let mermaidInitialized = false;

const COPY_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>';

const CHECK_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

interface MarkdownViewProps {
  content: string;
  emptyMessage?: string;
  className?: string;
  showToc?: boolean;
}

export function MarkdownView({
  content,
  emptyMessage = "内容がまだ記述されていません。",
  className = "",
  showToc = false,
}: MarkdownViewProps) {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const { html, toc } = useMemo(() => renderMarkdownWithToc(content), [content]);

  useEffect(() => {
    const el = containerEl;
    if (!el || !html) return;

    const timers: number[] = [];
    const cleanups: Array<() => void> = [];

    // Attach copy-to-clipboard buttons to non-mermaid code blocks
    const preBlocks = el.querySelectorAll("pre");
    preBlocks.forEach((preEl) => {
      if (preEl.querySelector("code.language-mermaid")) return;
      if (preEl.parentElement?.classList.contains("code-block-wrapper")) return;

      const parent = preEl.parentNode;
      if (!parent) return;

      const wrapper = document.createElement("div");
      wrapper.className = "code-block-wrapper";
      parent.insertBefore(wrapper, preEl);
      wrapper.appendChild(preEl);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "code-copy-button";
      button.setAttribute("aria-label", "コードをコピー");
      button.title = "クリップボードにコピー";
      button.dataset.copied = "false";
      button.innerHTML = COPY_ICON_SVG;

      let resetTimer: number | undefined;

      const handleClick = async () => {
        const codeText = preEl.querySelector("code")?.textContent ?? preEl.textContent ?? "";
        const copied = await copyTextToClipboard(codeText);
        if (!copied) return;

        button.dataset.copied = "true";
        button.setAttribute("aria-label", "コピーしました");
        button.title = "コピーしました";
        button.innerHTML = CHECK_ICON_SVG;

        if (resetTimer !== undefined) {
          window.clearTimeout(resetTimer);
        }
        resetTimer = window.setTimeout(() => {
          button.dataset.copied = "false";
          button.setAttribute("aria-label", "コードをコピー");
          button.title = "クリップボードにコピー";
          button.innerHTML = COPY_ICON_SVG;
        }, 2000);
        timers.push(resetTimer);
      };

      button.addEventListener("click", handleClick);
      cleanups.push(() => button.removeEventListener("click", handleClick));
      wrapper.appendChild(button);
    });

    // Render mermaid diagrams
    const mermaidBlocks = el.querySelectorAll("code.language-mermaid");
    if (mermaidBlocks.length > 0) {
      if (!mermaidInitialized) {
        mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "default" });
        mermaidInitialized = true;
      }

      mermaidBlocks.forEach((codeEl, idx) => {
        const preEl = codeEl.parentElement;
        const source = codeEl.textContent ?? "";
        if (!preEl || !source.trim()) return;
        const id = `mermaid-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
        mermaid
          .render(id, source)
          .then(({ svg }) => {
            const wrapper = document.createElement("div");
            wrapper.className = "my-3 overflow-x-auto rounded-lg border border-slate-200 bg-white p-3";
            wrapper.innerHTML = svg;
            preEl.replaceWith(wrapper);
          })
          .catch(() => {
            // keep code block on invalid mermaid syntax
          });
      });
    }

    return () => {
      cleanups.forEach((fn) => fn());
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [containerEl, html]);

  if (!content.trim()) {
    return <p className="text-sm text-slate-400 italic">{emptyMessage}</p>;
  }

  return (
    <div className={showToc ? "flex flex-col-reverse gap-6 lg:flex-row lg:items-start" : ""}>
      <div className={showToc ? "min-w-0 flex-1" : ""}>
        <div
          ref={setContainerEl}
          className={`markdown-body break-words ${className}`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
      {showToc && <MarkdownToc items={toc} containerEl={containerEl} />}
    </div>
  );
}
