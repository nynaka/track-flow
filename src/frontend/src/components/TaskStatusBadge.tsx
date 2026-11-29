import type { TaskStatus } from "../types/api";
import {
  TASK_STATUSES,
  getTaskStatusBadgeClass,
  getTaskStatusLabel,
} from "../utils/taskStatus";

interface TaskStatusBadgeProps {
  status: TaskStatus;
  className?: string;
}

export function TaskStatusBadge({ status, className = "" }: TaskStatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${getTaskStatusBadgeClass(status)} ${className}`}
    >
      {getTaskStatusLabel(status)}
    </span>
  );
}

interface TaskStatusSelectProps {
  value: TaskStatus;
  onChange: (nextStatus: TaskStatus) => void;
  disabled?: boolean;
  ariaLabel?: string;
  size?: "sm" | "md";
}

export function TaskStatusSelect({
  value,
  onChange,
  disabled = false,
  ariaLabel = "ステータスを変更",
  size = "sm",
}: TaskStatusSelectProps) {
  const sizeClass = size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm";
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as TaskStatus)}
      className={`rounded-lg border font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50 ${getTaskStatusBadgeClass(value)} ${sizeClass}`}
    >
      {TASK_STATUSES.map((status) => (
        <option key={status} value={status} className="bg-white text-slate-900">
          {getTaskStatusLabel(status)}
        </option>
      ))}
    </select>
  );
}
