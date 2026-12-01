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
});
