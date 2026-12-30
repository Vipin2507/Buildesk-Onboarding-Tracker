import { animate, motion, useReducedMotion } from "framer-motion";
import {
  Activity,
  Building2,
  PhoneCall,
  Target,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";

import {
  DesignTicketFilterField,
  DesignTicketMultiSelect,
} from "@/components/design-ticket/design-ticket-fields";
import { crmAccountStatusLabel } from "@/lib/crm-account-status";
import { usageTag } from "@/lib/crm-usage";
import { cn } from "@/lib/utils";
import type { CrmUsageBoardRow } from "@/types/crm-usage";

const EASE = [0.22, 1, 0.36, 1] as const;
const TOP_N = 6;

const USAGE_SERIES = [
  { key: "Calls + CRM", swatch: "ua-seg-both", color: "#0d9488" },
  { key: "Using CRM", swatch: "ua-seg-using", color: "#2563eb" },
  { key: "Calls only", swatch: "ua-seg-calls", color: "#f59e0b" },
  { key: "Leads only", swatch: "ua-seg-leads", color: "#f97316" },
  { key: "No CRM activity", swatch: "ua-seg-quiet", color: "#ef4444" },
  { key: "API error", swatch: "ua-seg-error", color: "#e11d48" },
  { key: "Not connected", swatch: "ua-seg-off", color: "#94a3b8" },
  { key: "Not saved", swatch: "ua-seg-missing", color: "#cbd5e1" },
] as const;

type UsageTag = (typeof USAGE_SERIES)[number]["key"];
type UserGroupId = "all" | "0-5" | "6-10" | "11-20" | "21-50" | "51-100" | "100+";
type ListKey = "status" | "sales" | "support1" | "support2" | "city" | "connection" | "usage";

type Filters = {
  status: string[];
  sales: string[];
  support1: string[];
  support2: string[];
  city: string[];
  connection: string[];
  usage: UsageTag[];
  userGroup: UserGroupId;
};

const DEFAULT_FILTERS: Filters = {
  status: [],
  sales: [],
  support1: [],
  support2: [],
  city: [],
  connection: [],
  usage: [],
  userGroup: "all",
};

const USER_GROUP_OPTIONS: { value: UserGroupId; label: string }[] = [
  { value: "all", label: "All user groups" },
  { value: "0-5", label: "0 – 5 users" },
  { value: "6-10", label: "6 – 10 users" },
  { value: "11-20", label: "11 – 20 users" },
  { value: "21-50", label: "21 – 50 users" },
  { value: "51-100", label: "51 – 100 users" },
  { value: "100+", label: "100+ users" },
];

type GroupRow = { name: string; total: number } & Partial<Record<UsageTag, number>>;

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

function toggleList<T extends string>(selected: T[], value: T) {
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

function matchesUserGroup(licensedUsers: number, group: UserGroupId) {
  const count = Math.max(0, Math.round(licensedUsers || 0));
  if (group === "all") return true;
  if (group === "0-5") return count <= 5;
  if (group === "6-10") return count >= 6 && count <= 10;
  if (group === "11-20") return count >= 11 && count <= 20;
  if (group === "21-50") return count >= 21 && count <= 50;
  if (group === "51-100") return count >= 51 && count <= 100;
  return count >= 100;
}

function rowTag(row: CrmUsageBoardRow): UsageTag {
  if (!row.connected) return "Not connected";
  if (!row.summary) return "Not saved";
  const tag = usageTag(row.summary);
  return USAGE_SERIES.some((series) => series.key === tag) ? (tag as UsageTag) : "No CRM activity";
}

function seriesOf(tag: UsageTag) {
  return USAGE_SERIES.find((series) => series.key === tag) ?? USAGE_SERIES[4];
}

function metric(row: CrmUsageBoardRow, key: "leads" | "contacts" | "followups" | "visitsConducted" | "bookings" | "calls" | "activeUsers") {
  if (!row.summary?.ok) return 0;
  if (key === "bookings") return row.summary.bookings ?? 0;
  return row.summary[key] ?? 0;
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

function buildGrouped(rows: CrmUsageBoardRow[], keyOf: (row: CrmUsageBoardRow) => string): GroupRow[] {
  const buckets = new Map<string, GroupRow>();
  for (const row of rows) {
    const name = keyOf(row);
    const tag = rowTag(row);
    const bucket = buckets.get(name) ?? { name, total: 0 };
    bucket[tag] = (bucket[tag] ?? 0) + 1;
    bucket.total += 1;
    buckets.set(name, bucket);
  }
  return [...buckets.values()].sort((a, b) => b.total - a.total);
}

export function CrmUsageAnalysis({
  rows,
  loading,
  from,
  to,
  onOpenAccount,
}: {
  rows: CrmUsageBoardRow[];
  loading: boolean;
  from: string;
  to: string;
  onOpenAccount: (accountId: string) => void;
}) {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const patch = (partial: Partial<Filters>) => setFilters((current) => ({ ...current, ...partial }));

  const statusOptions = useMemo(
    () => [...new Set(rows.map((row) => row.status))].sort().map((status) => ({
      value: status,
      label: crmAccountStatusLabel(status),
    })),
    [rows],
  );
  const salesOptions = useMemo(
    () => uniqueNames(rows.map((row) => labelOrUnassigned(row.salesManagerName))),
    [rows],
  );
  const support1Options = useMemo(
    () => uniqueNames(rows.map((row) => labelOrUnassigned(row.supportManager1))),
    [rows],
  );
  const support2Options = useMemo(
    () => uniqueNames(rows.map((row) => labelOrUnassigned(row.supportManager2))),
    [rows],
  );
  const cityOptions = useMemo(
    () => uniqueNames(rows.map((row) => labelOrUnassigned(row.city))),
    [rows],
  );

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (!includesSelection(filters.status, row.status)) return false;
      if (!includesSelection(filters.sales, nameToFilter(labelOrUnassigned(row.salesManagerName)))) return false;
      if (!includesSelection(filters.support1, nameToFilter(labelOrUnassigned(row.supportManager1)))) return false;
      if (!includesSelection(filters.support2, nameToFilter(labelOrUnassigned(row.supportManager2)))) return false;
      if (!includesSelection(filters.city, nameToFilter(labelOrUnassigned(row.city)))) return false;
      if (filters.connection.length > 0) {
        const key = row.connected ? "connected" : "disconnected";
        if (!filters.connection.includes(key)) return false;
      }
      if (filters.usage.length > 0 && !filters.usage.includes(rowTag(row))) return false;
      if (!matchesUserGroup(row.licensedUsers, filters.userGroup)) return false;
      return true;
    });
  }, [filters, rows]);

  const using = filtered.filter((row) => {
    const tag = rowTag(row);
    return tag === "Calls + CRM" || tag === "Using CRM";
  }).length;
  const quiet = filtered.filter((row) => rowTag(row) === "No CRM activity").length;
  const leads = filtered.reduce((sum, row) => sum + metric(row, "leads"), 0);
  const bookings = filtered.reduce((sum, row) => sum + metric(row, "bookings"), 0);
  const calls = filtered.reduce((sum, row) => sum + metric(row, "calls"), 0);
  const followups = filtered.reduce((sum, row) => sum + metric(row, "followups"), 0);
  const visits = filtered.reduce((sum, row) => sum + metric(row, "visitsConducted"), 0);
  const contacts = filtered.reduce((sum, row) => sum + metric(row, "contacts"), 0);
  const licensed = filtered.reduce((sum, row) => sum + Math.max(0, row.licensedUsers || 0), 0);
  const activeUsers = filtered.reduce((sum, row) => sum + metric(row, "activeUsers"), 0);
  const adoption = filtered.length ? Math.round((using / filtered.length) * 100) : 0;
  const seatUse = licensed ? Math.round((activeUsers / licensed) * 100) : 0;

  const usageMix = USAGE_SERIES.map((series) => ({
    ...series,
    value: filtered.filter((row) => rowTag(row) === series.key).length,
  })).filter((series) => series.value > 0);

  const bySupport = useMemo(
    () => buildGrouped(filtered, (row) => labelOrUnassigned(row.supportManager1)),
    [filtered],
  );
  const bySales = useMemo(
    () => buildGrouped(filtered, (row) => labelOrUnassigned(row.salesManagerName)),
    [filtered],
  );
  const byCity = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of filtered) {
      const name = labelOrUnassigned(row.city);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
  }, [filtered]);

  const activityBars = [
    { name: "Leads", value: leads, color: "#009bff" },
    { name: "Contacts", value: contacts, color: "#0ea5e9" },
    { name: "Follow-ups", value: followups, color: "#0d9488" },
    { name: "Visits done", value: visits, color: "#f59e0b" },
    { name: "Bookings", value: bookings, color: "#ea580c" },
    { name: "Calls", value: calls, color: "#6366f1" },
  ];

  const funnel = [
    { name: "Leads", value: leads },
    { name: "Follow-ups", value: followups },
    { name: "Visits done", value: visits },
    { name: "Bookings", value: bookings },
  ];

  const atRisk = filtered
    .filter((row) => {
      const tag = rowTag(row);
      return tag === "No CRM activity" || tag === "Leads only" || tag === "Calls only" || tag === "Not connected" || tag === "API error";
    })
    .sort((a, b) => (b.licensedUsers || 0) - (a.licensedUsers || 0) || a.name.localeCompare(b.name))
    .slice(0, 8);

  function toggleIn(key: ListKey, value: string) {
    setFilters((current) => ({ ...current, [key]: toggleList(current[key], value) }));
  }

  const chips: { id: string; label: string; remove: () => void }[] = [];
  const named: { key: Exclude<ListKey, "usage" | "connection">; title: string }[] = [
    { key: "status", title: "Status" },
    { key: "sales", title: "Sales" },
    { key: "support1", title: "Support 1" },
    { key: "support2", title: "Support 2" },
    { key: "city", title: "City" },
  ];
  for (const field of named) {
    for (const value of filters[field.key]) {
      chips.push({
        id: `${field.key}:${value}`,
        label: `${field.title}: ${value === "unassigned" ? "Unassigned" : field.key === "status" ? crmAccountStatusLabel(value) : value}`,
        remove: () => toggleIn(field.key, value),
      });
    }
  }
  for (const value of filters.connection) {
    chips.push({
      id: `connection:${value}`,
      label: value === "connected" ? "Connected" : "Not connected",
      remove: () => toggleIn("connection", value),
    });
  }
  for (const value of filters.usage) {
    chips.push({
      id: `usage:${value}`,
      label: value,
      remove: () => toggleIn("usage", value),
    });
  }
  if (filters.userGroup !== "all") {
    chips.push({
      id: "userGroup",
      label: USER_GROUP_OPTIONS.find((item) => item.value === filters.userGroup)?.label ?? filters.userGroup,
      remove: () => patch({ userGroup: "all" }),
    });
  }

  const choice = (options: string[], hasUnassigned: boolean) => [
    ...(hasUnassigned ? [{ value: "unassigned", label: "Unassigned" }] : []),
    ...options.map((name) => ({ value: name, label: name })),
  ];

  return (
    <div className="aa-page ua-page">
      <div className="aa-filters">
        <DesignTicketFilterField label="Status" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.status}
            onChange={(status) => patch({ status })}
            placeholder="All statuses"
            searchPlaceholder="Search statuses…"
            options={statusOptions}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Sales manager" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.sales}
            onChange={(sales) => patch({ sales })}
            placeholder="All sales managers"
            searchPlaceholder="Search sales managers…"
            options={choice(salesOptions, rows.some((row) => !row.salesManagerName?.trim()))}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Support 1" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.support1}
            onChange={(support1) => patch({ support1 })}
            placeholder="All support 1"
            searchPlaceholder="Search support…"
            options={choice(support1Options, rows.some((row) => !row.supportManager1?.trim()))}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Support 2" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.support2}
            onChange={(support2) => patch({ support2 })}
            placeholder="All support 2"
            searchPlaceholder="Search support…"
            options={choice(support2Options, rows.some((row) => !row.supportManager2?.trim()))}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="City" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.city}
            onChange={(city) => patch({ city })}
            placeholder="All cities"
            searchPlaceholder="Search cities…"
            options={choice(cityOptions, rows.some((row) => !row.city?.trim()))}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Usage" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.usage}
            onChange={(usage) => patch({ usage: usage as UsageTag[] })}
            placeholder="All usage"
            searchPlaceholder="Search usage…"
            options={USAGE_SERIES.map((series) => ({ value: series.key, label: series.key }))}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Connection" compact className="aa-field">
          <DesignTicketMultiSelect
            compact
            values={filters.connection}
            onChange={(connection) => patch({ connection })}
            placeholder="All connections"
            options={[
              { value: "connected", label: "Connected" },
              { value: "disconnected", label: "Not connected" },
            ]}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="User group" compact className="aa-field">
          <select
            className="ua-select"
            value={filters.userGroup}
            onChange={(event) => patch({ userGroup: event.target.value as UserGroupId })}
          >
            {USER_GROUP_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </DesignTicketFilterField>
        <div className="aa-count">
          {loading ? "Loading…" : `${formatCount(filtered.length)} ${filtered.length === 1 ? "account" : "accounts"}`}
        </div>
      </div>

      <p className="ua-window">Window {from} – {to}. Lead receipt alone is not CRM use.</p>

      {chips.length > 0 ? (
        <div className="aa-chips">
          {chips.map((chip) => (
            <span key={chip.id} className="aa-chip">
              {chip.label}
              <button type="button" aria-label={`Remove ${chip.label}`} onClick={chip.remove}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <button type="button" className="aa-link" onClick={() => setFilters(DEFAULT_FILTERS)}>
            Clear all
          </button>
        </div>
      ) : null}

      <div className="aa-kpis ua-kpis">
        <KpiCard icon={Building2} label="Accounts" value={filtered.length} hint="In the current filters" />
        <KpiCard icon={Activity} label="Using CRM" value={using} hint={`${adoption}% adoption`} />
        <KpiCard icon={Target} label="No CRM activity" value={quiet} hint="Quiet in this window" />
        <KpiCard icon={Users} label="Leads" value={leads} hint={`${formatCount(followups)} follow-ups`} />
        <KpiCard icon={PhoneCall} label="Bookings" value={bookings} hint={`${formatCount(calls)} calls`} />
        <KpiCard icon={Users} label="Seat use" value={seatUse} suffix="%" hint={`${formatCount(activeUsers)} of ${formatCount(licensed)} seats`} />
      </div>

      <div className="aa-split">
        <UsageMixCard
          total={filtered.length}
          slices={usageMix}
          active={filters.usage}
          onSelect={(tag) => toggleIn("usage", tag)}
        />
        <PeopleChartCard
          title="Support 1 portfolio & usage"
          subtitle="Client count split by CRM usage"
          data={bySupport}
        />
      </div>

      <div className="aa-split">
        <PeopleChartCard
          title="Sales manager portfolio & usage"
          subtitle="Same usage split as Support 1"
          data={bySales}
        />
        <ActivityCard rows={activityBars} />
      </div>

      <div className="aa-split">
        <FunnelCard steps={funnel} />
        <SeatCard active={activeUsers} licensed={licensed} percent={seatUse} />
      </div>

      <section className="aa-card">
        <div className="aa-card-head">
          <div>
            <h2>Accounts by city</h2>
            <p>Click a city to filter every chart</p>
          </div>
        </div>
        <CityChart
          rows={byCity}
          total={filtered.length}
          active={filters.city}
          onSelect={(name) => toggleIn("city", nameToFilter(name))}
        />
      </section>

      <section className="aa-card">
        <div className="aa-card-head">
          <div>
            <h2>Accounts that need attention</h2>
            <p>Quiet, leads only, calls only, not connected, or API error</p>
          </div>
        </div>
        {atRisk.length === 0 ? (
          <div className="aa-empty">No at-risk accounts in these filters.</div>
        ) : (
          <div className="ua-risk">
            {atRisk.map((row) => {
              const tag = rowTag(row);
              const series = seriesOf(tag);
              return (
                <button
                  key={row.id}
                  type="button"
                  className="ua-risk-row"
                  onClick={() => onOpenAccount(row.id)}
                >
                  <span className="ua-risk-name">{row.name}</span>
                  <span className="ua-risk-meta">{row.supportManager1?.trim() || "Unassigned"}</span>
                  <span className="ua-risk-tag">
                    <span className={cn("aa-dot", series.swatch)} />
                    {tag}
                  </span>
                  <span className="ua-risk-users">{formatCount(row.licensedUsers || 0)} users</span>
                </button>
              );
            })}
          </div>
        )}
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
    <motion.article
      className="aa-kpi"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE }}
    >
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
    </motion.article>
  );
}

function UsageMixCard({
  total,
  slices,
  active,
  onSelect,
}: {
  total: number;
  slices: { key: UsageTag; color: string; swatch: string; value: number }[];
  active: UsageTag[];
  onSelect: (tag: UsageTag) => void;
}) {
  const [hidden, setHidden] = useState<UsageTag[]>([]);
  const visible = slices.filter((slice) => !hidden.includes(slice.key));
  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>CRM Usage Status Distribution</h2>
          <p>Click a slice to filter. Click legend items to toggle slices.</p>
        </div>
      </div>
      {visible.length === 0 ? (
        <div className="aa-empty">No accounts match these filters.</div>
      ) : (
        <div className="ua-donut">
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie
                data={visible}
                dataKey="value"
                nameKey="key"
                innerRadius={62}
                outerRadius={92}
                paddingAngle={2}
                onClick={(entry) => {
                  const tag = (entry as { key?: UsageTag }).key;
                  if (tag) onSelect(tag);
                }}
              >
                {visible.map((slice) => (
                  <Cell
                    key={slice.key}
                    fill={slice.color}
                    opacity={active.length === 0 || active.includes(slice.key) ? 1 : 0.35}
                    cursor="pointer"
                  />
                ))}
              </Pie>
              <Tooltip
                formatter={(value, name) => [`${formatCount(Number(value))} · ${percentLabel(Number(value), total)}`, String(name)]}
              />
            </PieChart>
          </ResponsiveContainer>
          <div className="aa-pills" role="group" aria-label="Usage legend">
            {slices.map((slice) => {
              const off = hidden.includes(slice.key);
              return (
                <button
                  key={slice.key}
                  type="button"
                  className={cn("aa-pill", off && "is-off")}
                  aria-pressed={!off}
                  onClick={() =>
                    setHidden((current) =>
                      current.includes(slice.key)
                        ? current.filter((key) => key !== slice.key)
                        : [...current, slice.key],
                    )
                  }
                >
                  <span className={cn("aa-dot", slice.swatch)} />
                  {slice.key}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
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
  const [hidden, setHidden] = useState<UsageTag[]>([]);
  const [expanded, setExpanded] = useState(false);
  const visible = expanded || data.length <= TOP_N ? data : data.slice(0, TOP_N);
  const present = USAGE_SERIES.filter((series) => data.some((row) => (row[series.key] ?? 0) > 0));

  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        {present.length > 0 ? (
          <div className="aa-pills" role="group" aria-label={`${title} usage legend`}>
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
                  {series.key}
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

function StackedBars({ data, hidden }: { data: GroupRow[]; hidden: UsageTag[] }) {
  const reduced = useReducedMotion();
  const tip = useChartTip();
  const series = USAGE_SERIES.filter((item) => !hidden.includes(item.key));
  const max = Math.max(1, ...data.map((row) => series.reduce((sum, item) => sum + (row[item.key] ?? 0), 0)));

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
                    lines={USAGE_SERIES.filter((item) => (row[item.key] ?? 0) > 0).map((item) => ({
                      swatch: item.swatch,
                      label: item.key,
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

function ActivityCard({ rows }: { rows: { name: string; value: number; color: string }[] }) {
  const reduced = useReducedMotion();
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>Activity totals</h2>
          <p>Saved CRM actions in this window</p>
        </div>
      </div>
      <div className="aa-rows">
        {rows.map((row) => (
          <div key={row.name} className="aa-row">
            <div className="aa-name">{row.name}</div>
            <div className="aa-track" aria-hidden>
              <motion.div
                className="aa-seg"
                initial={false}
                animate={{ width: `${(row.value / max) * 100}%` }}
                transition={{ duration: reduced ? 0 : 0.5, ease: EASE }}
                style={{ flex: "none", background: row.color }}
              />
            </div>
            <div className="aa-total">{formatCount(row.value)}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function FunnelCard({ steps }: { steps: { name: string; value: number }[] }) {
  const reduced = useReducedMotion();
  const max = Math.max(1, ...steps.map((step) => step.value));
  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>Lead to booking funnel</h2>
          <p>How far activity moves after a lead arrives</p>
        </div>
      </div>
      <div className="ua-funnel">
        {steps.map((step, index) => {
          const prev = index === 0 ? step.value : steps[index - 1].value;
          return (
            <div key={step.name} className="ua-funnel-step">
              <div className="ua-funnel-meta">
                <span>{step.name}</span>
                <b>{formatCount(step.value)}</b>
                <em>{index === 0 ? "Start" : percentLabel(step.value, prev)}</em>
              </div>
              <div className="aa-track" aria-hidden>
                <motion.div
                  className="aa-region-fill"
                  initial={false}
                  animate={{ width: `${(step.value / max) * 100}%` }}
                  transition={{ duration: reduced ? 0 : 0.5, ease: EASE }}
                  style={{ display: "block" }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function SeatCard({ active, licensed, percent }: { active: number; licensed: number; percent: number }) {
  const reduced = useReducedMotion();
  return (
    <section className="aa-card">
      <div className="aa-card-head">
        <div>
          <h2>Licensed seat use</h2>
          <p>Active users against purchased seats</p>
        </div>
      </div>
      <div className="aa-signoff">
        <div className="aa-signoff-meta">
          <span>{percent}% of seats active</span>
          <span>{formatCount(Math.max(0, licensed - active))} unused</span>
        </div>
        <div className="aa-signoff-track" aria-hidden>
          <motion.div
            className="aa-signoff-yes"
            initial={false}
            animate={{ width: `${Math.min(100, percent)}%` }}
            transition={{ duration: reduced ? 0 : 0.5, ease: EASE }}
          />
        </div>
        <div className="aa-signoff-grid">
          <div>
            <div className="aa-kpi-label">Active users</div>
            <div className="aa-kpi-value">{formatCount(active)}</div>
          </div>
          <div>
            <div className="aa-kpi-label">Licensed users</div>
            <div className="aa-kpi-value">{formatCount(licensed)}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

function CityChart({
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
  const [expanded, setExpanded] = useState(false);
  const visible = expanded || rows.length <= TOP_N ? rows : rows.slice(0, TOP_N);
  const max = Math.max(1, ...rows.map((row) => row.value));
  if (rows.length === 0) return <div className="aa-empty">No accounts match these filters.</div>;

  return (
    <div className="aa-chart">
      <div className="aa-rows">
        {visible.map((row) => {
          const selected = active.includes(nameToFilter(row.name));
          return (
            <button
              key={row.name}
              type="button"
              className={cn("aa-row", selected && "is-on")}
              aria-pressed={selected}
              onClick={() => onSelect(row.name)}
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
      {rows.length > TOP_N ? (
        <button type="button" className="aa-link" onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Show top 6" : `View all (${rows.length})`}
        </button>
      ) : null}
    </div>
  );
}
