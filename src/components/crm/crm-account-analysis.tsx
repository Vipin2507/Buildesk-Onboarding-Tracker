import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "framer-motion";
import {
  Activity,
  BadgeCheck,
  Building2,
  ListChecks,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";

import {
  DesignTicketDateField,
  DesignTicketFilterField,
  DesignTicketMultiSelect,
} from "@/components/design-ticket/design-ticket-fields";
import { inDateRange } from "@/components/list-toolbar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { crmAccountStatusLabel } from "@/lib/crm-account-status";
import { cn } from "@/lib/utils";
import type { CrmAccountRow } from "@/stores/crm-dashboard-selectors";
import type { CrmAccount } from "@/types/crm-account";

const EASE = [0.22, 1, 0.36, 1] as const;
const TOP_N = 6;

const STATUS_SERIES: {
  key: CrmAccount["status"];
  swatch: string;
  stroke: string;
}[] = [
  { key: "live", swatch: "aa-seg-live", stroke: "var(--brand)" },
  { key: "active", swatch: "aa-seg-active", stroke: "var(--primary-300)" },
  { key: "onboarding", swatch: "aa-seg-onboarding", stroke: "var(--indigo-500)" },
  { key: "suspended", swatch: "aa-seg-suspended", stroke: "var(--warning-500)" },
  { key: "suspend_and_close", swatch: "aa-seg-suspend", stroke: "var(--error-500)" },
  { key: "inactive", swatch: "aa-seg-inactive", stroke: "var(--neutral-400)" },
  { key: "closed", swatch: "aa-seg-closed", stroke: "var(--text-muted)" },
];

type SignOffValue = "yes" | "no";
type ListKey = "support1" | "sales" | "region" | "status" | "signOff";

type Filters = {
  dateFrom: string;
  dateTo: string;
  support1: string[];
  sales: string[];
  region: string[];
  status: CrmAccount["status"][];
  signOff: SignOffValue[];
};

const DEFAULT_FILTERS: Filters = {
  dateFrom: "",
  dateTo: "",
  support1: [],
  sales: [],
  region: [],
  status: [],
  signOff: [],
};

type GroupRow = { name: string; total: number } & Partial<Record<CrmAccount["status"], number>>;

function labelOrUnassigned(value?: string | null) {
  const text = value?.trim();
  return text || "Unassigned";
}

function nameToFilter(name: string) {
  return name === "Unassigned" ? "unassigned" : name;
}

function includesSelection(selected: string[], actual: string) {
  return selected.length === 0 || selected.includes(actual);
}

function toggleList(selected: string[], value: string) {
  return selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];
}

function uniqueNames(values: string[]) {
  return [...new Set(values.filter((value) => value && value !== "Unassigned"))].sort((a, b) =>
    a.localeCompare(b),
  );
}

function formatCount(value: number) {
  return Math.round(value).toLocaleString("en-IN");
}

function percentLabel(part: number, total: number) {
  if (!total) return "0%";
  return `${((part / total) * 100).toFixed(1)}%`;
}

function statusLabel(status: string) {
  return crmAccountStatusLabel(status);
}

function chartLabel(status: string) {
  if (status === "suspend_and_close") return "Suspend & Close";
  return statusLabel(status);
}

function buildGrouped(rows: CrmAccountRow[], keyOf: (row: CrmAccountRow) => string): GroupRow[] {
  const buckets = new Map<string, GroupRow>();
  for (const row of rows) {
    const name = keyOf(row);
    const bucket = buckets.get(name) ?? { name, total: 0 };
    bucket[row.status] = (bucket[row.status] ?? 0) + 1;
    bucket.total += 1;
    buckets.set(name, bucket);
  }
  return [...buckets.values()].sort((a, b) => b.total - a.total);
}

function useCountUp(target: number) {
  const reduced = useReducedMotion();
  const [display, setDisplay] = useState(target);
  const fromRef = useRef(target);

  useEffect(() => {
    if (reduced) {
      fromRef.current = target;
      setDisplay(target);
      return;
    }
    const from = fromRef.current;
    if (from === target) return;
    const controls = animate(from, target, {
      duration: 0.5,
      ease: EASE,
      onUpdate: (value) => {
        const next = Math.round(value);
        fromRef.current = next;
        setDisplay(next);
      },
    });
    return () => controls.stop();
  }, [reduced, target]);

  return display;
}

function useChartTip() {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; node: ReactNode } | null>(null);

  function show(event: MouseEvent, node: ReactNode) {
    const box = ref.current?.getBoundingClientRect();
    if (!box) return;
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    const left = Math.max(8, Math.min(x + 14, box.width - 196));
    const top = y > box.height * 0.62 ? Math.max(8, y - 148) : y + 16;
    setTip({ x: left, y: top, node });
  }

  return { ref, tip, show, hide: () => setTip(null) };
}

export function CrmAccountAnalysis({ rows }: { rows: CrmAccountRow[] }) {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const patch = (partial: Partial<Filters>) => setFilters((current) => ({ ...current, ...partial }));

  const supportOptions = useMemo(
    () => uniqueNames(rows.map((row) => labelOrUnassigned(row.supportManager1))),
    [rows],
  );
  const salesOptions = useMemo(
    () => uniqueNames(rows.map((row) => labelOrUnassigned(row.salesManagerName))),
    [rows],
  );
  const regionOptions = useMemo(
    () => uniqueNames(rows.map((row) => labelOrUnassigned(row.region))),
    [rows],
  );
  const statusOptions = useMemo(
    () => STATUS_SERIES.filter((series) => rows.some((row) => row.status === series.key)),
    [rows],
  );

  const filtered = useMemo(() => {
    const wantYes = filters.signOff.includes("yes");
    const wantNo = filters.signOff.includes("no");
    return rows.filter((row) => {
      if (!inDateRange(row.startDate, filters.dateFrom, filters.dateTo)) return false;
      if (!includesSelection(filters.support1, nameToFilter(labelOrUnassigned(row.supportManager1)))) return false;
      if (!includesSelection(filters.sales, nameToFilter(labelOrUnassigned(row.salesManagerName)))) return false;
      if (!includesSelection(filters.region, nameToFilter(labelOrUnassigned(row.region)))) return false;
      if (!includesSelection(filters.status, row.status)) return false;
      if (wantYes !== wantNo) {
        if (wantYes && !row.signOffUploadedAt) return false;
        if (wantNo && row.signOffUploadedAt) return false;
      }
      return true;
    });
  }, [filters, rows]);

  const users = filtered.reduce((sum, row) => sum + (row.usersPurchased ?? 0), 0);
  const live = filtered.filter((row) => row.status === "live").length;
  const onboarding = filtered.filter((row) => row.status === "onboarding").length;
  const signOffYes = filtered.filter((row) => Boolean(row.signOffUploadedAt)).length;
  const signOffNo = filtered.length - signOffYes;
  const signOffRate = filtered.length ? Math.round((signOffYes / filtered.length) * 100) : 0;

  const bySupport = useMemo(
    () => buildGrouped(filtered, (row) => labelOrUnassigned(row.supportManager1)),
    [filtered],
  );
  const bySales = useMemo(
    () => buildGrouped(filtered, (row) => labelOrUnassigned(row.salesManagerName)),
    [filtered],
  );
  const byRegion = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of filtered) {
      const name = labelOrUnassigned(row.region);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filtered]);

  const statusMix = STATUS_SERIES.map((series) => ({
    ...series,
    label: chartLabel(series.key),
    value: filtered.filter((row) => row.status === series.key).length,
  })).filter((series) => series.value > 0);

  function toggleIn(key: ListKey, value: string) {
    setFilters((current) => ({ ...current, [key]: toggleList(current[key], value) }));
  }

  const chips: { id: string; label: string; remove: () => void }[] = [];
  const named: { key: "region" | "sales" | "support1"; title: string }[] = [
    { key: "region", title: "Region" },
    { key: "sales", title: "Sales manager" },
    { key: "support1", title: "Support 1" },
  ];
  for (const field of named) {
    for (const value of filters[field.key]) {
      chips.push({
        id: `${field.key}:${value}`,
        label: `${field.title}: ${value === "unassigned" ? "Unassigned" : value}`,
        remove: () => toggleIn(field.key, value),
      });
    }
  }
  for (const value of filters.status) {
    chips.push({
      id: `status:${value}`,
      label: `Status: ${statusLabel(value)}`,
      remove: () => toggleIn("status", value),
    });
  }
  for (const value of filters.signOff) {
    chips.push({
      id: `signOff:${value}`,
      label: `Sign-off: ${value === "yes" ? "Yes" : "No"}`,
      remove: () => toggleIn("signOff", value),
    });
  }
  if (filters.dateFrom) {
    chips.push({
      id: "dateFrom",
      label: `Start from: ${filters.dateFrom}`,
      remove: () => patch({ dateFrom: "" }),
    });
  }
  if (filters.dateTo) {
    chips.push({
      id: "dateTo",
      label: `Start to: ${filters.dateTo}`,
      remove: () => patch({ dateTo: "" }),
    });
  }

  const datesActive = Boolean(filters.dateFrom || filters.dateTo);
  const regionChoices = [
    ...(rows.some((row) => !row.region?.trim()) ? [{ value: "unassigned", label: "Unassigned" }] : []),
    ...regionOptions.map((name) => ({ value: name, label: name })),
  ];
  const salesChoices = [
    ...(rows.some((row) => !row.salesManagerName?.trim()) ? [{ value: "unassigned", label: "Unassigned" }] : []),
    ...salesOptions.map((name) => ({ value: name, label: name })),
  ];
  const supportChoices = [
    ...(rows.some((row) => !row.supportManager1?.trim()) ? [{ value: "unassigned", label: "Unassigned" }] : []),
    ...supportOptions.map((name) => ({ value: name, label: name })),
  ];

  return (
    <div className="aa-page">
      <div className="aa-filters">
        <DesignTicketFilterField label="Region" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.region}
            onChange={(region) => patch({ region })}
            placeholder="All regions"
            searchPlaceholder="Search regions…"
            options={regionChoices}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Sales manager" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.sales}
            onChange={(sales) => patch({ sales })}
            placeholder="All sales managers"
            searchPlaceholder="Search sales managers…"
            options={salesChoices}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Support 1" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.support1}
            onChange={(support1) => patch({ support1 })}
            placeholder="All support 1"
            searchPlaceholder="Search support…"
            options={supportChoices}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Status" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.status}
            onChange={(status) => patch({ status: status as CrmAccount["status"][] })}
            placeholder="All statuses"
            searchPlaceholder="Search statuses…"
            options={statusOptions.map((series) => ({ value: series.key, label: statusLabel(series.key) }))}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Sign-off" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.signOff}
            onChange={(signOff) => patch({ signOff: signOff as SignOffValue[] })}
            placeholder="Yes and no"
            searchPlaceholder="Search…"
            options={[
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
          />
        </DesignTicketFilterField>
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" size="sm" className="aa-more">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              More filters
              {datesActive ? <span className="aa-dot aa-seg-live" /> : null}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 space-y-3">
            <DesignTicketDateField
              compact
              label="Start from"
              value={filters.dateFrom}
              onChange={(dateFrom) => patch({ dateFrom })}
              placeholder="From"
            />
            <DesignTicketDateField
              compact
              label="Start to"
              value={filters.dateTo}
              onChange={(dateTo) => patch({ dateTo })}
              placeholder="To"
            />
            {datesActive ? (
              <button type="button" className="aa-link" onClick={() => patch({ dateFrom: "", dateTo: "" })}>
                Clear dates
              </button>
            ) : (
              <p className="aa-note">Filters accounts by start date.</p>
            )}
          </PopoverContent>
        </Popover>
        <div className="aa-count">
          {formatCount(filtered.length)} {filtered.length === 1 ? "account" : "accounts"}
        </div>
      </div>

      {chips.length > 0 ? (
        <div className="aa-chips">
          {chips.map((chip) => (
            <span key={chip.id} className="aa-chip">
              {chip.label}
              <button
                type="button"
                aria-label={`Remove ${chip.label}`}
                onClick={chip.remove}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <button type="button" className="aa-link" onClick={() => setFilters(DEFAULT_FILTERS)}>
            Clear all
          </button>
        </div>
      ) : null}

      <div className="aa-kpis">
        <KpiCard icon={Building2} label="Accounts" value={filtered.length} hint="In the current filters" />
        <KpiCard
          icon={Activity}
          label="Live"
          value={live}
          hint={filtered.length ? `${Math.round((live / filtered.length) * 100)}% of accounts` : "—"}
        />
        <KpiCard icon={ListChecks} label="Onboarding" value={onboarding} hint="Status is onboarding" />
        <KpiCard icon={Users} label="Users" value={users} hint="Purchased seats" />
        <KpiCard
          icon={BadgeCheck}
          label="Sign-off received"
          value={signOffRate}
          suffix="%"
          hint={`${formatCount(signOffYes)} yes · ${formatCount(signOffNo)} no`}
        />
      </div>

      <div className="aa-split">
        <PeopleChartCard title="Accounts by Support 1" subtitle="Count of accounts in each status" data={bySupport} />
        <SignOffCard
          yes={signOffYes}
          no={signOffNo}
          active={filters.signOff}
          onToggle={(value) => toggleIn("signOff", value)}
        />
      </div>

      <div className="aa-split">
        <PeopleChartCard title="Accounts by Sales manager" subtitle="Same status split as Support 1" data={bySales} />
        <StatusMixCard
          total={filtered.length}
          slices={statusMix}
          active={filters.status}
          onSelect={(status) => toggleIn("status", status)}
        />
      </div>

      <section className="aa-card">
        <div className="aa-card-head">
          <div>
            <h2>Accounts by region</h2>
            <p>Click a region to filter every chart</p>
          </div>
        </div>
        <RegionChart
          rows={byRegion}
          total={filtered.length}
          active={filters.region}
          onSelect={(name) => toggleIn("region", nameToFilter(name))}
        />
      </section>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  suffix = "",
}: {
  icon: typeof Building2;
  label: string;
  value: number;
  hint: string;
  suffix?: string;
}) {
  const shown = useCountUp(value);
  return (
    <article className="aa-kpi">
      <div className="min-w-0">
        <div className="aa-kpi-label">{label}</div>
        <div className="aa-kpi-value">
          {formatCount(shown)}
          {suffix}
        </div>
        <div className="aa-kpi-hint">{hint}</div>
      </div>
      <div className="aa-kpi-icon" aria-hidden>
        <Icon className="h-3.5 w-3.5" />
      </div>
    </article>
  );
}

function PeopleChartCard({
  title,
  subtitle,
  data,
}: {
  title: string;
  subtitle: string;
  data: GroupRow[];
}) {
  const [hidden, setHidden] = useState<CrmAccount["status"][]>([]);
  const [expanded, setExpanded] = useState(false);
  const visible = expanded || data.length <= TOP_N ? data : data.slice(0, TOP_N);
  const present = STATUS_SERIES.filter((series) => data.some((row) => (row[series.key] ?? 0) > 0));

  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {present.length > 0 ? (
          <div className="aa-pills" role="group" aria-label={`${title} status legend`}>
            {present.map((series) => {
              const off = hidden.includes(series.key);
              return (
                <button
                  key={series.key}
                  type="button"
                  className={cn("aa-pill", off && "is-off")}
                  aria-pressed={!off}
                  onClick={() =>
                    setHidden((current) =>
                      current.includes(series.key)
                        ? current.filter((key) => key !== series.key)
                        : [...current, series.key],
                    )
                  }
                >
                  <span className={cn("aa-dot", series.swatch)} />
                  {chartLabel(series.key)}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <StackedBars data={visible} hidden={hidden} />
      {data.length > TOP_N ? (
        <button type="button" className="aa-link" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Show top 6" : `View all (${data.length})`}
        </button>
      ) : null}
    </section>
  );
}

function StackedBars({ data, hidden }: { data: GroupRow[]; hidden: CrmAccount["status"][] }) {
  const reduced = useReducedMotion();
  const tip = useChartTip();
  const series = STATUS_SERIES.filter((item) => !hidden.includes(item.key));
  const max = Math.max(
    1,
    ...data.map((row) => series.reduce((sum, item) => sum + (row[item.key] ?? 0), 0)),
  );

  if (data.length === 0) return <div className="aa-empty">No accounts match these filters.</div>;

  return (
    <div className="aa-chart" ref={tip.ref} onMouseLeave={tip.hide}>
      <div className="aa-rows">
        {data.map((row) => {
          const parts = series
            .map((item) => ({ ...item, count: row[item.key] ?? 0 }))
            .filter((item) => item.count > 0);
          return (
            <div
              key={row.name}
              className="aa-row"
              onMouseMove={(event) =>
                tip.show(
                  event,
                  <TipBody
                    title={row.name}
                    total={row.total}
                    lines={STATUS_SERIES.filter((item) => (row[item.key] ?? 0) > 0).map((item) => ({
                      swatch: item.swatch,
                      label: statusLabel(item.key),
                      value: formatCount(row[item.key] ?? 0),
                    }))}
                  />,
                )
              }
            >
              <div className="aa-name" title={row.name}>{row.name}</div>
              <div className="aa-track" aria-hidden>
                {parts.map((part) => (
                  <motion.div
                    key={part.key}
                    className={cn("aa-seg", part.swatch)}
                    initial={false}
                    animate={{ width: `${(part.count / max) * 100}%` }}
                    transition={{ duration: reduced ? 0 : 0.5, ease: EASE }}
                    style={{ flex: "none" }}
                  />
                ))}
              </div>
              <div className="aa-total">{formatCount(row.total)}</div>
            </div>
          );
        })}
      </div>
      {tip.tip ? (
        <div className="aa-tip" style={{ left: tip.tip.x, top: tip.tip.y }}>
          {tip.tip.node}
        </div>
      ) : null}
    </div>
  );
}

function RegionChart({
  rows,
  total,
  active,
  onSelect,
}: {
  rows: { name: string; value: number }[];
  total: number;
  active: string[];
  onSelect: (name: string) => void;
}) {
  const reduced = useReducedMotion();
  const tip = useChartTip();
  const max = Math.max(1, ...rows.map((row) => row.value));
  if (rows.length === 0) return <div className="aa-empty">No accounts match these filters.</div>;

  return (
    <div className="aa-chart" ref={tip.ref} onMouseLeave={tip.hide}>
      <div className="aa-rows">
        {rows.map((row) => {
          const selected = active.includes(nameToFilter(row.name));
          return (
            <button
              key={row.name}
              type="button"
              className={cn("aa-row", selected && "is-on")}
              aria-pressed={selected}
              onClick={() => onSelect(row.name)}
              onMouseMove={(event) =>
                tip.show(
                  event,
                  <TipBody
                    title={row.name}
                    total={row.value}
                    lines={[
                      { swatch: "aa-seg-live", label: "Share", value: percentLabel(row.value, total) },
                    ]}
                  />,
                )
              }
            >
              <span className="aa-name" title={row.name}>{row.name}</span>
              <span className="aa-track" aria-hidden>
                <motion.span
                  className="aa-region-fill"
                  initial={false}
                  animate={{ width: `${(row.value / max) * 100}%` }}
                  transition={{ duration: reduced ? 0 : 0.5, ease: EASE }}
                  style={{ display: "block", flex: "none" }}
                />
              </span>
              <span className="aa-total">
                {formatCount(row.value)} <span>({percentLabel(row.value, total)})</span>
              </span>
            </button>
          );
        })}
      </div>
      {tip.tip ? (
        <div className="aa-tip" style={{ left: tip.tip.x, top: tip.tip.y }}>
          {tip.tip.node}
        </div>
      ) : null}
    </div>
  );
}

function SignOffCard({
  yes,
  no,
  active,
  onToggle,
}: {
  yes: number;
  no: number;
  active: SignOffValue[];
  onToggle: (value: SignOffValue) => void;
}) {
  const reduced = useReducedMotion();
  const yesShown = useCountUp(yes);
  const noShown = useCountUp(no);
  const total = yes + no;
  const yesPct = total ? (yes / total) * 100 : 0;
  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>Sign-off received</h2>
          <p>Document uploaded on the account</p>
        </div>
      </div>
      <div className="aa-signoff">
        <div className="aa-signoff-meta">
          <span>{percentLabel(yes, total)} signed off</span>
          <span>{percentLabel(no, total)} pending</span>
        </div>
        <div className="aa-signoff-track" aria-hidden>
          <motion.div
            className="aa-signoff-yes"
            initial={false}
            animate={{ width: `${yesPct}%` }}
            transition={{ duration: reduced ? 0 : 0.5, ease: EASE }}
          />
        </div>
        <div className="aa-signoff-grid">
          <button
            type="button"
            className={cn("aa-signoff-card", active.includes("yes") && "is-yes")}
            aria-pressed={active.includes("yes")}
            onClick={() => onToggle("yes")}
          >
            <small>Yes</small>
            <b>{formatCount(yesShown)}</b>
          </button>
          <button
            type="button"
            className={cn("aa-signoff-card", active.includes("no") && "is-no")}
            aria-pressed={active.includes("no")}
            onClick={() => onToggle("no")}
          >
            <small>No</small>
            <b>{formatCount(noShown)}</b>
          </button>
        </div>
        <p className="aa-note">Document uploaded on the account · Click to cross-filter</p>
      </div>
    </section>
  );
}

function StatusMixCard({
  total,
  slices,
  active,
  onSelect,
}: {
  total: number;
  slices: { key: CrmAccount["status"]; label: string; value: number; stroke: string }[];
  active: CrmAccount["status"][];
  onSelect: (status: CrmAccount["status"]) => void;
}) {
  const [hover, setHover] = useState<CrmAccount["status"] | null>(null);
  const hovered = slices.find((slice) => slice.key === hover);
  const counted = useCountUp(total);
  const centerCaption = hovered
    ? `${hovered.label} · ${percentLabel(hovered.value, total)}`
    : "Total accounts";
  const centerFigure = hovered ? hovered.value : counted;

  if (slices.length === 0) {
    return (
      <section className="aa-card">
        <div className="aa-card-head">
          <div>
            <h2>Status mix</h2>
            <p>Share of filtered accounts</p>
          </div>
        </div>
        <div className="aa-empty">No accounts match these filters.</div>
      </section>
    );
  }

  const r = 72;
  const c = 2 * Math.PI * r;
  const gap = slices.length > 1 ? 4 : 0;
  let cursor = 0;

  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>Status mix</h2>
          <p>Share of filtered accounts</p>
        </div>
      </div>
      <div className="aa-donut-wrap">
        <div className="aa-donut">
          <svg viewBox="0 0 200 200" role="img" aria-label={`Status mix, ${formatCount(total)} accounts`}>
            <g transform="rotate(-90 100 100)">
              {slices.map((slice) => {
                const length = Math.max(0, (slice.value / (total || 1)) * c - gap);
                const offset = cursor;
                cursor += (slice.value / (total || 1)) * c;
                return (
                  <DonutArc
                    key={slice.key}
                    length={length}
                    offset={offset}
                    circ={c}
                    color={slice.stroke}
                    onEnter={() => setHover(slice.key)}
                    onLeave={() => setHover(null)}
                    onPick={() => onSelect(slice.key)}
                  />
                );
              })}
            </g>
          </svg>
          <div className="aa-donut-center">
            <b>{formatCount(centerFigure)}</b>
            <span>{centerCaption}</span>
          </div>
        </div>
        <div className="aa-mix">
          {slices.map((slice) => (
            <button
              key={slice.key}
              type="button"
              className={cn(active.includes(slice.key) && "is-on")}
              aria-pressed={active.includes(slice.key)}
              onMouseEnter={() => setHover(slice.key)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSelect(slice.key)}
            >
              <span className="aa-dot" style={{ background: slice.stroke }} />
              <span className="min-w-0 truncate">{slice.label}</span>
              <em>
                {formatCount(slice.value)} ({percentLabel(slice.value, total)})
              </em>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

function DonutArc({
  length,
  offset,
  circ,
  color,
  onEnter,
  onLeave,
  onPick,
}: {
  length: number;
  offset: number;
  circ: number;
  color: string;
  onEnter: () => void;
  onLeave: () => void;
  onPick: () => void;
}) {
  const reduced = useReducedMotion();
  const dash = useMotionValue(0);
  const shift = useMotionValue(0);
  useEffect(() => {
    const grow = animate(dash, length, { duration: reduced ? 0 : 0.5, ease: EASE });
    const slide = animate(shift, offset, { duration: reduced ? 0 : 0.5, ease: EASE });
    return () => {
      grow.stop();
      slide.stop();
    };
  }, [circ, dash, length, offset, reduced, shift]);
  const dasharray = useTransform(dash, (value) => `${Math.max(0, value)} ${Math.max(0, circ - value)}`);
  const dashoffset = useTransform(shift, (value) => -value);
  return (
    <motion.circle
      cx="100"
      cy="100"
      r={72}
      fill="none"
      stroke={color}
      strokeWidth="14"
      strokeDasharray={dasharray}
      strokeDashoffset={dashoffset}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onClick={onPick}
      style={{ cursor: "pointer" }}
    />
  );
}

function TipBody({
  title,
  total,
  lines,
}: {
  title: string;
  total: number;
  lines: { swatch: string; label: string; value: string }[];
}) {
  return (
    <>
      <strong>{title}</strong>
      <div className="aa-total">{formatCount(total)} total</div>
      <ul className="m-0 mt-1 list-none p-0">
        {lines.map((line) => (
          <li key={line.label}>
            <span className="inline-flex items-center gap-2">
              <span className={cn("aa-dot", line.swatch)} />
              {line.label}
            </span>
            <span>{line.value}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
