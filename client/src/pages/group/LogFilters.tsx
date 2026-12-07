import { X } from "lucide-react";
import { todayInManila } from "../../lib/dates";

const control =
  "min-h-10 rounded-full border-2 border-ink-200 bg-white text-sm font-bold text-ink-900 hover:border-brand-200 focus:border-brand-500 focus:outline-none";

/**
 * The quiet filter row over a log (Activity, Your history): what kind of entry, and one day
 * (R-DEC-51). The day is a Manila calendar day, YYYY-MM-DD, or "" for any day.
 */
export function LogFilters<K extends string>({
  options,
  kind,
  onKind,
  day,
  onDay,
}: {
  /** Every kind, "" (all) included. */
  options: { value: K; label: string }[];
  kind: K;
  onKind: (kind: NoInfer<K>) => void;
  day: string;
  onDay: (day: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 text-sm font-semibold text-ink-600">
      <label className="flex items-center gap-2">
        Show
        <select value={kind} onChange={(e) => onKind(e.target.value as K)} className={`${control} pl-4 pr-9`}>
          {options.map((o) => (
            <option key={o.label} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <span className="flex items-center gap-1">
        <label className="flex items-center gap-2">
          On
          <input
            type="date"
            value={day}
            max={todayInManila()}
            onChange={(e) => onDay(e.target.value)}
            className={`${control} px-3 ${day ? "" : "text-ink-500"}`}
          />
        </label>
        {day && (
          <button
            type="button"
            onClick={() => onDay("")}
            className="flex h-10 w-10 items-center justify-center rounded-full text-ink-600 hover:bg-ink-100"
            aria-label="Any date"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </span>
    </div>
  );
}
