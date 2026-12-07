import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { api, type HistoryEvent } from "../../api/client";
import { formatDayHeading, todayInManila } from "../../lib/dates";
import { groupKey } from "../../lib/groupQueries";
import { formatPeso } from "../../lib/money";
import { ui } from "../../lib/ui";
import { LogFilters } from "./LogFilters";

type Kind = HistoryEvent["kind"];

const FILTERS: { value: Kind | ""; label: string }[] = [
  { value: "", label: "Everything" },
  { value: "payment", label: "Payments" },
  { value: "debt", label: "Debt" },
  { value: "payout", label: "Payouts" },
  { value: "refund", label: "Refunds" },
];

function debtChange(e: HistoryEvent): string | null {
  if (e.principalDelta == null || e.interestDelta == null) return null;
  const total = e.principalDelta + e.interestDelta;
  const sign = total < 0 ? "−" : "+";
  return `Debt ${sign}${formatPeso(Math.abs(total))}${e.interestDelta !== 0 && e.principalDelta !== 0 ? ` (${formatPeso(Math.abs(e.interestDelta))} interest)` : ""}`;
}

/**
 * §15.3 "My history": everything recorded for the viewer's slot, newest first: reports and their
 * reviews, debt changes, payouts, refunds. Records from before a claim or a hand-over (R-WDR-12) are
 * labeled inherited. Filtered by kind and by one Manila day (R-DEC-51), here in the browser: it's one
 * slot's records, all loaded at once.
 */
export function HistoryPage() {
  const { id = "" } = useParams<{ id: string }>();
  const { data, isPending } = useQuery({ queryKey: [...groupKey(id), "history"], queryFn: () => api.history(id) });
  const [kind, setKind] = useState<Kind | "">("");
  const [day, setDay] = useState("");
  const shown = (data?.events ?? []).filter(
    (e) => (!kind || e.kind === kind) && (!day || todayInManila(new Date(e.at)) === day),
  );
  const days: { heading: string; items: HistoryEvent[] }[] = [];
  for (const event of shown) {
    const heading = formatDayHeading(new Date(event.at));
    const last = days.at(-1);
    if (last?.heading === heading) last.items.push(event);
    else days.push({ heading, items: [event] });
  }
  return (
    <div className="space-y-6">
      <div>
        {/* Reached from Money & records, which the view navigation highlights. */}
        <Link to={`/groups/${id}/money`} className={ui.btnGhost}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Money &amp; records
        </Link>
        {data?.tookOver ? (
          <p className="mt-4 rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-900">
            You took this slot over from {data.tookOver.from} on {new Date(data.tookOver.at).toLocaleDateString()}.
          </p>
        ) : data?.claimedAt && (
          <p className="mt-4 rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-900">
            You claimed this slot on {new Date(data.claimedAt).toLocaleDateString()}.
          </p>
        )}
      </div>
      {/* No filters until there's something to filter. */}
      {(data?.events.length ?? 0) > 0 && <LogFilters options={FILTERS} kind={kind} onKind={setKind} day={day} onDay={setDay} />}
      {isPending ? (
        <div className={`${ui.skeleton} h-48`} aria-busy />
      ) : days.length === 0 ? (
        <p className={ui.emptyState}>
          {(data?.events.length ?? 0) === 0 ? "Nothing recorded yet." : day ? "Nothing on this date." : "Nothing of this kind yet."}
        </p>
      ) : (
        days.map((group) => (
          <section key={group.heading} aria-label={group.heading}>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-500">{group.heading}</h2>
            <ol className="divide-y divide-ink-100 overflow-hidden rounded-3xl border border-ink-200 bg-white">
              {group.items.map((e, i) => (
                <li key={`${e.at}-${i}`} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-ink-900">
                        {e.event}
                        {e.round != null && <span className="font-semibold text-ink-500"> · round {e.round}</span>}
                      </span>
                      {e.status && <span className="block text-xs font-semibold text-ink-600">{e.status}</span>}
                    </span>
                    {e.amount != null && <span className="shrink-0 text-sm font-bold tabular-nums text-ink-900">{formatPeso(e.amount)}</span>}
                  </div>
                  {(debtChange(e) || e.notes || e.inherited) && (
                    <p className="mt-1 text-xs text-ink-500">
                      {[e.inherited && "Inherited", debtChange(e), e.notes].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))
      )}
    </div>
  );
}
