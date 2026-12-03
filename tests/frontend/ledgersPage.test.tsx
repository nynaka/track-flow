import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { LedgersPage } from "../../src/frontend/src/pages/LedgersPage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("LedgersPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.spyOn(api, "listTasks").mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        parent_title: null,
        parent_status: null,
        title: "大規模移行タスク",
        description: "",
        status: "completed",
        priority: "high",
        archive_state: "active",
        planned_start_date: null,
        planned_end_date: null,
        actual_start_date: null,
        actual_end_date: null,
        work_item_count: 2,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-03T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listRetrospectiveTemplates").mockResolvedValue([
      {
        id: 10,
        name: "KPT 標準テンプレート",
        framework: "kpt",
        content: "## Keep\n-\n## Problem\n-\n## Try\n-",
        is_default: true,
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listRetrospectives").mockResolvedValue([
      {
        id: 20,
        task_id: 1,
        task_title: "大規模移行タスク",
        template_id: 10,
        template_name: "KPT 標準テンプレート",
        title: "大規模移行の振り返り",
        framework: "kpt",
        content: "## Keep\n- 事前リハーサルが効いた",
        retrospective_date: "2026-12-03",
        created_at: "2026-12-03T00:00:00Z",
        updated_at: "2026-12-03T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listLessons").mockResolvedValue([
      {
        id: 30,
        task_id: 1,
        task_title: "大規模移行タスク",
        retrospective_id: 20,
        retrospective_title: "大規模移行の振り返り",
        title: "ロールバック手順を事前に確認する",
        category: "process",
        lesson_type: "failure",
        situation: "本番手順に抜けがあった",
        root_cause: "チェックリスト未整備",
        countermeasure: "リリースチェックリストを標準化する",
        created_at: "2026-12-03T00:00:00Z",
        updated_at: "2026-12-03T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listRisks").mockResolvedValue([
      {
        id: 40,
        task_id: 1,
        task_title: "大規模移行タスク",
        title: "外部APIレート制限超過",
        description: "夜間バッチで429エラーの可能性",
        probability: "high",
        impact: "high",
        status: "mitigating",
        mitigation_plan: "スロットリング実装",
        contingency_plan: "バックオフ再試行",
        due_date: "2026-12-20",
        created_at: "2026-12-03T00:00:00Z",
        updated_at: "2026-12-03T00:00:00Z",
      },
    ]);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders all 3 ledger tabs and allows switching between them", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/ledgers"]}>
          <LedgersPage />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("大規模移行の振り返り");

    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const lessonsTab = tabs.find((b) => b.textContent?.includes("教訓台帳"));
    const risksTab = tabs.find((b) => b.textContent?.includes("リスク管理台帳"));
    expect(lessonsTab).toBeTruthy();
    expect(risksTab).toBeTruthy();

    await act(async () => {
      lessonsTab!.click();
    });
    expect(container.textContent).toContain("ロールバック手順を事前に確認する");

    await act(async () => {
      risksTab!.click();
    });
    expect(container.textContent).toContain("外部APIレート制限超過");
  });

  it("promotes a retrospective into the lesson creation form", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/ledgers?tab=retrospectives&id=20"]}>
          <LedgersPage />
        </MemoryRouter>,
      );
    });

    const promoteBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.includes("この振り返りから教訓を登録"),
    );
    expect(promoteBtn).toBeTruthy();

    await act(async () => {
      promoteBtn!.click();
    });

    expect(container.textContent).toContain("新しい教訓を登録");
  });
});
