import type {
  ActionTarget,
  ChecklistPhase,
  CommentTag,
  KptCommentItem,
  LessonCategory,
  LessonType,
  RetrospectiveFramework,
  RiskLevel,
  RiskStatus,
} from "../types/api";

export const COMMENT_TAG_ORDER: readonly CommentTag[] = ["keep", "problem", "try", "knowledge"];

export const COMMENT_TAG_LABELS: Record<CommentTag, string> = {
  keep: "Keep",
  problem: "Problem",
  try: "Try",
  knowledge: "Knowledge",
};

export const COMMENT_TAG_DESCRIPTIONS: Record<CommentTag, string> = {
  keep: "良かったこと、続けること",
  problem: "問題・課題",
  try: "次に試すこと",
  knowledge: "知見、学んだこと",
};

export const COMMENT_TAG_BADGE_CLASSES: Record<CommentTag, string> = {
  keep: "border-emerald-200 bg-emerald-50 text-emerald-700",
  problem: "border-rose-200 bg-rose-50 text-rose-700",
  try: "border-sky-200 bg-sky-50 text-sky-700",
  knowledge: "border-purple-200 bg-purple-50 text-purple-700",
};

export const COMMENT_TAG_ACTIVE_BUTTON_CLASSES: Record<CommentTag, string> = {
  keep: "border-emerald-500 bg-emerald-600 text-white",
  problem: "border-rose-500 bg-rose-600 text-white",
  try: "border-sky-500 bg-sky-600 text-white",
  knowledge: "border-purple-500 bg-purple-600 text-white",
};

export const COMMENT_TAG_COLUMN_HEADER_CLASSES: Record<CommentTag, string> = {
  keep: "border-t-4 border-t-emerald-500 bg-emerald-50/50",
  problem: "border-t-4 border-t-rose-500 bg-rose-50/50",
  try: "border-t-4 border-t-sky-500 bg-sky-50/50",
  knowledge: "border-t-4 border-t-purple-500 bg-purple-50/50",
};

export const ACTION_TARGET_ORDER: readonly ActionTarget[] = [
  "lesson",
  "risk",
  "checklist",
  "knowledge",
];

export const ACTION_TARGET_LABELS: Record<ActionTarget, string> = {
  lesson: "教訓",
  risk: "リスク管理",
  checklist: "チェックリスト",
  knowledge: "Knowledge（ノート）",
};

export const ACTION_TARGET_BADGE_CLASSES: Record<ActionTarget, string> = {
  lesson: "border-lime-200 bg-lime-50 text-lime-800",
  risk: "border-rose-200 bg-rose-50 text-rose-700",
  checklist: "border-violet-200 bg-violet-50 text-violet-700",
  knowledge: "border-purple-200 bg-purple-50 text-purple-700",
};

export const ACTION_TARGET_ACTIVE_BUTTON_CLASSES: Record<ActionTarget, string> = {
  lesson: "border-lime-600 bg-lime-600 text-white",
  risk: "border-rose-600 bg-rose-600 text-white",
  checklist: "border-violet-600 bg-violet-600 text-white",
  knowledge: "border-purple-600 bg-purple-600 text-white",
};

export const CHECKLIST_PHASE_ORDER: readonly ChecklistPhase[] = [
  "requirements",
  "basic_design",
  "detailed_design",
  "implementation_original",
  "implementation_ai",
  "automated_test",
  "manual_test",
  "integration_acceptance_test",
];

export const CHECKLIST_PHASE_LABELS: Record<ChecklistPhase, string> = {
  requirements: "要件定義",
  basic_design: "基本設計",
  detailed_design: "詳細設計",
  implementation_original: "製造(オリジナル)",
  implementation_ai: "製造(AIで生成)",
  automated_test: "自動テスト",
  manual_test: "手動テスト",
  integration_acceptance_test: "総合・受入テスト",
};

export const CHECKLIST_PHASE_BADGE_CLASSES: Record<ChecklistPhase, string> = {
  requirements: "border-sky-200 bg-sky-50 text-sky-800",
  basic_design: "border-blue-200 bg-blue-50 text-blue-800",
  detailed_design: "border-indigo-200 bg-indigo-50 text-indigo-800",
  implementation_original: "border-emerald-200 bg-emerald-50 text-emerald-800",
  implementation_ai: "border-purple-200 bg-purple-50 text-purple-800",
  automated_test: "border-teal-200 bg-teal-50 text-teal-800",
  manual_test: "border-amber-200 bg-amber-50 text-amber-800",
  integration_acceptance_test: "border-rose-200 bg-rose-50 text-rose-800",
};

export const RETRO_FRAMEWORK_LABELS: Record<RetrospectiveFramework, string> = {
  kpt: "KPT",
  kpta: "KPTA",
  other: "その他",
};

export const RETRO_FRAMEWORK_BADGE_CLASSES: Record<RetrospectiveFramework, string> = {
  kpt: "border-blue-200 bg-blue-50 text-blue-700",
  kpta: "border-indigo-200 bg-indigo-50 text-indigo-700",
  other: "border-slate-200 bg-slate-100 text-slate-700",
};

export const LESSON_TYPE_LABELS: Record<LessonType, string> = {
  failure: "失敗・課題",
  success: "成功・継続",
  improvement: "改善ノウハウ",
};

export const LESSON_TYPE_BADGE_CLASSES: Record<LessonType, string> = {
  failure: "border-rose-200 bg-rose-50 text-rose-700",
  success: "border-emerald-200 bg-emerald-50 text-emerald-700",
  improvement: "border-sky-200 bg-sky-50 text-sky-700",
};

export const LESSON_CATEGORY_LABELS: Record<LessonCategory, string> = {
  process: "プロセス・手順",
  technical: "技術・設計",
  communication: "コミュニケーション",
  estimation: "見積り・計画",
  quality: "品質・テスト",
  general: "全般",
};

export const RISK_LEVEL_LABELS: Record<RiskLevel, string> = {
  low: "低",
  medium: "中",
  high: "高",
};

export const RISK_LEVEL_SCORE: Record<RiskLevel, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

export const RISK_STATUS_LABELS: Record<RiskStatus, string> = {
  open: "監視中",
  mitigating: "対策中",
  occurred: "顕在化",
  closed: "クローズ",
};

export const RISK_STATUS_BADGE_CLASSES: Record<RiskStatus, string> = {
  open: "border-amber-200 bg-amber-50 text-amber-800",
  mitigating: "border-blue-200 bg-blue-50 text-blue-700",
  occurred: "border-rose-300 bg-rose-100 text-rose-800",
  closed: "border-slate-200 bg-slate-100 text-slate-600",
};

export interface RiskSeverity {
  score: number;
  label: string;
  badgeClass: string;
}

export function computeRiskSeverity(probability: RiskLevel, impact: RiskLevel): RiskSeverity {
  const score = RISK_LEVEL_SCORE[probability] * RISK_LEVEL_SCORE[impact];
  if (score >= 6) {
    return {
      score,
      label: "重大",
      badgeClass: "border-rose-300 bg-rose-50 text-rose-700",
    };
  }
  if (score >= 3) {
    return {
      score,
      label: "注意",
      badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    score,
    label: "軽微",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  };
}

export function toggleOrderedSelection<T extends string>(
  current: readonly T[],
  target: T,
  order: readonly T[],
): T[] {
  const set = new Set(current);
  if (set.has(target)) {
    set.delete(target);
  } else {
    set.add(target);
  }
  return order.filter((item) => set.has(item));
}

export function groupKptCommentsByTag(
  comments: readonly KptCommentItem[],
): Record<CommentTag, KptCommentItem[]> {
  const grouped: Record<CommentTag, KptCommentItem[]> = {
    keep: [],
    problem: [],
    try: [],
    knowledge: [],
  };
  for (const comment of comments) {
    for (const tag of comment.tags) {
      grouped[tag].push(comment);
    }
  }
  return grouped;
}

export function deriveActionTitleFromComment(body: string, maxLength = 120): string {
  const lines = body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .trim()
        .replace(/^#+\s*/, "")
        .replace(/^[-*+]\s*(\[[ xX]\]\s*)?/, "")
        .replace(/^>\s*/, "")
        .trim(),
    )
    .filter(Boolean);
  const first = lines[0] ?? "振り返りアクション";
  if (first.length <= maxLength) return first;
  return `${first.slice(0, maxLength - 1)}…`;
}

export function defaultActionTargetsForTag(tag: CommentTag): ActionTarget[] {
  if (tag === "knowledge") return ["knowledge"];
  return ["lesson"];
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
