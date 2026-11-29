import type { Priority } from "../types/api";
import { PRIORITIES, getPriorityBadgeClass, getPriorityLabel } from "../utils/priority";

interface PriorityBadgeProps {
  priority: Priority;
  className?: string;
}

export function PriorityBadge({ priority, className = "" }: PriorityBadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${getPriorityBadgeClass(priority)} ${className}`}
    >
      {getPriorityLabel(priority)}
    </span>
  );
}

interface PrioritySelectProps {
  value: Priority;
  onChange: (nextPriority: Priority) => void;
  disabled?: boolean;
  ariaLabel?: string;
  size?: "sm" | "md";
}

export function PrioritySelect({
  value,
  onChange,
  disabled = false,
  ariaLabel = "優先度を変更",
  size = "sm",
}: PrioritySelectProps) {
  const sizeClass = size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm";
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as Priority)}
      className={`rounded-lg border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 ${getPriorityBadgeClass(value)} ${sizeClass}`}
    >
      {PRIORITIES.map((priority) => (
        <option key={priority} value={priority} className="bg-white text-slate-900">
          {getPriorityLabel(priority)}
        </option>
      ))}
    </select>
  );
}
