import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView } from "../../src/frontend/src/components/MarkdownView";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({ svg: "<svg></svg>" }),
  },
}));

// Tell React 18 that this environment supports act()
(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("MarkdownView code block copy button", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("renders a copy button in the top-right wrapper of fenced code blocks", () => {
    const md = ["```ts", "const x = 42;", "console.log(x);", "```"].join("\n");

    act(() => {
      root.render(<MarkdownView content={md} />);
    });

    const wrapper = container.querySelector(".code-block-wrapper");
    expect(wrapper).not.toBeNull();
    expect(wrapper?.querySelector("pre")).not.toBeNull();

    const button = wrapper?.querySelector<HTMLButtonElement>("button.code-copy-button");
    expect(button).not.toBeNull();
    expect(button?.type).toBe("button");
    expect(button?.getAttribute("aria-label")).toBe("コードをコピー");
  });

  it("copies code text to clipboard and shows copied state temporarily", async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const md = ["```bash", "echo hello", "```"].join("\n");
    act(() => {
      root.render(<MarkdownView content={md} />);
    });

    const button = container.querySelector<HTMLButtonElement>("button.code-copy-button");
    expect(button).not.toBeNull();

    await act(async () => {
      button!.click();
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith("echo hello\n");
    expect(button?.dataset.copied).toBe("true");
    expect(button?.getAttribute("aria-label")).toBe("コピーしました");

    act(() => {
      vi.advanceTimersByTime(2100);
    });

    expect(button?.dataset.copied).toBe("false");
    expect(button?.getAttribute("aria-label")).toBe("コードをコピー");
  });

  it("does not attach a copy button to mermaid code blocks", () => {
    const md = ["```mermaid", "flowchart LR", "  A --> B", "```"].join("\n");

    act(() => {
      root.render(<MarkdownView content={md} />);
    });

    expect(container.querySelector("button.code-copy-button")).toBeNull();
  });

  it("renders all heading levels h1 through h6", () => {
    const md = ["# H1", "## H2", "### H3", "#### H4", "##### H5", "###### H6"].join("\n\n");

    act(() => {
      root.render(<MarkdownView content={md} />);
    });

    for (let level = 1; level <= 6; level += 1) {
      const heading = container.querySelector(`h${level}`);
      expect(heading).not.toBeNull();
      expect(heading?.textContent).toBe(`H${level}`);
    }
  });

  it("renders hyperlinks with target=_blank and rel=noopener noreferrer", () => {
    const md = "See [Docs](https://example.com/docs) and [Top](#top).";

    act(() => {
      root.render(<MarkdownView content={md} />);
    });

    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>("a"));
    expect(links).toHaveLength(2);

    expect(links[0].getAttribute("href")).toBe("https://example.com/docs");
    expect(links[0].getAttribute("target")).toBe("_blank");
    expect(links[0].getAttribute("rel")).toBe("noopener noreferrer");

    expect(links[1].getAttribute("href")).toBe("#top");
    expect(links[1].getAttribute("target")).toBeNull();
  });

  it("applies left, center, and right alignment styles to GFM table cells", () => {
    const cssPath = resolve(__dirname, "../../src/frontend/src/index.css");
    const cssText = readFileSync(cssPath, "utf-8").replace(/^@import\s+.*;\s*$/gm, "");
    const styleEl = document.createElement("style");
    styleEl.textContent = cssText;
    document.head.appendChild(styleEl);

    try {
      const md = [
        "| Left | Center | Right | Default |",
        "| :-- | :--: | --: | --- |",
        "| L | C | R | D |",
      ].join("\n");

      act(() => {
        root.render(<MarkdownView content={md} />);
      });

      const headers = Array.from(container.querySelectorAll<HTMLTableCellElement>("th"));
      const cells = Array.from(container.querySelectorAll<HTMLTableCellElement>("td"));

      expect(headers).toHaveLength(4);
      expect(cells).toHaveLength(4);

      expect(getComputedStyle(headers[0]).textAlign).toBe("left");
      expect(getComputedStyle(headers[1]).textAlign).toBe("center");
      expect(getComputedStyle(headers[2]).textAlign).toBe("right");
      expect(getComputedStyle(headers[3]).textAlign).toBe("left");

      expect(getComputedStyle(cells[0]).textAlign).toBe("left");
      expect(getComputedStyle(cells[1]).textAlign).toBe("center");
      expect(getComputedStyle(cells[2]).textAlign).toBe("right");
      expect(getComputedStyle(cells[3]).textAlign).toBe("left");
    } finally {
      styleEl.remove();
    }
  });
});
