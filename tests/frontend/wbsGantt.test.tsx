import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WbsGantt, type WbsRowItem } from "../../src/frontend/src/components/WbsGantt";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("WbsGantt lightning line", () => {
  let container: HTMLDivElement;
  let root: Root;

  const sampleRows: WbsRowItem[] = [
    {
      id: 1,
      label: "設計",
      plannedStart: "2026-05-01",
      plannedEnd: "2026-05-10",
      actualStart: "2026-05-01",
      actualEnd: null,
      progress: 20,
    },
    {
      id: 2,
      label: "実装",
      plannedStart: "2026-05-01",
      plannedEnd: "2026-05-10",
      actualStart: "2026-05-01",
      actualEnd: null,
      progress: 80,
    },
  ];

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
  });

  it("renders lightning line by default, toggles ON/OFF, and updates when base date changes", () => {
    act(() => {
      root.render(
        <WbsGantt
          rows={sampleRows}
          scale="week"
          onScaleChange={vi.fn()}
          defaultBaseDate="2026-05-05"
        />,
      );
    });

    const svg = container.querySelector('[data-testid="wbs-lightning-line"]');
    expect(svg).not.toBeNull();
    const initialPoints = svg?.querySelector("polyline")?.getAttribute("points");
    expect(initialPoints).toBeTruthy();

    // Change base date -> polyline updates
    const dateInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="イナズマ線基準日"]',
    );
    expect(dateInput).not.toBeNull();
    expect(dateInput?.value).toBe("2026-05-05");

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(dateInput, "2026-05-08");
      dateInput!.dispatchEvent(new Event("input", { bubbles: true }));
      dateInput!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const updatedPoints = container
      .querySelector('[data-testid="wbs-lightning-line"] polyline')
      ?.getAttribute("points");
    expect(updatedPoints).not.toBe(initialPoints);

    // Toggle OFF
    const toggleBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("イナズマ線"),
    );
    expect(toggleBtn).toBeDefined();
    expect(toggleBtn?.getAttribute("aria-pressed")).toBe("true");

    act(() => {
      toggleBtn!.click();
    });

    expect(toggleBtn?.getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector('[data-testid="wbs-lightning-line"]')).toBeNull();
    expect(container.querySelector('input[aria-label="イナズマ線基準日"]')).toBeNull();
  });

  it("shows full-text tooltips, places badges on the second line, and supports resizing the label column", () => {
    window.localStorage.removeItem("track_flow_wbs_label_width");
    const longLabel = "非常に長いWBS項目名で通常の列幅では省略表示されてしまうケースの検証";
    const longSublabel = "親タスク: とても長い親タスク名";

    act(() => {
      root.render(
        <WbsGantt
          rows={[
            {
              id: 10,
              label: longLabel,
              sublabel: longSublabel,
              badgeLabel: "子タスク",
              status: "in_progress",
              priority: "high",
              progress: 40,
              plannedStart: "2026-05-01",
              plannedEnd: "2026-05-10",
              actualStart: null,
              actualEnd: null,
            },
          ]}
          scale="week"
          onScaleChange={vi.fn()}
          defaultBaseDate="2026-05-05"
        />,
      );
    });

    // Tooltip on label, and badges moved off the first line onto the second line
    const labelEl = container.querySelector<HTMLElement>(`[title="${longLabel}"]`);
    expect(labelEl).not.toBeNull();
    expect(labelEl?.textContent).toBe(longLabel);
    expect(labelEl?.parentElement?.textContent).toBe(longLabel);

    const secondLine = labelEl?.parentElement?.nextElementSibling;
    expect(secondLine?.textContent).toContain("子タスク");
    expect(secondLine?.textContent).toContain("進行中");
    expect(secondLine?.textContent).toContain("高");
    expect(secondLine?.textContent).toContain(longSublabel);

    // Resizer handle works via mouse drag, keyboard arrows, and double-click reset
    const separator = container.querySelector<HTMLElement>(
      '[role="separator"][aria-label="項目名列の幅をリサイズ"]',
    );
    expect(separator).not.toBeNull();
    const initialWidth = Number(separator?.getAttribute("aria-valuenow"));
    expect(initialWidth).toBe(280);

    act(() => {
      separator!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 280 }));
      window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 380 }));
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 380 }));
    });

    expect(Number(separator?.getAttribute("aria-valuenow"))).toBe(380);
    expect(window.localStorage.getItem("track_flow_wbs_label_width")).toBe("380");

    act(() => {
      separator!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowLeft" }));
    });
    expect(Number(separator?.getAttribute("aria-valuenow"))).toBe(360);

    act(() => {
      separator!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(Number(separator?.getAttribute("aria-valuenow"))).toBe(280);
  });
});
