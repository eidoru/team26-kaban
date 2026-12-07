import { useState } from "react";
import { ChevronLeft, ChevronRight, Star } from "lucide-react";
import type { GroupDetail, ScheduleRound } from "../../../api/client";
import { daysUntil, formatDueDate, parseDateOnly } from "../../../lib/dates";
import { displayInitials } from "../../../lib/initials";
import { ui } from "../../../lib/ui";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** A month as a number that counts up across years (year × 12 + month), so months compare and step simply. */
const monthIndex = (d: Date) => d.getFullYear() * 12 + d.getMonth();
const dateKey = (y: number, m: number, day: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

/**
 * The round's look on its payout day, in the round card's colors: the open round green (amber on the
 * payout day itself), the viewer's turn in sun, rounds to come outlined and closed ones quiet.
 */
function payoutDayClass(round: ScheduleRound, mine: boolean): string {
  if (round.status === "OPEN") {
    return (daysUntil(round.payoutDate) ?? 1) <= 0 ? "bg-sun-400 text-sun-950" : "bg-brand-700 text-white";
  }
  if (round.status === "CLOSED") return "bg-ink-100 text-ink-500";
  return mine ? "bg-sun-100 text-sun-900" : "bg-white text-brand-800 ring-2 ring-inset ring-brand-300";
}

/**
 * The schedule as a month calendar: every round's payout day with its recipient's initials, the open
 * round's collecting days, the viewer's turn and today. A round with a payout opens it, like the
 * Schedule's rows; the round number and name are in each day's label and tooltip.
 */
export function RoundCalendar({ detail, onOpenPayout }: { detail: GroupDetail; onOpenPayout: (round: number) => void }) {
  const { schedule, slots, viewer, payouts } = detail;
  const rounds = schedule.filter((r) => parseDateOnly(r.payoutDate));
  const byDate = new Map(rounds.map((r) => [r.payoutDate.slice(0, 10), r]));
  const open = rounds.find((r) => r.status === "OPEN") ?? null;
  const first = parseDateOnly(rounds[0]?.periodStart ?? rounds[0]?.payoutDate);
  const last = parseDateOnly(rounds.at(-1)?.payoutDate);

  // Start on the open round's month, or today's within the run, else the nearer end of the run.
  const [month, setMonth] = useState(() => {
    const today = monthIndex(new Date());
    const start = open ? monthIndex(parseDateOnly(open.payoutDate)!) : today;
    return Math.min(Math.max(start, first ? monthIndex(first) : start), last ? monthIndex(last) : start);
  });
  if (!first || !last) return null;

  const year = Math.floor(month / 12);
  const m = month % 12;
  const lead = new Date(year, m, 1).getDay();
  const days = new Date(year, m + 1, 0).getDate();
  // Always six weeks, the most a month can span, so the card keeps one height from month to month. Last
  // month's last days and next month's first days fill the cells around this one's.
  const lastMonthDays = new Date(year, m, 0).getDate();
  const cells: { day: number; outside: boolean }[] = [
    ...Array.from({ length: lead }, (_, i) => ({ day: lastMonthDays - lead + 1 + i, outside: true })),
    ...Array.from({ length: days }, (_, i) => ({ day: i + 1, outside: false })),
  ];
  for (let next = 1; cells.length < 42; next++) cells.push({ day: next, outside: true });
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const title = new Date(year, m, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const todayKey = (() => {
    const t = new Date();
    return dateKey(t.getFullYear(), t.getMonth(), t.getDate());
  })();
  const openStart = open?.periodStart.slice(0, 10);
  const openEnd = open?.payoutDate.slice(0, 10);
  const navClass =
    "flex h-9 w-9 items-center justify-center rounded-full text-ink-600 hover:bg-ink-100 disabled:opacity-30 disabled:hover:bg-transparent";

  return (
    <section aria-labelledby="calendar-heading" className={ui.sectionCard}>
      <h2 id="calendar-heading" className="sr-only">
        Calendar
      </h2>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setMonth(month - 1)}
          disabled={month <= monthIndex(first)}
          className={navClass}
          aria-label="Previous month"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
        </button>
        <p className="font-heading text-base font-semibold text-ink-900" aria-live="polite">
          {title}
        </p>
        <button
          type="button"
          onClick={() => setMonth(month + 1)}
          disabled={month >= monthIndex(last)}
          className={navClass}
          aria-label="Next month"
        >
          <ChevronRight className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <table className="mt-3 w-full table-fixed border-separate border-spacing-y-1 text-center">
        <thead>
          <tr>
            {WEEKDAYS.map((d) => (
              <th key={d} scope="col" className="pb-1 text-xs font-semibold text-ink-400">
                <abbr title={d} className="no-underline">
                  {d[0]}
                </abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {week.map(({ day, outside }, i) => {
                // Last and next month's days: quiet filler, left out for screen readers.
                if (outside)
                  return (
                    <td key={i} aria-hidden>
                      <span className="mx-auto flex h-9 w-9 items-center justify-center text-sm tabular-nums text-ink-300">
                        {day}
                      </span>
                    </td>
                  );
                const key = dateKey(year, m, day);
                const round = byDate.get(key);
                const isToday = key === todayKey;
                // The open round's collecting days, as a band leading up to its payout day.
                const collecting = !!openStart && !!openEnd && key >= openStart && key <= openEnd;
                const band = collecting
                  ? `bg-brand-50 ${key === openStart || i === 0 ? "rounded-l-full" : ""} ${
                      key === openEnd || i === 6 ? "rounded-r-full" : ""
                    }`
                  : "";
                const today = isToday ? "outline outline-2 outline-offset-1 outline-ink-900" : "";
                if (!round) {
                  return (
                    <td key={i} className={band}>
                      <span
                        className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm tabular-nums ${
                          isToday ? "font-bold text-ink-900" : "text-ink-600"
                        } ${today}`}
                      >
                        {day}
                      </span>
                    </td>
                  );
                }
                const mine = round.recipientSlotId === viewer.slotId;
                const who = slots.find((s) => s.id === round.recipientSlotId);
                const name = mine ? "You" : (who?.name ?? "No one yet");
                const label = `Round ${round.number} · ${name} · ${formatDueDate(round.payoutDate)}`;
                const opens = payouts.some((p) => p.round === round.number);
                // The recipient's initials in place of the date, on the round's stage color: who and which
                // stage at a glance, at the plain days' size. The date is in the label and tooltip.
                const pill = `relative mx-auto flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold ${payoutDayClass(
                  round,
                  mine,
                )} ${today}`;
                const content = (
                  <>
                    {displayInitials(who?.name)}
                    {mine && (
                      <Star
                        className="absolute -right-1 -top-1 h-3.5 w-3.5 fill-sun-500 text-sun-500"
                        strokeWidth={2.5}
                        aria-hidden
                      />
                    )}
                  </>
                );
                return (
                  <td key={i} className={band}>
                    {opens ? (
                      <button
                        type="button"
                        onClick={() => onOpenPayout(round.number)}
                        title={label}
                        aria-label={`${label}. Open payout`}
                        className={`${pill} transition-transform hover:scale-105`}
                      >
                        {content}
                      </button>
                    ) : (
                      <span title={label} className={pill}>
                        <span className="sr-only">{label}</span>
                        <span aria-hidden className="contents">
                          {content}
                        </span>
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500" aria-label="Key">
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full bg-brand-700" aria-hidden />
          Payout day
        </li>
        {rounds.some((r) => r.recipientSlotId === viewer.slotId) && (
          <li className="flex items-center gap-1.5">
            <Star className="h-3 w-3 fill-sun-500 text-sun-500" aria-hidden />
            Your turn
          </li>
        )}
        <li className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-full outline outline-2 outline-ink-900" aria-hidden />
          Today
        </li>
      </ul>
    </section>
  );
}
