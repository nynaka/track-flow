import { describe, expect, it } from "vitest";
import type { KptCommentItem } from "../../src/frontend/src/types/api";
import {
  ACTION_TARGET_ORDER,
  CHECKLIST_PHASE_LABELS,
  CHECKLIST_PHASE_ORDER,
  COMMENT_TAG_ORDER,
  computeRiskSeverity,
  defaultActionTargetsForTag,
  deriveActionTitleFromComment,
  groupKptCommentsByTag,
  toggleOrderedSelection,
} from "../../src/frontend/src/utils/ledger";

describe("ledger utils", () => {
  it("computes risk severity correctly from probability and impact", () => {
    expect(computeRiskSeverity("low", "low")).toMatchObject({ score: 1, label: "軽微" });
    expect(computeRiskSeverity("low", "medium")).toMatchObject({ score: 2, label: "軽微" });
    expect(computeRiskSeverity("medium", "medium")).toMatchObject({ score: 4, label: "注意" });
    expect(computeRiskSeverity("low", "high")).toMatchObject({ score: 3, label: "注意" });
    expect(computeRiskSeverity("high", "medium")).toMatchObject({ score: 6, label: "重大" });
    expect(computeRiskSeverity("high", "high")).toMatchObject({ score: 9, label: "重大" });
  });

  it("toggles comment tags and action targets preserving canonical order", () => {
    const step1 = toggleOrderedSelection([], "knowledge", COMMENT_TAG_ORDER);
    expect(step1).toEqual(["knowledge"]);
    const step2 = toggleOrderedSelection(step1, "keep", COMMENT_TAG_ORDER);
    expect(step2).toEqual(["keep", "knowledge"]);
    const step3 = toggleOrderedSelection(step2, "keep", COMMENT_TAG_ORDER);
    expect(step3).toEqual(["knowledge"]);

    const targets = toggleOrderedSelection(["checklist"], "lesson", ACTION_TARGET_ORDER);
    expect(targets).toEqual(["lesson", "checklist"]);
  });

  it("groups multi-tagged KPT comments into each matching column", () => {
    const items: KptCommentItem[] = [
      {
        comment_type: "task_comment",
        comment_id: 1,
        task_id: 10,
        task_title: "親タスク",
        is_descendant: false,
        work_item_id: null,
        work_item_title: null,
        body: "KeepかつKnowledge",
        tags: ["keep", "knowledge"],
        created_at: "2026-12-04T00:00:00Z",
        updated_at: "2026-12-04T00:00:00Z",
        checked_in_current: false,
        checked_in_descendants: [],
      },
      {
        comment_type: "work_item_comment",
        comment_id: 2,
        task_id: 11,
        task_title: "子タスク",
        is_descendant: true,
        work_item_id: 20,
        work_item_title: "作業A",
        body: "Problem",
        tags: ["problem"],
        created_at: "2026-12-04T01:00:00Z",
        updated_at: "2026-12-04T01:00:00Z",
        checked_in_current: false,
        checked_in_descendants: [],
      },
    ];
    const grouped = groupKptCommentsByTag(items);
    expect(grouped.keep).toHaveLength(1);
    expect(grouped.knowledge).toHaveLength(1);
    expect(grouped.problem).toHaveLength(1);
    expect(grouped.try).toHaveLength(0);
  });

  it("defines all 8 checklist phases in order", () => {
    expect(CHECKLIST_PHASE_ORDER).toHaveLength(8);
    expect(CHECKLIST_PHASE_LABELS.implementation_original).toBe("製造(オリジナル)");
    expect(CHECKLIST_PHASE_LABELS.implementation_ai).toBe("製造(AIで生成)");
    expect(CHECKLIST_PHASE_LABELS.integration_acceptance_test).toBe("総合・受入テスト");
  });

  it("derives clean action titles from markdown comments and default targets", () => {
    expect(deriveActionTitleFromComment("## 冪等性チェックを追加する\n詳細説明")).toBe(
      "冪等性チェックを追加する",
    );
    expect(deriveActionTitleFromComment("- [ ] テスト手順を見直す")).toBe("テスト手順を見直す");
    expect(deriveActionTitleFromComment("   ")).toBe("振り返りアクション");
    expect(defaultActionTargetsForTag("knowledge")).toEqual(["knowledge"]);
    expect(defaultActionTargetsForTag("problem")).toEqual(["lesson"]);
  });
});
