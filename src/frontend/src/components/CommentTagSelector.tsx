import type { CommentTag } from "../types/api";
import {
  COMMENT_TAG_ACTIVE_BUTTON_CLASSES,
  COMMENT_TAG_BADGE_CLASSES,
  COMMENT_TAG_DESCRIPTIONS,
  COMMENT_TAG_LABELS,
  COMMENT_TAG_ORDER,
  toggleOrderedSelection,
} from "../utils/ledger";

interface CommentTagBadgesProps {
  tags?: CommentTag[];
}

export function CommentTagBadges({ tags }: CommentTagBadgesProps) {
  if (!tags || tags.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span
          key={tag}
          title={`${COMMENT_TAG_LABELS[tag]}: ${COMMENT_TAG_DESCRIPTIONS[tag]}`}
          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold ${COMMENT_TAG_BADGE_CLASSES[tag]}`}
        >
          {COMMENT_TAG_LABELS[tag]}
        </span>
      ))}
    </div>
  );
}

interface CommentTagSelectorProps {
  selected: CommentTag[];
  onChange: (next: CommentTag[]) => void;
  compact?: boolean;
}

export function CommentTagSelector({
  selected,
  onChange,
  compact = false,
}: CommentTagSelectorProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="コメントタグ選択">
      <span className="text-xs font-medium text-slate-500">タグ（複数可）:</span>
      {COMMENT_TAG_ORDER.map((tag) => {
        const active = selected.includes(tag);
        return (
          <button
            key={tag}
            type="button"
            aria-pressed={active}
            title={COMMENT_TAG_DESCRIPTIONS[tag]}
            onClick={() => onChange(toggleOrderedSelection(selected, tag, COMMENT_TAG_ORDER))}
            className={`rounded-md border font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
              compact ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-xs"
            } ${
              active
                ? COMMENT_TAG_ACTIVE_BUTTON_CLASSES[tag]
                : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {COMMENT_TAG_LABELS[tag]}
          </button>
        );
      })}
      {selected.length === 0 && (
        <span className="text-[11px] text-slate-400">（未選択＝タグ無し）</span>
      )}
    </div>
  );
}
