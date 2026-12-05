import { motion } from "framer-motion";
import { useMemo, useState, type ReactNode } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import {
  DesignTicketDateField,
  DesignTicketFilterField,
  DesignTicketSelect,
} from "@/components/design-ticket/design-ticket-fields";
import { DesignTicketFilterBar, TICKET_EASE } from "@/components/design-ticket/design-ticket-shared";
import { inDateRange } from "@/components/list-toolbar";
import { cn } from "@/lib/utils";
import type { CrmAccountRow } from "@/stores/crm-dashboard-selectors";
import type { CrmAccount } from "@/types/crm-account";

const STATUS_SERIES: { key: CrmAccount["status"]; label: string; color: string }[] = [
  { key: "active", label: "Active", color: "#3b82f6" },
  { key: "inactive", label: "Inactive", color: "#dc2626" },
  { key: "live", label: "Live", color: "#65a30d" },
  { key: "onboarding", label: "Onboarding", color: "#7c3aed" },
  { key: "suspended", label: "Suspend", color: "#06b6d4" },
  { key: "suspend_and_close", label: "Suspend and Close", color: "#f97316" },
  { key: "closed", label: "Closed", color: "#64748b" },
];

const EASE = [0.22, 1, 0.36, 1] as const;

type SignOffFilter = "all" | "yes" | "no";

type Filters = {
  dateFrom: string;
  dateTo: string;
  support1: string;
  sales: string;
  region: string;
  signOff: SignOffFilter;
};

const DEFAULT_FILTERS: Filters = {
  dateFrom: "",
  dateTo: "",
  support1: "all",
  sales: "all",
  region: "all",
  signOff: "all",
};

function labelOrUnassigned(value?: string | null) {
  const text = value?.trim();
  return text || "Unassigned";
}

function uniqueNames(values: string[]) {
  return [...new Set(values.filter((value) => value && value !== "Unassigned"))].sort((a, b) =>
    a.localeCompare(b),
  );
}

function countLabel(value: unknown) {
  const n = Number(value);
  return n > 0 ? String(n) : "";
}

function buildGrouped(
  rows: CrmAccountRow[],
  keyOf: (row: CrmAccountRow) => string,
) {
  const buckets = new Map<string, Record<string, string | number>>();
  for (const row of rows) {
    const name = keyOf(row);
    const bucket = buckets.get(name) ?? { name, total: 0 };
    const status = row.status;
    bucket[status] = Number(bucket[status] ?? 0) + 1;
    bucket.total = Number(bucket.total) + 1;
    buckets.set(name, bucket);
  }
  return [...buckets.values()].sort((a, b) => Number(b.total) - Number(a.total));
}

export function CrmAccountAnalysis({ rows }: { rows: CrmAccountRow[] }) {
  const [draft, setDraft] = useState<Filters>(DEFAULT_FILTERS);
  const [applied, setApplied] = useState<Filters>(DEFAULT_FILTERS);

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

  const filtered = useMemo(() => {
    return rows.filter((row) => {
      if (!inDateRange(row.startDate, applied.dateFrom, applied.dateTo)) return false;
      if (applied.support1 === "unassigned" && row.supportManager1?.trim()) return false;
      if (
        applied.support1 !== "all" &&
        applied.support1 !== "unassigned" &&
        labelOrUnassigned(row.supportManager1) !== applied.support1
      ) {
        return false;
      }
      if (applied.sales === "unassigned" && row.salesManagerName?.trim()) return false;
      if (
        applied.sales !== "all" &&
        applied.sales !== "unassigned" &&
        labelOrUnassigned(row.salesManagerName) !== applied.sales
      ) {
        return false;
      }
      if (applied.region === "unassigned" && row.region?.trim()) return false;
      if (
        applied.region !== "all" &&
        applied.region !== "unassigned" &&
        labelOrUnassigned(row.region) !== applied.region
      ) {
        return false;
      }
      if (applied.signOff === "yes" && !row.signOffUploadedAt) return false;
      if (applied.signOff === "no" && row.signOffUploadedAt) return false;
      return true;
    });
  }, [rows, applied]);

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
    value: filtered.filter((row) => row.status === series.key).length,
  })).filter((series) => series.value > 0);

  const activeFilterCount = [
    applied.dateFrom,
    applied.dateTo,
    applied.support1 !== "all",
    applied.sales !== "all",
    applied.region !== "all",
    applied.signOff !== "all",
  ].filter(Boolean).length;

  const kpis = [
    { label: "Accounts", value: filtered.length, hint: "In the current filters" },
    { label: "Live", value: live, hint: filtered.length ? `${Math.round((live / filtered.length) * 100)}% of accounts` : "—" },
    { label: "Onboarding", value: onboarding, hint: "Status is onboarding" },
    { label: "Users", value: users.toLocaleString("en-IN"), hint: "Purchased seats" },
    { label: "Sign-off received", value: `${signOffRate}%`, hint: `${signOffYes} yes · ${signOffNo} no` },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE }}
      className="space-y-3 pt-3"
    >
      <DesignTicketFilterBar
        variant="inline"
        compact
        className="xl:grid-cols-3 2xl:grid-cols-4"
        activeFilterCount={activeFilterCount}
        onClear={() => {
          setDraft(DEFAULT_FILTERS);
          setApplied(DEFAULT_FILTERS);
        }}
        onApply={() => setApplied(draft)}
        resultCount={filtered.length}
        resultLabel={filtered.length === 1 ? "account" : "accounts"}
      >
        <DesignTicketDateField
          compact
          label="Start from"
          value={draft.dateFrom}
          onChange={(dateFrom) => setDraft((current) => ({ ...current, dateFrom }))}
          placeholder="From"
        />
        <DesignTicketDateField
          compact
          label="Start to"
          value={draft.dateTo}
          onChange={(dateTo) => setDraft((current) => ({ ...current, dateTo }))}
          placeholder="To"
        />
        <DesignTicketFilterField label="Support 1" compact>
          <DesignTicketSelect
            compact
            value={draft.support1}
            onChange={(support1) => setDraft((current) => ({ ...current, support1 }))}
            options={[
              { value: "all", label: "All support 1" },
              { value: "unassigned", label: "Unassigned" },
              ...supportOptions.map((name) => ({ value: name, label: name })),
            ]}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Sales manager" compact>
          <DesignTicketSelect
            compact
            value={draft.sales}
            onChange={(sales) => setDraft((current) => ({ ...current, sales }))}
            options={[
              { value: "all", label: "All sales managers" },
              { value: "unassigned", label: "Unassigned" },
              ...salesOptions.map((name) => ({ value: name, label: name })),
            ]}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Region" compact>
          <DesignTicketSelect
            compact
            value={draft.region}
            onChange={(region) => setDraft((current) => ({ ...current, region }))}
            options={[
              { value: "all", label: "All regions" },
              { value: "unassigned", label: "Unassigned" },
              ...regionOptions.map((name) => ({ value: name, label: name })),
            ]}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Sign-off received" compact>
          <DesignTicketSelect
            compact
            value={draft.signOff}
            onChange={(signOff) => setDraft((current) => ({ ...current, signOff: signOff as SignOffFilter }))}
            options={[
              { value: "all", label: "Yes and no" },
              { value: "yes", label: "Yes" },
              { value: "no", label: "No" },
            ]}
          />
        </DesignTicketFilterField>
      </DesignTicketFilterBar>

      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {kpis.map((kpi, index) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: index * 0.04, ease: EASE }}
            className="rounded-xl border border-border/80 bg-card px-3 py-2.5 shadow-sm"
          >
            <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {kpi.label}
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums leading-none">{kpi.value}</div>
            <div className="mt-1 truncate text-[11px] text-muted-foreground">{kpi.hint}</div>
          </motion.div>
        ))}
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title="Accounts by Support 1"
          subtitle="Count of accounts in each status"
        >
          <GroupedStatusChart data={bySupport} />
        </ChartCard>
        <ChartCard title="Sign-off received" subtitle="Document uploaded on the account">
          <SignOffPanel
            yes={signOffYes}
            no={signOffNo}
            active={applied.signOff}
            onSelect={(signOff) => {
              setDraft((current) => ({ ...current, signOff }));
              setApplied((current) => ({ ...current, signOff }));
            }}
          />
        </ChartCard>
      </div>

      <div className="grid gap-3 xl:grid-cols-3">
        <ChartCard
          className="xl:col-span-2"
          title="Accounts by Sales manager"
          subtitle="Same status split as Support 1"
        >
          <GroupedStatusChart data={bySales} />
        </ChartCard>
        <ChartCard title="Status mix" subtitle="Share of filtered accounts">
          {statusMix.length === 0 ? (
            <EmptyChart />
          ) : (
            <div className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusMix}
                    dataKey="value"
                    nameKey="label"
                    innerRadius={62}
                    outerRadius={88}
                    paddingAngle={2}
                    isAnimationActive
                    animationDuration={500}
                    animationEasing="ease-out"
                  >
                    {statusMix.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      </div>

      <ChartCard title="Accounts by region" subtitle="Filtered account count">
        {byRegion.length === 0 ? (
          <EmptyChart />
        ) : (
          <div className="h-[280px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byRegion} layout="vertical" margin={{ left: 12, right: 24, top: 8, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="value" name="Accounts" fill="#009bff" radius={[0, 4, 4, 0]} maxBarSize={18} isAnimationActive animationDuration={500}>
                  <LabelList dataKey="value" position="right" style={{ fontSize: 11 }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>
    </motion.div>
  );
}

function ChartCard({
  title,
  subtitle,
  className,
  children,
}: {
  title: string;
  subtitle: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: TICKET_EASE }}
      className={cn("rounded-xl border border-border/80 bg-card p-3 shadow-sm", className)}
    >
      <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
      <p className="mb-2 text-[11px] text-muted-foreground">{subtitle}</p>
      {children}
    </motion.section>
  );
}

function GroupedStatusChart({ data }: { data: Record<string, string | number>[] }) {
  if (data.length === 0) return <EmptyChart />;
  const width = Math.max(640, data.length * 120);
  return (
    <div className="overflow-x-auto">
      <div style={{ width, height: 340 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 18, right: 8, left: 0, bottom: 56 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              interval={0}
              angle={-28}
              textAnchor="end"
              height={64}
              tick={{ fontSize: 11 }}
            />
            <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 11 }} />
            {STATUS_SERIES.map((series) => (
              <Bar
                key={series.key}
                dataKey={series.key}
                name={series.label}
                fill={series.color}
                radius={[3, 3, 0, 0]}
                maxBarSize={16}
                isAnimationActive
                animationDuration={550}
                animationEasing="ease-out"
              >
                <LabelList
                  dataKey={series.key}
                  position="top"
                  formatter={countLabel}
                  style={{ fontSize: 10, fill: "currentColor" }}
                />
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function SignOffPanel({
  yes,
  no,
  active,
  onSelect,
}: {
  yes: number;
  no: number;
  active: SignOffFilter;
  onSelect: (value: SignOffFilter) => void;
}) {
  const total = yes + no || 1;
  return (
    <div className="flex h-[280px] flex-col justify-center gap-3">
      <div className="h-3 overflow-hidden rounded-full bg-muted">
        <motion.div
          className="h-full bg-emerald-500"
          initial={{ width: 0 }}
          animate={{ width: `${Math.round((yes / total) * 100)}%` }}
          transition={{ duration: 0.55, ease: EASE }}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <SignOffButton
          label="Yes"
          value={yes}
          active={active === "yes"}
          tone="text-emerald-600 dark:text-emerald-400"
          onClick={() => onSelect(active === "yes" ? "all" : "yes")}
        />
        <SignOffButton
          label="No"
          value={no}
          active={active === "no"}
          tone="text-amber-600 dark:text-amber-400"
          onClick={() => onSelect(active === "no" ? "all" : "no")}
        />
      </div>
      <p className="text-center text-[11px] text-muted-foreground">
        Select Yes or No to filter every chart. Select it again to clear.
      </p>
    </div>
  );
}

function SignOffButton({
  label,
  value,
  active,
  tone,
  onClick,
}: {
  label: string;
  value: number;
  active: boolean;
  tone: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-xl border px-3 py-3 text-left transition-colors",
        active ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20" : "border-border/80 hover:border-primary/30",
      )}
    >
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums leading-none", tone)}>{value}</div>
    </button>
  );
}

function EmptyChart() {
  return (
    <div className="flex h-[220px] items-center justify-center text-sm text-muted-foreground">
      No accounts match these filters.
    </div>
  );
}
