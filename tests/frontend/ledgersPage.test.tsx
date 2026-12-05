import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { LedgersPage } from "../../src/frontend/src/pages/LedgersPage";
import { NotesPage } from "../../src/frontend/src/pages/NotesPage";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("LedgersPage (KPTA Kanban, Action Candidates, Checklists)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.restoreAllMocks();
    vi.spyOn(api, "listTasks").mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        parent_title: null,
        parent_status: null,
        title: "決済基盤刷新",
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
    vi.spyOn(api, "listRetrospectives").mockResolvedValue([
      {
        id: 100,
        task_id: 1,
        task_title: "決済基盤刷新",
        title: "決済基盤刷新の振り返り",
        framework: "kpta",
        content: "",
        retrospective_date: "2026-12-04",
        actions_count: 1,
        created_at: "2026-12-04T00:00:00Z",
        updated_at: "2026-12-04T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "getTaskRetrospectiveBoard").mockResolvedValue({
      task_id: 1,
      task_title: "決済基盤刷新",
      retrospective: {
        id: 100,
        task_id: 1,
        task_title: "決済基盤刷新",
        title: "決済基盤刷新の振り返り",
        framework: "kpta",
        content: "",
        retrospective_date: "2026-12-04",
        actions_count: 1,
        created_at: "2026-12-04T00:00:00Z",
        updated_at: "2026-12-04T00:00:00Z",
      },
      kpt_comments: [
        {
          comment_type: "task_comment",
          comment_id: 11,
          task_id: 1,
          task_title: "決済基盤刷新",
          is_descendant: false,
          work_item_id: null,
          work_item_title: null,
          body: "設計レビューが有効だった",
          tags: ["keep"],
          created_at: "2026-12-02T00:00:00Z",
          updated_at: "2026-12-02T00:00:00Z",
          checked_in_current: false,
          checked_in_descendants: [],
        },
        {
          comment_type: "task_comment",
          comment_id: 13,
          task_id: 1,
          task_title: "決済基盤刷新",
          is_descendant: false,
          work_item_id: null,
          work_item_title: null,
          body: "処理済みのKeep項目",
          tags: ["keep"],
          created_at: "2026-12-02T01:00:00Z",
          updated_at: "2026-12-02T01:00:00Z",
          checked_in_current: true,
          checked_in_descendants: [],
        },
        {
          comment_type: "work_item_comment",
          comment_id: 12,
          task_id: 2,
          task_title: "子タスクAPI実装",
          is_descendant: true,
          work_item_id: 30,
          work_item_title: "リトライ実装",
          body: "冪等キー漏れがあった",
          tags: ["problem"],
          created_at: "2026-12-03T00:00:00Z",
          updated_at: "2026-12-03T00:00:00Z",
          checked_in_current: false,
          checked_in_descendants: [
            {
              retrospective_id: 101,
              task_id: 2,
              task_title: "子タスクAPI実装",
            },
          ],
        },
        {
          comment_type: "task_comment",
          comment_id: 14,
          task_id: 1,
          task_title: "決済基盤刷新",
          is_descendant: false,
          work_item_id: null,
          work_item_title: null,
          body: "Redis冪等キーのTTL設計パターン",
          tags: ["knowledge"],
          created_at: "2026-12-03T02:00:00Z",
          updated_at: "2026-12-03T02:00:00Z",
          checked_in_current: false,
          checked_in_descendants: [],
        },
      ],
      actions: [
        {
          id: 500,
          retrospective_id: 100,
          retrospective_title: "決済基盤刷新の振り返り",
          task_id: 1,
          task_title: "決済基盤刷新",
          title: "詳細設計で冪等性チェックを必須化する",
          description: "リトライ時の二重実行防止を確認する",
          targets: ["lesson", "checklist"],
          lesson_registered: false,
          risk_registered: false,
          checklist_registered: false,
          note_reflected: false,
          is_completed: false,
          lesson_id: null,
          risk_id: null,
          checklist_item_id: null,
          created_at: "2026-12-04T00:00:00Z",
          updated_at: "2026-12-04T00:00:00Z",
        },
        {
          id: 501,
          retrospective_id: 100,
          retrospective_title: "決済基盤刷新の振り返り",
          task_id: 1,
          task_title: "決済基盤刷新",
          title: "処理済みのAction項目",
          description: "完了済み",
          targets: ["lesson"],
          lesson_registered: true,
          risk_registered: false,
          checklist_registered: false,
          note_reflected: false,
          is_completed: true,
          lesson_id: 200,
          risk_id: null,
          checklist_item_id: null,
          created_at: "2026-12-04T00:00:00Z",
          updated_at: "2026-12-04T00:00:00Z",
        },
      ],
    });
    vi.spyOn(api, "listLessons").mockResolvedValue([
      {
        id: 200,
        task_id: 1,
        task_title: "決済基盤刷新",
        retrospective_id: 100,
        retrospective_title: "決済基盤刷新の振り返り",
        title: "外部仕様変更は早期に検証する",
        category: "process",
        lesson_type: "failure",
        situation: "結合テストで仕様差異発覚",
        root_cause: "事前モック確認不足",
        countermeasure: "詳細設計時に検証環境へ疎通する",
        created_at: "2026-12-03T00:00:00Z",
        updated_at: "2026-12-03T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listRisks").mockResolvedValue([
      {
        id: 300,
        task_id: 1,
        task_title: "決済基盤刷新",
        title: "決済APIレート制限超過リスク",
        description: "ピーク時に429発生の恐れ",
        probability: "high",
        impact: "high",
        status: "mitigating",
        mitigation_plan: "キュー制御を導入",
        contingency_plan: "指数バックオフリトライ",
        due_date: "2026-12-20",
        created_at: "2026-12-03T00:00:00Z",
        updated_at: "2026-12-03T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listChecklistItems").mockResolvedValue([
      {
        id: 400,
        phase: "implementation_ai",
        title: "AI生成コードの境界値・エラー処理を確認する",
        description: "生成コードの例外握りつぶしがないか確認",
        task_id: 1,
        task_title: "決済基盤刷新",
        retrospective_id: 100,
        retrospective_title: "決済基盤刷新の振り返り",
        sort_order: 0,
        created_at: "2026-12-04T00:00:00Z",
        updated_at: "2026-12-04T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listActionCandidates").mockImplementation(async ({ target }) => {
      if (target === "lesson" || target === "checklist") {
        return [
          {
            id: 500,
            retrospective_id: 100,
            retrospective_title: "決済基盤刷新の振り返り",
            task_id: 1,
            task_title: "決済基盤刷新",
            title: "詳細設計で冪等性チェックを必須化する",
            description: "リトライ時の二重実行防止を確認する",
            targets: ["lesson", "checklist"],
            lesson_registered: false,
            risk_registered: false,
            checklist_registered: false,
            note_reflected: false,
            lesson_id: null,
            risk_id: null,
            checklist_item_id: null,
            created_at: "2026-12-04T00:00:00Z",
            updated_at: "2026-12-04T00:00:00Z",
          },
        ];
      }
      return [];
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders KPTA kanban board with child-checked indicator and all 4 ledger tabs", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/ledgers"]}>
          <LedgersPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    // Default board tab is KPT (Keep / Problem / Try)
    expect(container.textContent).toContain("設計レビューが有効だった");
    expect(container.textContent).toContain("冪等キー漏れがあった");
    expect(container.textContent).toContain("子タスクで処理済み: 子タスクAPI実装");
    expect(container.querySelector('[aria-label="Keep カラム"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Problem カラム"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Try カラム"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Knowledge カラム"]')).toBeNull();
    expect(container.querySelector('[aria-label="Action カラム"]')).toBeNull();

    // Switch to Knowledge board tab
    const boardTablist = container.querySelector('[aria-label="振り返りボード表示切替"]');
    expect(boardTablist).toBeTruthy();
    const boardTabs = Array.from(
      boardTablist!.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    );
    const knowledgeBoardTab = boardTabs.find((b) => b.textContent?.includes("Knowledge"));
    const actionBoardTab = boardTabs.find((b) => b.textContent?.includes("Action"));
    expect(knowledgeBoardTab).toBeTruthy();
    expect(actionBoardTab).toBeTruthy();

    await act(async () => {
      knowledgeBoardTab!.click();
    });
    await flush();
    expect(container.querySelector('[aria-label="Knowledge カラム"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Keep カラム"]')).toBeNull();
    expect(container.textContent).toContain("Redis冪等キーのTTL設計パターン");

    // Switch to Action board tab
    await act(async () => {
      actionBoardTab!.click();
    });
    await flush();
    expect(container.querySelector('[aria-label="Action カラム"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Knowledge カラム"]')).toBeNull();
    expect(container.textContent).toContain("詳細設計で冪等性チェックを必須化する");

    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const lessonsTab = tabs.find((b) => b.textContent?.includes("教訓台帳"));
    const risksTab = tabs.find((b) => b.textContent?.includes("リスク管理台帳"));
    const checklistsTab = tabs.find((b) => b.textContent?.includes("チェックリスト"));

    expect(lessonsTab).toBeTruthy();
    expect(risksTab).toBeTruthy();
    expect(checklistsTab).toBeTruthy();

    await act(async () => {
      lessonsTab!.click();
    });
    await flush();
    expect(container.textContent).toContain("外部仕様変更は早期に検証する");
    expect(container.textContent).toContain("教訓に登録");

    await act(async () => {
      risksTab!.click();
    });
    await flush();
    expect(container.textContent).toContain("決済APIレート制限超過リスク");

    await act(async () => {
      checklistsTab!.click();
    });
    await flush();
    expect(container.textContent).toContain("AI生成コードの境界値・エラー処理を確認する");
    expect(container.textContent).toContain("製造(AIで生成)");
    expect(container.textContent).toContain("総合・受入テスト");
  });

  it("opens prefilled lesson form from action candidate", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/ledgers?tab=lessons"]}>
          <LedgersPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    const registerBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.includes("教訓に登録"),
    );
    expect(registerBtn).toBeTruthy();

    await act(async () => {
      registerBtn!.click();
    });
    await flush();

    expect(container.textContent).toContain("振り返り Action 候補から登録");
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>("input[type='text']"));
    expect(inputs.some((i) => i.value === "詳細設計で冪等性チェックを必須化する")).toBe(true);
  });

  it("shows unprocessed items by default and switches per column independently", async () => {
    const updateFlagSpy = vi.spyOn(api, "updateRetrospectiveActionFlags").mockResolvedValue({
      id: 500,
      retrospective_id: 100,
      retrospective_title: "決済基盤刷新の振り返り",
      task_id: 1,
      task_title: "決済基盤刷新",
      title: "詳細設計で冪等性チェックを必須化する",
      description: "リトライ時の二重実行防止を確認する",
      targets: ["lesson", "checklist"],
      lesson_registered: false,
      risk_registered: false,
      checklist_registered: false,
      note_reflected: false,
      is_completed: true,
      lesson_id: null,
      risk_id: null,
      checklist_item_id: null,
      created_at: "2026-12-04T00:00:00Z",
      updated_at: "2026-12-04T00:00:00Z",
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/ledgers"]}>
          <LedgersPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    // Default (KPT tab): unprocessed items are shown; processed items are hidden
    expect(container.textContent).toContain("設計レビューが有効だった");
    expect(container.textContent).not.toContain("処理済みのKeep項目");

    // Switch Keep column only to processed
    const keepSwitcher = container.querySelector('[aria-label="Keep 表示切替"]');
    const keepProcessedBtn = Array.from(
      keepSwitcher?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    ).find((b) => b.textContent?.includes("処理済み"));
    expect(keepProcessedBtn).toBeTruthy();

    await act(async () => {
      keepProcessedBtn!.click();
    });
    await flush();

    expect(container.textContent).toContain("処理済みのKeep項目");
    expect(container.textContent).not.toContain("設計レビューが有効だった");

    // Switch to Action board tab -> Action column remains on unprocessed
    const boardTablist = container.querySelector('[aria-label="振り返りボード表示切替"]');
    const actionBoardTab = Array.from(
      boardTablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
    ).find((b) => b.textContent?.includes("Action"));
    expect(actionBoardTab).toBeTruthy();
    await act(async () => {
      actionBoardTab!.click();
    });
    await flush();

    expect(container.textContent).toContain("詳細設計で冪等性チェックを必須化する");
    expect(container.textContent).not.toContain("処理済みのAction項目");

    // Check Action item checkbox -> updates is_completed
    const actionCheckbox = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="Action項目を処理済みにする"]',
    );
    expect(actionCheckbox).toBeTruthy();
    await act(async () => {
      actionCheckbox!.click();
    });
    await flush();
    expect(updateFlagSpy).toHaveBeenCalledWith(500, { is_completed: true });

    // Switch Action column to processed
    const actionSwitcher = container.querySelector('[aria-label="Action 表示切替"]');
    const actionProcessedBtn = Array.from(
      actionSwitcher?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    ).find((b) => b.textContent?.includes("処理済み"));
    expect(actionProcessedBtn).toBeTruthy();
    await act(async () => {
      actionProcessedBtn!.click();
    });
    await flush();
    expect(container.textContent).toContain("処理済みのAction項目");
  });

  it("copies a KPT comment directly into Action with chosen targets and marks comment processed", async () => {
    const createActionSpy = vi.spyOn(api, "createRetrospectiveAction").mockResolvedValue({
      id: 600,
      retrospective_id: 100,
      retrospective_title: "決済基盤刷新の振り返り",
      task_id: 1,
      task_title: "決済基盤刷新",
      title: "設計レビューが有効だった",
      description: "設計レビューが有効だった",
      targets: ["lesson", "checklist"],
      lesson_registered: false,
      risk_registered: false,
      checklist_registered: false,
      note_reflected: false,
      is_completed: false,
      lesson_id: null,
      risk_id: null,
      checklist_item_id: null,
      created_at: "2026-12-04T00:00:00Z",
      updated_at: "2026-12-04T00:00:00Z",
    });
    const toggleCheckSpy = vi.spyOn(api, "toggleRetrospectiveCommentCheck").mockResolvedValue({
      retrospective_id: 100,
      comment_type: "task_comment",
      comment_id: 11,
      checked: true,
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/ledgers"]}>
          <LedgersPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    // Click "Actionへコピー" on Keep card
    const keepCol = container.querySelector('[aria-label="Keep カラム"]');
    const copyTrigger = Array.from(keepCol?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
      (b) => b.textContent?.includes("Actionへコピー"),
    );
    expect(copyTrigger).toBeTruthy();

    await act(async () => {
      copyTrigger!.click();
    });
    await flush();

    // Select "チェックリスト" in addition to default "教訓"
    const copyPanel = container.querySelector('[aria-label="Actionコピー先選択"]');
    expect(copyPanel).toBeTruthy();
    const checklistBtn = Array.from(
      copyPanel!.querySelectorAll<HTMLButtonElement>("button"),
    ).find((b) => b.textContent === "チェックリスト");
    expect(checklistBtn).toBeTruthy();
    await act(async () => {
      checklistBtn!.click();
    });
    await flush();

    // Click "そのままコピー"
    const submitCopyBtn = Array.from(
      copyPanel!.querySelectorAll<HTMLButtonElement>("button"),
    ).find((b) => b.textContent?.includes("そのままコピー"));
    expect(submitCopyBtn).toBeTruthy();
    await act(async () => {
      submitCopyBtn!.click();
    });
    await flush();
    await flush();

    expect(createActionSpy).toHaveBeenCalledWith(100, {
      title: "設計レビューが有効だった",
      description: "設計レビューが有効だった",
      targets: ["lesson", "checklist"],
    });
    expect(toggleCheckSpy).toHaveBeenCalledWith(100, {
      comment_type: "task_comment",
      comment_id: 11,
      checked: true,
    });
  });

  it("switches to Action tab with prefilled form when clicking 編集してコピー from KPT", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/ledgers"]}>
          <LedgersPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    const keepCol = container.querySelector('[aria-label="Keep カラム"]');
    const copyTrigger = Array.from(keepCol?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
      (b) => b.textContent?.includes("Actionへコピー"),
    );
    expect(copyTrigger).toBeTruthy();

    await act(async () => {
      copyTrigger!.click();
    });
    await flush();

    const copyPanel = container.querySelector('[aria-label="Actionコピー先選択"]');
    const editCopyBtn = Array.from(
      copyPanel?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    ).find((b) => b.textContent?.includes("編集してコピー"));
    expect(editCopyBtn).toBeTruthy();

    await act(async () => {
      editCopyBtn!.click();
    });
    await flush();

    // Automatically switched to Action tab with form prefilled
    expect(container.querySelector('[aria-label="Action カラム"]')).toBeTruthy();
    expect(container.querySelector('[aria-label="Keep カラム"]')).toBeNull();
    expect(container.textContent).toContain("新規 Action 登録");
    const inputs = Array.from(container.querySelectorAll<HTMLInputElement>("input[type='text']"));
    expect(inputs.some((i) => i.value === "設計レビューが有効だった")).toBe(true);
  });
});

describe("NotesPage Knowledge Action candidates", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.restoreAllMocks();
    vi.spyOn(api, "getNoteTree").mockResolvedValue({ folders: [], notes: [] });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("displays unreflected Knowledge actions and hides them after marking reflected", async () => {
    const listCandSpy = vi
      .spyOn(api, "listActionCandidates")
      .mockResolvedValueOnce([
        {
          id: 901,
          retrospective_id: 100,
          retrospective_title: "決済基盤刷新の振り返り",
          task_id: 1,
          task_title: "決済基盤刷新",
          title: "Idempotency-Key 設計パターン",
          description: "Redis での冪等キー管理",
          targets: ["knowledge"],
          lesson_registered: false,
          risk_registered: false,
          checklist_registered: false,
          note_reflected: false,
          lesson_id: null,
          risk_id: null,
          checklist_item_id: null,
          created_at: "2026-12-04T00:00:00Z",
          updated_at: "2026-12-04T00:00:00Z",
        },
      ])
      .mockResolvedValueOnce([]);

    const updateFlagSpy = vi.spyOn(api, "updateRetrospectiveActionFlags").mockResolvedValue({
      id: 901,
      retrospective_id: 100,
      retrospective_title: "決済基盤刷新の振り返り",
      task_id: 1,
      task_title: "決済基盤刷新",
      title: "Idempotency-Key 設計パターン",
      description: "Redis での冪等キー管理",
      targets: ["knowledge"],
      lesson_registered: false,
      risk_registered: false,
      checklist_registered: false,
      note_reflected: true,
      lesson_id: null,
      risk_id: null,
      checklist_item_id: null,
      created_at: "2026-12-04T00:00:00Z",
      updated_at: "2026-12-04T00:00:00Z",
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/notes"]}>
          <NotesPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    expect(container.textContent).toContain("Idempotency-Key 設計パターン");
    const reflectBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.includes("反映済みにする"),
    );
    expect(reflectBtn).toBeTruthy();

    await act(async () => {
      reflectBtn!.click();
    });
    await flush();
    await flush();

    expect(updateFlagSpy).toHaveBeenCalledWith(901, { note_reflected: true });
    expect(container.querySelector('[aria-label="ノート登録候補"]')).toBeNull();
    expect(listCandSpy).toHaveBeenCalledTimes(2);
  });
});
