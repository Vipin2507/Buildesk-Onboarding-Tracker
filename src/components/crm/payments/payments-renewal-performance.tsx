import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";

import {
  formatPaymentsInr,
  type RenewalPerformanceBookView,
  type RenewalPerformancePersonView,
  type RenewalPerformanceSideView,
} from "@/components/crm/payments/payments-format";
import { cn } from "@/lib/utils";

export function PaymentsRenewalPerformance({
  currentFy,
  books,
}: {
  currentFy: number;
  books: RenewalPerformanceBookView[];
}) {
  const [bookDate, setBookDate] = useState(() => fyStartDate(currentFy - 1));
  const [renewedDate, setRenewedDate] = useState(() => fyStartDate(currentFy));
  const bookFy = fyStartYearFromYmd(bookDate) ?? currentFy - 1;
  const pickedRenewedFy = fyStartYearFromYmd(renewedDate) ?? currentFy;
  const renewedFy = pickedRenewedFy > bookFy ? pickedRenewedFy : bookFy + 1;
  const sales = useMemo(() => buildSide(books, bookFy, renewedFy, "sales"), [books, bookFy, renewedFy]);
  const support = useMemo(
    () => buildSide(books, bookFy, renewedFy, "support"),
    [books, bookFy, renewedFy],
  );
  const bookLabel = fyLabel(bookFy);
  const renewedLabel = fyLabel(renewedFy);

  return (
    <section className="rounded-2xl border bg-card p-3">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold">Renewal performance</h3>
          <p className="text-[11px] text-muted-foreground">
            A deal in FY {bookLabel} ({fyDateSpan(bookFy)}) that also has a deal in FY {renewedLabel}{" "}
            ({fyDateSpan(renewedFy)}) counts as renewed. A deal only in FY {bookLabel} counts as lost.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <DateFilter
            label="Had a deal on"
            value={bookDate}
            onChange={(value) => {
              setBookDate(value);
              const nextBook = fyStartYearFromYmd(value);
              const nextRenewed = fyStartYearFromYmd(renewedDate);
              if (nextBook != null && nextRenewed != null && nextRenewed <= nextBook) {
                setRenewedDate(fyStartDate(nextBook + 1));
              }
            }}
            caption={`FY ${bookLabel} · ${fyDateSpan(bookFy)}`}
          />
          <DateFilter
            label="Renewed on"
            value={renewedFy === pickedRenewedFy ? renewedDate : fyStartDate(renewedFy)}
            onChange={(value) => {
              const next = fyStartYearFromYmd(value);
              if (next != null && next <= bookFy) {
                setRenewedDate(fyStartDate(bookFy + 1));
                return;
              }
              setRenewedDate(value);
            }}
            caption={`FY ${renewedLabel} · ${fyDateSpan(renewedFy)}`}
          />
        </div>
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <Leaderboard title="Sales executives" side={sales} lastFyLabel={bookLabel} currentFyLabel={renewedLabel} />
        <Leaderboard
          title="Support"
          hint="An account with two support managers is listed on both books."
          side={support}
          lastFyLabel={bookLabel}
          currentFyLabel={renewedLabel}
        />
      </div>
    </section>
  );
}

function DateFilter({
  label,
  value,
  caption,
  onChange,
}: {
  label: string;
  value: string;
  caption: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-[10px] font-medium text-muted-foreground">
      {label}
      <input
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-0.5 block h-7 rounded-md border border-input bg-card px-2 text-xs text-foreground"
      />
      <span className="mt-0.5 block font-normal">{caption}</span>
    </label>
  );
}

function fyStartDate(startYear: number) {
  return `${startYear}-04-01`;
}

function fyLabel(startYear: number) {
  const start = String(startYear % 100).padStart(2, "0");
  const end = String((startYear + 1) % 100).padStart(2, "0");
  return `${start}-${end}`;
}

function fyDateSpan(startYear: number) {
  return `1 Apr ${startYear} – 31 Mar ${startYear + 1}`;
}

function fyStartYearFromYmd(ymd: string) {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(ymd);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!year || month < 1 || month > 12) return null;
  return month >= 4 ? year : year - 1;
}

function dealInYear(book: RenewalPerformanceBookView, fy: number) {
  const year = book.years.find((item) => item.fyStartYear === fy && item.dealValue > 0.01);
  return year?.dealValue ?? 0;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function renewalRate(renewed: number, lost: number) {
  const eligible = renewed + lost;
  if (eligible <= 0) return null;
  return Math.round((renewed / eligible) * 1000) / 10;
}

function buildSide(
  books: RenewalPerformanceBookView[],
  bookFy: number,
  renewedFy: number,
  kind: "sales" | "support",
): RenewalPerformanceSideView {
  const people = new Map<string, RenewalPerformancePersonView>();
  let renewed = 0;
  let lost = 0;
  let lastYearSales = 0;
  let renewedSales = 0;
  let lostSales = 0;

  function person(name: string) {
    const existing = people.get(name);
    if (existing) return existing;
    const created: RenewalPerformancePersonView = {
      name,
      assigned: 0,
      renewed: 0,
      lost: 0,
      rate: null,
      lastYearSales: 0,
      renewedSales: 0,
      lostSales: 0,
      renewedAccounts: [],
      lostAccounts: [],
    };
    people.set(name, created);
    return created;
  }

  for (const book of books) {
    const lastYearValue = book.yearsKnown ? dealInYear(book, bookFy) : 0;
    const thisYearValue = dealInYear(book, renewedFy);
    const eligible = lastYearValue > 0;
    const didRenew = eligible && thisYearValue > 0;
    const didLose = eligible && !didRenew;
    if (didRenew) {
      renewed += 1;
      lastYearSales += lastYearValue;
      renewedSales += thisYearValue;
    } else if (didLose) {
      lost += 1;
      lastYearSales += lastYearValue;
      lostSales += lastYearValue;
    }
    const names = kind === "sales" ? [book.salesManager || "Unassigned"] : book.support;
    for (const name of names) {
      const target = person(name);
      target.assigned += 1;
      if (!eligible) continue;
      target.lastYearSales += lastYearValue;
      if (didRenew) {
        target.renewed += 1;
        target.renewedSales += thisYearValue;
        target.renewedAccounts.push({
          id: book.id,
          name: book.name,
          lastYearValue,
          thisYearValue,
        });
      } else {
        target.lost += 1;
        target.lostSales += lastYearValue;
        target.lostAccounts.push({
          id: book.id,
          name: book.name,
          lastYearValue,
          thisYearValue: 0,
        });
      }
    }
  }

  const ranked = [...people.values()]
    .map((row) => ({
      ...row,
      lastYearSales: roundMoney(row.lastYearSales),
      renewedSales: roundMoney(row.renewedSales),
      lostSales: roundMoney(row.lostSales),
      rate: renewalRate(row.renewed, row.lost),
      renewedAccounts: [...row.renewedAccounts].sort((a, b) => b.lastYearValue - a.lastYearValue),
      lostAccounts: [...row.lostAccounts].sort((a, b) => b.lastYearValue - a.lastYearValue),
    }))
    .sort((a, b) => {
      const aEligible = a.renewed + a.lost;
      const bEligible = b.renewed + b.lost;
      if (aEligible === 0 && bEligible === 0) return b.assigned - a.assigned || a.name.localeCompare(b.name);
      if (aEligible === 0) return 1;
      if (bEligible === 0) return -1;
      const rateDelta = (b.rate ?? 0) - (a.rate ?? 0);
      if (rateDelta !== 0) return rateDelta;
      return b.lastYearSales - a.lastYearSales || a.name.localeCompare(b.name);
    });

  return {
    people: ranked,
    assigned: books.length,
    renewed,
    lost,
    rate: renewalRate(renewed, lost),
    lastYearSales: roundMoney(lastYearSales),
    renewedSales: roundMoney(renewedSales),
    lostSales: roundMoney(lostSales),
  };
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
            {side.assigned} assigned · {formatRate(side.rate)} · {formatPaymentsInr(side.lastYearSales)} in FY {lastFyLabel}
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
