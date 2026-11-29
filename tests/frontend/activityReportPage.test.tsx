import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { ActivityReportPage } from "../../src/frontend/src/pages/ActivityReportPage";
import type { PeriodReportResponse } from "../../src/frontend/src/types/api";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({ svg: "<svg></svg>" }),
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const SAMPLE_REPORT: PeriodReportResponse = {
  date_from: "2026-11-23",
  date_to: "2026-11-29",
  period_label: "2026年 第48週（2026-11-23 〜 2026-11-29）",
  summary: {
    task_count: 1,
    work_item_count: 1,
    comment_count: 2,
    attachment_count: 2,
  },
  tasks: [
    {
      id: 10,
      parent_id: null,
      title: "週次レポート対象タスク",
      description: "タスクのメモ本文です。",
      status: "in_progress",
      priority: "high",
      ancestors: [],
      match_reasons: ["対象作業あり"],
      comments: [
        {
          id: 1,
          task_id: 10,
          body: "タスクへのコメント本文",
          created_at: "2026-11-25T09:00:00Z",
          updated_at: "2026-11-25T09:00:00Z",
        },
      ],
      attachments: [
        {
          id: 1,
          task_id: 10,
          file_id: 101,
          display_filename: "task_doc.pdf",
          description: "タスク添付資料",
          sha256_hash: "a".repeat(64),
          content_type: "application/pdf",
          file_size: 2048,
          deduplicated: false,
          created_at: "2026-11-25T09:00:00Z",
          updated_at: "2026-11-25T09:00:00Z",
        },
      ],
      work_items: [
        {
          id: 20,
          task_id: 10,
          title: "レポート画面実装",
          description: "作業項目のメモ詳細です。",
          priority: "normal",
          planned_start_date: "2026-11-24",
          planned_end_date: "2026-11-27",
          actual_start_date: "2026-11-24",
          actual_end_date: "2026-11-26",
          sort_order: 0,
          match_reasons: ["実績期間"],
          comments: [
            {
              id: 2,
              work_item_id: 20,
              body: "作業項目へのコメント本文",
              created_at: "2026-11-26T10:00:00Z",
              updated_at: "2026-11-26T10:00:00Z",
            },
          ],
          attachments: [
            {
              id: 2,
              work_item_id: 20,
              file_id: 102,
              display_filename: "screen_capture.png",
              description: "画面キャプチャ",
              sha256_hash: "b".repeat(64),
              content_type: "image/png",
              file_size: 4096,
              deduplicated: false,
              created_at: "2026-11-26T10:00:00Z",
              updated_at: "2026-11-26T10:00:00Z",
            },
          ],
          created_at: "2026-11-24T00:00:00Z",
          updated_at: "2026-11-26T10:00:00Z",
        },
      ],
      created_at: "2026-11-20T00:00:00Z",
      updated_at: "2026-11-26T10:00:00Z",
    },
  ],
};

describe("ActivityReportPage", () => {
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
  });

  it("renders period mode tabs, week date range labels, consolidated task details, and markdown download link", async () => {
    vi.spyOn(api, "getPeriodReport").mockResolvedValue(SAMPLE_REPORT);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <ActivityReportPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    // 3 mode tabs exist
    const tabs = Array.from(container.querySelectorAll('[role="tab"]')).map((el) =>
      el.textContent?.trim(),
    );
    expect(tabs).toEqual(["日付指定", "週指定", "月指定"]);

    // Week select options display both week number and start-end dates
    const weekSelect = container.querySelector<HTMLSelectElement>("#report-week-select");
    expect(weekSelect).not.toBeNull();
    const firstOptionText = weekSelect?.options[0]?.textContent ?? "";
    expect(firstOptionText).toMatch(/第1週（\d{4}-\d{2}-\d{2} 〜 \d{4}-\d{2}-\d{2}）/);

    // Consolidated details are displayed
    const text = container.textContent ?? "";
    expect(text).toContain("週次レポート対象タスク");
    expect(text).toContain("タスクのメモ本文です。");
    expect(text).toContain("タスクへのコメント本文");
    expect(text).toContain("task_doc.pdf");
    expect(text).toContain("タスク添付資料");
    expect(text).toContain("レポート画面実装");
    expect(text).toContain("作業項目のメモ詳細です。");
    expect(text).toContain("作業項目へのコメント本文");
    expect(text).toContain("screen_capture.png");
    expect(text).toContain("画面キャプチャ");

    // Markdown download button exists with proper endpoint URL
    const downloadLink = Array.from(container.querySelectorAll("a")).find((a) =>
      a.textContent?.includes("Markdown ダウンロード"),
    );
    expect(downloadLink).toBeDefined();
    expect(downloadLink?.getAttribute("href")).toContain("/api/v1/reports/period/markdown?");
  });

  it("allows selecting an arbitrary date range in day mode and requests that range", async () => {
    const getReportSpy = vi.spyOn(api, "getPeriodReport").mockResolvedValue(SAMPLE_REPORT);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <ActivityReportPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    // Switch to "日付指定" tab
    const dayTab = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
      (el) => el.textContent?.trim() === "日付指定",
    );
    expect(dayTab).toBeDefined();

    await act(async () => {
      dayTab?.click();
      await Promise.resolve();
    });

    const fromInput = container.querySelector<HTMLInputElement>("#report-date-from");
    const toInput = container.querySelector<HTMLInputElement>("#report-date-to");
    expect(fromInput).not.toBeNull();
    expect(toInput).not.toBeNull();

    const setNativeInputValue = (input: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };

    await act(async () => {
      setNativeInputValue(fromInput!, "2026-11-10");
      await Promise.resolve();
    });

    await act(async () => {
      setNativeInputValue(toInput!, "2026-11-18");
      await Promise.resolve();
    });

    expect(fromInput?.value).toBe("2026-11-10");
    expect(toInput?.value).toBe("2026-11-18");
    expect(container.textContent).toContain("2026-11-10 〜 2026-11-18（9日間）");

    const lastCall = getReportSpy.mock.calls.at(-1)?.[0];
    expect(lastCall?.date_from).toBe("2026-11-10");
    expect(lastCall?.date_to).toBe("2026-11-18");
    expect(lastCall?.period_label).toBe("2026-11-10 〜 2026-11-18（9日間）");

    // Shift forward by 1 period (9 days): 2026-11-19 .. 2026-11-27
    const nextBtn = container.querySelector<HTMLButtonElement>('button[aria-label="次の期間"]');
    expect(nextBtn).not.toBeNull();

    await act(async () => {
      nextBtn?.click();
      await Promise.resolve();
    });

    expect(fromInput?.value).toBe("2026-11-19");
    expect(toInput?.value).toBe("2026-11-27");

    // Setting date_from after date_to auto-adjusts date_to to keep range valid
    await act(async () => {
      setNativeInputValue(fromInput!, "2026-12-01");
      await Promise.resolve();
    });
    expect(fromInput?.value).toBe("2026-12-01");
    expect(toInput?.value).toBe("2026-12-01");
  });
});
