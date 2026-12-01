const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH_RE = /^(\d{4})-(\d{2})$/;

const SHORT_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

const MONTH_YEAR_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * Formats a stored custom project release date for display while preserving
 * arbitrary freeform strings (e.g. "2018", "Fall 2018").
 */
export function formatReleaseDate(value?: string | null): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed) return "";

  const fullMatch = ISO_DATE_RE.exec(trimmed);
  if (fullMatch) {
    const year = Number(fullMatch[1]);
    const month = Number(fullMatch[2]);
    const day = Number(fullMatch[3]);
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      d.getUTCFullYear() === year &&
      d.getUTCMonth() === month - 1 &&
      d.getUTCDate() === day
    ) {
      return SHORT_DATE_FMT.format(d);
    }
    return trimmed;
  }

  const monthMatch = ISO_MONTH_RE.exec(trimmed);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const month = Number(monthMatch[2]);
    if (month >= 1 && month <= 12) {
      const d = new Date(Date.UTC(year, month - 1, 1));
      return MONTH_YEAR_FMT.format(d);
    }
  }

  return trimmed;
}

/**
 * Returns YYYY-MM-DD when the value is an ISO calendar date so a native date
 * picker stays synced; otherwise returns empty string.
 */
export function toDateInputValue(value?: string | null): string {
  const trimmed = (value ?? "").trim();
  return ISO_DATE_RE.test(trimmed) ? trimmed : "";
}
