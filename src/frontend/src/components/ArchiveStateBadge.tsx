import { Archive, ArchiveRestore, Database } from "lucide-react";
import type { ArchiveState } from "../types/api";
import {
  ARCHIVE_STATES,
  getArchiveStateBadgeClass,
  getArchiveStateLabel,
} from "../utils/archiveState";

interface ArchiveStateBadgeProps {
  state: ArchiveState;
}

export function ArchiveStateBadge({ state }: ArchiveStateBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${getArchiveStateBadgeClass(state)}`}
    >
      {state === "archive" && <Archive className="h-3 w-3" aria-hidden="true" />}
      {state === "deep_archive" && <Database className="h-3 w-3" aria-hidden="true" />}
      {state === "active" && <ArchiveRestore className="h-3 w-3" aria-hidden="true" />}
      {getArchiveStateLabel(state)}
    </span>
  );
}

interface ArchiveStateSelectProps {
  value: ArchiveState;
  onChange: (next: ArchiveState) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function ArchiveStateSelect({
  value,
  onChange,
  disabled = false,
  ariaLabel = "アーカイブ格納先",
}: ArchiveStateSelectProps) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as ArchiveState)}
      className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60 ${getArchiveStateBadgeClass(value)}`}
    >
      {ARCHIVE_STATES.map((s) => (
        <option key={s} value={s} className="bg-white text-slate-900">
          {getArchiveStateLabel(s)}
        </option>
      ))}
    </select>
  );
}
