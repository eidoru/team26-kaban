/**
 * Human-readable calendar date for user-facing text: "Fri, Oct 9", or "Fri, Jan 1, 2027" outside
 * the current year. Due/start dates are stored as UTC midnight, so formatting in UTC keeps the day
 * stable. Mirrors client/src/lib/dates.ts formatDueDate.
 */
export function formatDisplayDate(value: Date | string, now: Date = new Date()): string {
  const date = typeof value === "string" ? parseCalendarDate(value) : value;
  if (!date || Number.isNaN(date.getTime())) return String(value);
  const sameYear = date.getUTCFullYear() === now.getUTCFullYear();
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

function parseCalendarDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

/** Manila is UTC+8 all year (no daylight saving). */
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * The instants one Manila calendar day covers, `start` inclusive and `end` exclusive, for filtering
 * timestamps by "what happened on this date" (R-DEC-51). Null for anything but a real YYYY-MM-DD.
 */
export function manilaDayRange(value: string): { start: Date; end: Date } | null {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? parseCalendarDate(value) : null;
  // Date.UTC rolls Feb 30 over to Mar 2; a real date reads back the same.
  if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  const start = new Date(date.getTime() - MANILA_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60 * 1000) };
}
