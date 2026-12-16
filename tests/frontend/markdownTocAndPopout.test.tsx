// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView } from "../../src/frontend/src/components/MarkdownView";
import {
  hasMarkdownHeadings,
  renderMarkdownWithToc,
  resolveEffectiveShowToc,
} from "../../src/frontend/src/utils/markdown";
import { buildNotePopoutUrl, openNotePopout } from "../../src/frontend/src/utils/notePopout";

describe("renderMarkdownWithToc", () => {
  it("extracts headings into TOC and assigns unique IDs to heading elements", () => {
    const md = [
      "# 設計ドキュメント",
      "",
      "## 1. 概要",
      "本文です。",
      "",
      "### 詳細 `API` 仕様",
      "",
      "## 1. 概要",
      "同名セクションの重複テスト。",
    ].join("\n");

    const { html, toc } = renderMarkdownWithToc(md);

    expect(toc).toHaveLength(4);
    expect(toc[0]).toEqual({ id: "設計ドキュメント", text: "設計ドキュメント", level: 1 });
    expect(toc[1]).toEqual({ id: "1-概要", text: "1. 概要", level: 2 });
    expect(toc[2]).toEqual({ id: "詳細-api-仕様", text: "詳細 API 仕様", level: 3 });
    expect(toc[3]).toEqual({ id: "1-概要-2", text: "1. 概要", level: 2 });

    expect(html).toContain('<h1 id="設計ドキュメント">');
    expect(html).toContain('<h2 id="1-概要">');
    expect(html).toContain('<h3 id="詳細-api-仕様">');
    expect(html).toContain('<h2 id="1-概要-2">');
  });

  it("returns empty toc when markdown has no headings", () => {
    const { html, toc } = renderMarkdownWithToc("普通の段落テキストのみです。");
    expect(toc).toEqual([]);
    expect(html).toContain("普通の段落テキストのみです。");
  });

  it("detects whether markdown has headings and ignores hashes inside code blocks", () => {
    expect(hasMarkdownHeadings("")).toBe(false);
    expect(hasMarkdownHeadings("本文のみで、見出しはありません。")).toBe(false);
    expect(hasMarkdownHeadings("```python\n# これはコメントで見出しではない\nprint(1)\n```")).toBe(
      false,
    );
    expect(hasMarkdownHeadings("## セクション見出し\n本文")).toBe(true);
  });

  it("auto-disables effective TOC when headings are absent and restores preference when present", () => {
    expect(resolveEffectiveShowToc(true, false)).toBe(false);
    expect(resolveEffectiveShowToc(false, false)).toBe(false);
    expect(resolveEffectiveShowToc(true, true)).toBe(true);
    expect(resolveEffectiveShowToc(false, true)).toBe(false);
  });
});

describe("MarkdownView with MkDocs-style TOC", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders Table of Contents navigation when showToc is true and headings exist", () => {
    const md = ["# タイトル", "## セクションA", "### サブ項目", "## セクションB"].join("\n\n");

    act(() => {
      root.render(<MarkdownView content={md} showToc />);
    });

    const nav = container.querySelector('nav[aria-label="目次"]');
    expect(nav).not.toBeNull();
    const links = Array.from(nav!.querySelectorAll("a"));
    expect(links.map((a) => a.textContent?.trim())).toEqual([
      "タイトル",
      "セクションA",
      "サブ項目",
      "セクションB",
    ]);
    expect(links[1].getAttribute("href")).toBe("#セクションa");
  });

  it("toggles TOC visibility without remounting markdown body and shows empty state when no headings", () => {
    act(() => {
      root.render(<MarkdownView content="# 見出しあり" showToc />);
    });
    const bodyElBefore = container.querySelector(".markdown-body");
    expect(container.querySelector('nav[aria-label="目次"]')).not.toBeNull();

    act(() => {
      root.render(<MarkdownView content="# 見出しあり" showToc={false} />);
    });
    expect(container.querySelector('nav[aria-label="目次"]')).toBeNull();
    expect(container.querySelector(".markdown-body")).toBe(bodyElBefore);

    act(() => {
      root.render(<MarkdownView content="見出しなし本文" showToc />);
    });
    const nav = container.querySelector('nav[aria-label="目次"]');
    expect(nav).not.toBeNull();
    expect(nav!.textContent).toContain("見出し");
    expect(nav!.textContent).toContain("ありません");
  });
});

describe("notePopout utility", () => {
  it("builds popout URLs for view and edit modes", () => {
    expect(buildNotePopoutUrl(42, "view")).toBe("/notes/42/popout");
    expect(buildNotePopoutUrl(42, "edit")).toBe("/notes/42/popout?mode=edit");
  });

  it("opens a named popup window via window.open", () => {
    const mockPopup = { focus: vi.fn() } as unknown as Window;
    const openSpy = vi.spyOn(window, "open").mockReturnValue(mockPopup);

    const opened = openNotePopout(15, "edit");
    expect(opened).toBe(true);
    expect(openSpy).toHaveBeenCalledWith(
      "/notes/15/popout?mode=edit",
      "trackflow-note-15",
      expect.stringContaining("popup=yes"),
    );
    expect(mockPopup.focus).toHaveBeenCalledTimes(1);

    openSpy.mockRestore();
  });
});
