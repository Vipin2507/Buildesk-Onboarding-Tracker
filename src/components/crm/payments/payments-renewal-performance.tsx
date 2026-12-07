import { Link } from "@tanstack/react-router";
import { useState } from "react";

import {
  formatPaymentsInr,
  type RenewalPerformancePersonView,
  type RenewalPerformanceSideView,
} from "@/components/crm/payments/payments-format";
import { cn } from "@/lib/utils";

export function PaymentsRenewalPerformance({
  currentFyLabel,
  lastFyLabel,
  sales,
  support,
}: {
  currentFyLabel: string;
  lastFyLabel: string;
  sales: RenewalPerformanceSideView;
  support: RenewalPerformanceSideView;
}) {
  return (
    <section className="rounded-2xl border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold">Renewal performance</h3>
          <p className="text-[11px] text-muted-foreground">
            FY {currentFyLabel} against last year FY {lastFyLabel}. Renewed means the account has a
            deal value this year. Lost means it had one last year and does not this year.
          </p>
        </div>
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <Leaderboard title="Sales executives" side={sales} lastFyLabel={lastFyLabel} currentFyLabel={currentFyLabel} />
        <Leaderboard
          title="Support"
          hint="An account with two support managers is listed on both books."
          side={support}
          lastFyLabel={lastFyLabel}
          currentFyLabel={currentFyLabel}
        />
      </div>
    </section>
  );
}

function Leaderboard({
  title,
  hint,
  side,
  lastFyLabel,
  currentFyLabel,
}: {
  title: string;
  hint?: string;
  side: RenewalPerformanceSideView;
  lastFyLabel: string;
  currentFyLabel: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="min-w-0">
      <div className="mb-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <h4 className="text-xs font-semibold">{title}</h4>
          <span className="text-[10px] tabular-nums text-muted-foreground">
            {side.assigned} assigned · {formatRate(side.rate)} · {formatPaymentsInr(side.lastYearSales)} last year
          </span>
        </div>
        {hint ? <p className="text-[10px] text-muted-foreground">{hint}</p> : null}
      </div>
      {side.people.length === 0 ? (
        <p className="text-xs text-muted-foreground">No accounts in this filter.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="py-1 pr-2 font-medium">#</th>
                <th className="py-1 pr-2 font-medium">Person</th>
                <th className="py-1 pr-2 text-right font-medium">Assigned</th>
                <th className="py-1 pr-2 text-right font-medium">Renewed</th>
                <th className="py-1 pr-2 text-right font-medium">Lost</th>
                <th className="py-1 pr-2 text-right font-medium">Rate</th>
                <th className="py-1 text-right font-medium">FY {lastFyLabel}</th>
              </tr>
            </thead>
            <tbody>
              {side.people.map((person, index) => {
                const expanded = open === person.name;
                return (
                  <PersonRows
                    key={person.name}
                    person={person}
                    rank={index + 1}
                    expanded={expanded}
                    lastFyLabel={lastFyLabel}
                    currentFyLabel={currentFyLabel}
                    onToggle={() => setOpen(expanded ? null : person.name)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PersonRows({
  person,
  rank,
  expanded,
  lastFyLabel,
  currentFyLabel,
  onToggle,
}: {
  person: RenewalPerformancePersonView;
  rank: number;
  expanded: boolean;
  lastFyLabel: string;
  currentFyLabel: string;
  onToggle: () => void;
}) {
  const hasBook = person.renewed + person.lost > 0;
  return (
    <>
      <tr className="border-b border-border/60">
        <td className="py-1.5 pr-2 tabular-nums text-muted-foreground">{rank}</td>
        <td className="py-1.5 pr-2">
          <button type="button" className="max-w-[11rem] truncate text-left font-medium hover:underline" onClick={onToggle}>
            {person.name}
          </button>
        </td>
        <td className="py-1.5 pr-2 text-right tabular-nums">{person.assigned}</td>
        <td className="py-1.5 pr-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">{person.renewed}</td>
        <td className="py-1.5 pr-2 text-right tabular-nums text-rose-700 dark:text-rose-400">{person.lost}</td>
        <td className={cn("py-1.5 pr-2 text-right font-medium tabular-nums", rateTone(person.rate))}>
          {formatRate(person.rate)}
        </td>
        <td className="py-1.5 text-right tabular-nums">{hasBook ? formatPaymentsInr(person.lastYearSales) : "—"}</td>
      </tr>
      {expanded ? (
        <tr className="border-b border-border/60 bg-muted/30">
          <td colSpan={7} className="px-1 py-2">
            <div className="grid gap-3 sm:grid-cols-2">
              <AccountColumn
                title={`Renewed in FY ${currentFyLabel}`}
                empty="None renewed from last year’s book."
                rows={person.renewedAccounts}
                valueLabel={lastFyLabel}
                showThisYear
              />
              <AccountColumn
                title="Not renewed"
                empty="Nothing from last year’s book was lost."
                rows={person.lostAccounts}
                valueLabel={lastFyLabel}
              />
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

function AccountColumn({
  title,
  empty,
  rows,
  valueLabel,
  showThisYear = false,
}: {
  title: string;
  empty: string;
  rows: RenewalPerformancePersonView["renewedAccounts"];
  valueLabel: string;
  showThisYear?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {title} · {rows.length}
      </div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">{empty}</p>
      ) : (
        <ul className="max-h-40 space-y-1 overflow-y-auto pr-1">
          {rows.map((row) => (
            <li key={row.id} className="flex items-baseline justify-between gap-2 text-[11px]">
              <Link
                to="/crm/accounts/$accountId"
                params={{ accountId: row.id }}
                className="min-w-0 truncate hover:underline"
              >
                {row.name}
              </Link>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {formatPaymentsInr(row.lastYearValue)}
                {showThisYear ? ` → ${formatPaymentsInr(row.thisYearValue)}` : ""}
                <span className="sr-only"> FY {valueLabel}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function formatRate(rate: number | null) {
  if (rate == null) return "—";
  return Number.isInteger(rate) ? `${rate}%` : `${rate.toFixed(1)}%`;
}

function rateTone(rate: number | null) {
  if (rate == null) return "text-muted-foreground";
  if (rate >= 80) return "text-emerald-700 dark:text-emerald-400";
  if (rate >= 50) return "text-amber-700 dark:text-amber-400";
  return "text-rose-700 dark:text-rose-400";
}
