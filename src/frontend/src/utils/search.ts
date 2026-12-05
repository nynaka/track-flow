import type { SearchEntityType } from "../types/api";

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

export interface SearchEntityMeta {
  type: SearchEntityType;
  label: string;
  badgeClass: string;
}

export const SEARCH_ENTITY_META: readonly SearchEntityMeta[] = [
  {
    type: "task",
    label: "タスク概要",
    badgeClass: "border-blue-200 bg-blue-50 text-blue-700",
  },
  {
    type: "work_item",
    label: "作業項目",
    badgeClass: "border-indigo-200 bg-indigo-50 text-indigo-700",
  },
  {
    type: "task_comment",
    label: "タスクコメント",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  {
    type: "work_item_comment",
    label: "作業項目コメント",
    badgeClass: "border-teal-200 bg-teal-50 text-teal-700",
  },
  {
    type: "task_attachment",
    label: "タスク添付説明",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-700",
  },
  {
    type: "work_item_attachment",
    label: "作業添付説明",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-700",
  },
  {
    type: "stored_file",
    label: "保管ファイル説明",
    badgeClass: "border-slate-300 bg-slate-100 text-slate-700",
  },
  {
    type: "note",
    label: "ノート",
    badgeClass: "border-purple-200 bg-purple-50 text-purple-700",
  },
  {
    type: "retrospective",
    label: "振り返り",
    badgeClass: "border-cyan-200 bg-cyan-50 text-cyan-700",
  },
  {
    type: "lesson",
    label: "教訓台帳",
    badgeClass: "border-lime-200 bg-lime-50 text-lime-800",
  },
  {
    type: "risk",
    label: "リスク管理",
    badgeClass: "border-rose-200 bg-rose-50 text-rose-700",
  },
  {
    type: "checklist",
    label: "チェックリスト",
    badgeClass: "border-violet-200 bg-violet-50 text-violet-700",
  },
];

const ENTITY_META_MAP: Record<SearchEntityType, SearchEntityMeta> = Object.fromEntries(
  SEARCH_ENTITY_META.map((m) => [m.type, m]),
) as Record<SearchEntityType, SearchEntityMeta>;

export function getSearchEntityMeta(type: SearchEntityType): SearchEntityMeta {
  return ENTITY_META_MAP[type];
}

export function tokenizeQuery(query: string): string[] {
  const normalized = query.replace(/\u3000/g, " ").trim();
  if (!normalized) return [];
  return normalized.split(/\s+/).filter(Boolean);
}

export function buildSnippet(text: string, tokens: string[], maxLength = 220): string {
  const compact = text.replace(/\r\n/g, "\n").trim();
  if (!compact) return "";
  if (compact.length <= maxLength) return compact;

  const lower = compact.toLowerCase();
  let firstMatch = -1;
  for (const tok of tokens) {
    const idx = lower.indexOf(tok.toLowerCase());
    if (idx !== -1 && (firstMatch === -1 || idx < firstMatch)) {
      firstMatch = idx;
    }
  }

  if (firstMatch === -1 || firstMatch < Math.floor(maxLength / 2)) {
    return `${compact.slice(0, maxLength)}…`;
  }

  const start = Math.max(0, firstMatch - Math.floor(maxLength / 3));
  const end = Math.min(compact.length, start + maxLength);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < compact.length ? "…" : "";
  return `${prefix}${compact.slice(start, end)}${suffix}`;
}

export function splitHighlightSegments(text: string, tokens: string[]): HighlightSegment[] {
  if (!text) return [];
  const validTokens = Array.from(new Set(tokens.filter((t) => t.length > 0)));
  if (validTokens.length === 0) {
    return [{ text, highlighted: false }];
  }

  const escaped = validTokens
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const parts = text.split(regex);

  const segments: HighlightSegment[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!part) continue;
    segments.push({
      text: part,
      highlighted: i % 2 === 1,
    });
  }
  return segments;
}
