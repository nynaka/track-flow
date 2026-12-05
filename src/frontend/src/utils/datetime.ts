const HAS_TIMEZONE_RE = /(?:[zZ]|[+-]\d{2}:?\d{2})$/;

/**
 * Parse an ISO-8601 timestamp returned from the backend.
 * SQLite may return timezone-naive UTC strings (e.g. "2026-12-05T07:27:13");
 * those are explicitly treated as UTC before constructing a Date.
 */
export function parseUtcTimestamp(iso: string): Date {
  const trimmed = iso.trim();
  if (!trimmed) return new Date(Number.NaN);
  const normalized = trimmed.includes(" ") && !trimmed.includes("T")
    ? trimmed.replace(" ", "T")
    : trimmed;
  const withZone = HAS_TIMEZONE_RE.test(normalized) ? normalized : `${normalized}Z`;
  return new Date(withZone);
}

/**
 * Format a backend timestamp in JST (Asia/Tokyo) as "YYYY/MM/DD HH:MM:SS".
 */
export function formatJstDateTime(iso: string): string {
  const d = parseUtcTimestamp(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
