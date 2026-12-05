import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MarkdownEditor } from "../../src/frontend/src/components/MarkdownEditor";
import { MarkdownHelpPanel } from "../../src/frontend/src/components/MarkdownHelpPanel";
import {
  applyMarkdownTabIndent,
  getCurrentLineForCopy,
  insertMarkdownLink,
  toggleMarkdownInlineFormat,
} from "../../src/frontend/src/utils/markdownIndent";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("applyMarkdownTabIndent", () => {
  it("inserts up to 4 spaces to align to the next 4-space tab stop on single cursor", () => {
    // Column 0 -> +4 spaces
    expect(applyMarkdownTabIndent("hello", 0, 0, false)).toEqual({
      value: "    hello",
      selectionStart: 4,
      selectionEnd: 4,
    });
    // Column 1 -> +3 spaces
    expect(applyMarkdownTabIndent("a", 1, 1, false)).toEqual({
      value: "a   ",
      selectionStart: 4,
      selectionEnd: 4,
    });
    // Column 2 -> +2 spaces
    expect(applyMarkdownTabIndent("ab", 2, 2, false)).toEqual({
      value: "ab  ",
      selectionStart: 4,
      selectionEnd: 4,
    });
    // Column 3 -> +1 space
    expect(applyMarkdownTabIndent("abc", 3, 3, false)).toEqual({
      value: "abc ",
      selectionStart: 4,
      selectionEnd: 4,
    });
    // Column 4 -> +4 spaces (next tab stop at 8)
    expect(applyMarkdownTabIndent("abcd", 4, 4, false)).toEqual({
      value: "abcd    ",
      selectionStart: 8,
      selectionEnd: 8,
    });
    // Second line column 2 -> +2 spaces
    expect(applyMarkdownTabIndent("line1\nab", 8, 8, false)).toEqual({
      value: "line1\nab  ",
      selectionStart: 10,
      selectionEnd: 10,
    });
  });

  it("replaces single-line selection with spaces to next tab stop", () => {
    // "a[bc]d" -> start at col 1 -> inserts 3 spaces
    expect(applyMarkdownTabIndent("abcd", 1, 3, false)).toEqual({
      value: "a   d",
      selectionStart: 4,
      selectionEnd: 4,
    });
  });

  it("indents all selected lines at line start when multiple lines are selected", () => {
    const src = "line1\nline2\nline3";
    // Select from middle of line1 (index 2) to middle of line3 (index 14)
    const res = applyMarkdownTabIndent(src, 2, 14, false);
    expect(res.value).toBe("    line1\n    line2\n    line3");
    expect(res.selectionStart).toBe(6);
    expect(res.selectionEnd).toBe(26);
  });

  it("does not indent trailing line when multi-line selection ends at column 0", () => {
    const src = "line1\nline2\nline3";
    // Select "line1\nline2\n" (0..12)
    const res = applyMarkdownTabIndent(src, 0, 12, false);
    expect(res.value).toBe("    line1\n    line2\nline3");
    expect(res.selectionStart).toBe(4);
    expect(res.selectionEnd).toBe(20);
  });

  it("unindents current line up to 4 spaces on Shift+Tab with single cursor", () => {
    // 6 leading spaces -> removes 4, leaves 2
    expect(applyMarkdownTabIndent("      hello", 8, 8, true)).toEqual({
      value: "  hello",
      selectionStart: 4,
      selectionEnd: 4,
    });
    // 2 leading spaces -> removes 2
    expect(applyMarkdownTabIndent("  hello", 3, 3, true)).toEqual({
      value: "hello",
      selectionStart: 1,
      selectionEnd: 1,
    });
    // 0 leading spaces -> unchanged
    expect(applyMarkdownTabIndent("hello", 2, 2, true)).toEqual({
      value: "hello",
      selectionStart: 2,
      selectionEnd: 2,
    });
    // Leading tab character -> removes 1 tab
    expect(applyMarkdownTabIndent("\thello", 2, 2, true)).toEqual({
      value: "hello",
      selectionStart: 1,
      selectionEnd: 1,
    });
  });

  it("unindents all selected lines up to 4 spaces on Shift+Tab", () => {
    const src = "    line1\n  line2\nline3";
    const res = applyMarkdownTabIndent(src, 2, src.length, true);
    expect(res.value).toBe("line1\nline2\nline3");
    expect(res.selectionStart).toBe(0);
    expect(res.selectionEnd).toBe(res.value.length);
  });
});

describe("MarkdownEditor Tab key integration", () => {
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
  });

  it("handles Tab and Shift+Tab inside textarea without moving focus", () => {
    let current = "ab";
    const renderEditor = () => {
      act(() => {
        root.render(
          <MarkdownEditor
            value={current}
            onChange={(next) => {
              current = next;
              renderEditor();
            }}
          />,
        );
      });
    };

    renderEditor();
    const textarea = container.querySelector("textarea");
    expect(textarea).not.toBeNull();

    // Place cursor at end of "ab" (col 2) and press Tab -> inserts 2 spaces
    textarea!.setSelectionRange(2, 2);
    const tabEvent = new KeyboardEvent("keydown", {
      key: "Tab",
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      textarea!.dispatchEvent(tabEvent);
    });
    expect(tabEvent.defaultPrevented).toBe(true);
    expect(current).toBe("ab  ");
    expect(textarea!.selectionStart).toBe(4);
    expect(textarea!.selectionEnd).toBe(4);

    // Press Shift+Tab on "    item" -> unindents to "item"
    current = "    item";
    renderEditor();
    textarea!.setSelectionRange(6, 6);
    const shiftTabEvent = new KeyboardEvent("keydown", {
      key: "Tab",
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      textarea!.dispatchEvent(shiftTabEvent);
    });
    expect(shiftTabEvent.defaultPrevented).toBe(true);
    expect(current).toBe("item");
    expect(textarea!.selectionStart).toBe(2);
    expect(textarea!.selectionEnd).toBe(2);
  });

  it("copies current line with trailing newline when copying without selection, and leaves selected copy alone", () => {
    const src = "first line\nsecond line\nthird line";
    expect(getCurrentLineForCopy(src, 0)).toBe("first line\n");
    expect(getCurrentLineForCopy(src, 14)).toBe("second line\n");
    expect(getCurrentLineForCopy(src, src.length)).toBe("third line\n");
    expect(getCurrentLineForCopy("", 0)).toBe("\n");

    act(() => {
      root.render(<MarkdownEditor value={src} onChange={() => {}} />);
    });
    const textarea = container.querySelector("textarea");
    expect(textarea).not.toBeNull();

    // Case 1: No selection -> copies current line with trailing newline
    textarea!.setSelectionRange(14, 14);
    const copiedData: Record<string, string> = {};
    const copyNoSelection = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(copyNoSelection, "clipboardData", {
      value: {
        setData(type: string, data: string) {
          copiedData[type] = data;
        },
      },
    });
    act(() => {
      textarea!.dispatchEvent(copyNoSelection);
    });
    expect(copyNoSelection.defaultPrevented).toBe(true);
    expect(copiedData["text/plain"]).toBe("second line\n");

    // Case 2: Selection exists -> does not intercept native copy
    textarea!.setSelectionRange(0, 5);
    const copyWithSelection = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(copyWithSelection, "clipboardData", {
      value: {
        setData() {
          throw new Error("should not override native selection copy");
        },
      },
    });
    act(() => {
      textarea!.dispatchEvent(copyWithSelection);
    });
    expect(copyWithSelection.defaultPrevented).toBe(false);
  });

  it("toggles bold, italic, strikethrough, inline code, and inserts links", () => {
    // Bold wrap & toggle unwrap
    const b1 = toggleMarkdownInlineFormat("hello world", 6, 11, "**");
    expect(b1).toEqual({ value: "hello **world**", selectionStart: 8, selectionEnd: 13 });
    const b2 = toggleMarkdownInlineFormat(b1.value, b1.selectionStart, b1.selectionEnd, "**");
    expect(b2).toEqual({ value: "hello world", selectionStart: 6, selectionEnd: 11 });

    // Bold with no selection places cursor in middle
    expect(toggleMarkdownInlineFormat("hello ", 6, 6, "**")).toEqual({
      value: "hello ****",
      selectionStart: 8,
      selectionEnd: 8,
    });

    // Italic on already-bold text wraps to ***...*** and toggles back to **...**
    const bi = toggleMarkdownInlineFormat("hello **world**", 8, 13, "*");
    expect(bi).toEqual({ value: "hello ***world***", selectionStart: 9, selectionEnd: 14 });
    const biBack = toggleMarkdownInlineFormat(bi.value, bi.selectionStart, bi.selectionEnd, "*");
    expect(biBack).toEqual({ value: "hello **world**", selectionStart: 8, selectionEnd: 13 });

    // Strikethrough & inline code
    expect(toggleMarkdownInlineFormat("todo", 0, 4, "~~")).toEqual({
      value: "~~todo~~",
      selectionStart: 2,
      selectionEnd: 6,
    });
    expect(toggleMarkdownInlineFormat("code", 0, 4, "`")).toEqual({
      value: "`code`",
      selectionStart: 1,
      selectionEnd: 5,
    });

    // Link insertion: selected text -> [text](url) with url selected
    expect(insertMarkdownLink("see docs", 4, 8)).toEqual({
      value: "see [docs](url)",
      selectionStart: 11,
      selectionEnd: 14,
    });
    // Link insertion: no selection -> [](url) with cursor inside []
    expect(insertMarkdownLink("see ", 4, 4)).toEqual({
      value: "see [](url)",
      selectionStart: 5,
      selectionEnd: 5,
    });
    // Link insertion: selected URL -> [](https://...) with cursor inside []
    expect(insertMarkdownLink("https://example.com", 0, 19)).toEqual({
      value: "[](https://example.com)",
      selectionStart: 1,
      selectionEnd: 1,
    });
  });

  it("handles Ctrl+B, Ctrl+I, Ctrl+Shift+S, Ctrl+E, and Ctrl+K inside MarkdownEditor", () => {
    let current = "hello";
    const renderEditor = () => {
      act(() => {
        root.render(
          <MarkdownEditor
            value={current}
            onChange={(next) => {
              current = next;
              renderEditor();
            }}
          />,
        );
      });
    };

    renderEditor();
    const textarea = container.querySelector("textarea")!;

    // Ctrl+B -> **hello**
    textarea.setSelectionRange(0, 5);
    const ctrlB = new KeyboardEvent("keydown", {
      key: "b",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      textarea.dispatchEvent(ctrlB);
    });
    expect(ctrlB.defaultPrevented).toBe(true);
    expect(current).toBe("**hello**");

    // Ctrl+I -> ***hello***
    const ctrlI = new KeyboardEvent("keydown", {
      key: "i",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      textarea.dispatchEvent(ctrlI);
    });
    expect(ctrlI.defaultPrevented).toBe(true);
    expect(current).toBe("***hello***");

    // Ctrl+Shift+S on fresh text -> ~~hello~~
    current = "hello";
    renderEditor();
    textarea.setSelectionRange(0, 5);
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "S",
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(current).toBe("~~hello~~");

    // Ctrl+E on fresh text -> `hello`
    current = "hello";
    renderEditor();
    textarea.setSelectionRange(0, 5);
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "e",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(current).toBe("`hello`");

    // Ctrl+K on fresh text -> [hello](url) with url selected
    current = "hello";
    renderEditor();
    textarea.setSelectionRange(0, 5);
    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "k",
          ctrlKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(current).toBe("[hello](url)");
    expect(textarea.selectionStart).toBe(8);
    expect(textarea.selectionEnd).toBe(11);
  });

  it("renders optional headerAction & textareaClassName alongside MarkdownHelpPanel", () => {
    let closed = false;
    act(() => {
      root.render(
        <div>
          <MarkdownEditor
            label="本文"
            value=""
            onChange={() => {}}
            headerAction={<button type="button">ショートカット</button>}
            textareaClassName="min-h-[55vh]"
          />
          <MarkdownHelpPanel
            activeTab="shortcuts"
            onSelectTab={() => {}}
            onClose={() => {
              closed = true;
            }}
          />
        </div>,
      );
    });

    const textarea = container.querySelector("textarea")!;
    expect(textarea.className).toContain("min-h-[55vh]");
    expect(container.textContent).toContain("ショートカット");
    expect(container.textContent).toContain("**text**");
    expect(container.textContent).toContain("~~text~~");

    const closeBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="ヘルプを閉じる"]',
    );
    expect(closeBtn).not.toBeNull();
    act(() => {
      closeBtn!.click();
    });
    expect(closed).toBe(true);
  });
});
