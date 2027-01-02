import { createFileRoute, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Download, RefreshCw, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { CrmUsageAnalysis } from "@/components/crm/crm-usage-analysis";
import { CrmUsageExportModal } from "@/components/crm/crm-usage-export-modal";
import { DataTable } from "@/components/data-table";
import {
  DesignTicketDateField,
  DesignTicketFilterField,
  DesignTicketSelect,
} from "@/components/design-ticket/design-ticket-fields";
import { PageWrap } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { useSessionFilterState } from "@/hooks/use-session-filter";
import { getCrmUsageBoard, refreshCrmUsageAccount } from "@/lib/api";
import { crmAccountStatusLabel } from "@/lib/crm-account-status";
import { eachIsoDay, usageFocus, usageTag } from "@/lib/crm-usage";
import { filterCrmUsageExportRows } from "@/lib/crm-usage-export";
import { cn } from "@/lib/utils";
import type { CrmUsageBoard, CrmUsageBoardRow } from "@/types/crm-usage";

const usageSearchSchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const Route = createFileRoute("/crm/usage")({
  validateSearch: (search) => usageSearchSchema.parse(search),
  component: CrmUsageLayout,
});

type WindowId = "1" | "3" | "7" | "15" | "30" | "custom";
type CardId = "all" | "using" | "quiet" | "leads" | "error" | "disconnected" | "missing";
type UserGroupId = "all" | "0-5" | "6-10" | "11-20" | "21-50" | "51-100" | "100+";
type ConnectionFilter = "all" | "connected" | "disconnected";
type DateAppliesTo = "usage" | "onboarding";

export type CrmUsageFilters = {
  windowId: WindowId;
  from: string;
  to: string;
  card: CardId;
  statusFilter: string;
  managerFilter: string;
  support1Filter: string;
  support2Filter: string;
  userGroupFilter: UserGroupId;
  cityFilter: string;
  connectionFilter: ConnectionFilter;
  dateAppliesTo: DateAppliesTo;
  onboardingFrom: string;
  onboardingTo: string;
  query: string;
};

const initialRange = rangeFor(7);

export const CRM_USAGE_FILTER_DEFAULTS: CrmUsageFilters = {
  windowId: "7",
  from: initialRange.from,
  to: initialRange.to,
  card: "all",
  statusFilter: "all",
  managerFilter: "all",
  support1Filter: "all",
  support2Filter: "all",
  userGroupFilter: "all",
  cityFilter: "all",
  connectionFilter: "all",
  dateAppliesTo: "usage",
  onboardingFrom: "",
  onboardingTo: "",
  query: "",
};

const WINDOWS: { id: Exclude<WindowId, "custom">; label: string }[] = [
  { id: "1", label: "Today" },
  { id: "3", label: "3 days" },
  { id: "7", label: "7 days" },
  { id: "15", label: "15 days" },
  { id: "30", label: "30 days" },
];

const USER_GROUP_OPTIONS: { value: UserGroupId; label: string }[] = [
  { value: "all", label: "All user groups" },
  { value: "0-5", label: "0 – 5 users" },
  { value: "6-10", label: "6 – 10 users" },
  { value: "11-20", label: "11 – 20 users" },
  { value: "21-50", label: "21 – 50 users" },
  { value: "51-100", label: "51 – 100 users" },
  { value: "100+", label: "100+ users" },
];

const CONNECTION_OPTIONS: { value: ConnectionFilter; label: string }[] = [
  { value: "all", label: "All connections" },
  { value: "connected", label: "Connected" },
  { value: "disconnected", label: "Not connected" },
];

const DATE_APPLIES_TO_OPTIONS: { value: DateAppliesTo; label: string }[] = [
  { value: "usage", label: "Usage window" },
  { value: "onboarding", label: "Onboarding date" },
];

function matchesOnboardingDate(startDate: string, fromDate: string, toDate: string) {
  if (!fromDate && !toDate) return true;
  const day = startDate.slice(0, 10);
  if (!day) return false;
  if (fromDate && day < fromDate) return false;
  if (toDate && day > toDate) return false;
  return true;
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

function managerFilterOptions(values: string[], allLabel: string) {
  const names = [...new Set(values.map((value) => value.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
  return [
    { value: "all", label: allLabel },
    { value: "unassigned", label: "Unassigned" },
    ...names.map((name) => ({ value: name, label: name })),
  ];
}

function matchesManagerFilter(value: string | undefined, filter: string) {
  const assigned = value?.trim() || "";
  if (filter === "all") return true;
  if (filter === "unassigned") return !assigned;
  return assigned === filter;
}

function isoDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function rangeFor(days: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  return { from: isoDate(start), to: isoDate(end) };
}

function windowIdForRange(from: string, to: string): WindowId {
  for (const item of WINDOWS) {
    const range = rangeFor(Number(item.id));
    if (range.from === from && range.to === to) return item.id;
  }
  return "custom";
}

const KPI_TONE: Record<CardId, string> = {
  all: "tone-brand",
  using: "tone-ok",
  quiet: "tone-risk",
  leads: "tone-warn",
  missing: "tone-warn",
  error: "tone-risk",
  disconnected: "tone-muted",
};

function shareOf(value: number, total: number) {
  if (total <= 0) return "0%";
  const pct = Math.round((value / total) * 1000) / 10;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

function formatCount(value: number) {
  return value.toLocaleString("en-IN");
}

function countCell(value: number) {
  const missing = value < 0;
  return (
    <span className={cn("usage-metric", (missing || value === 0) && "is-zero")}>
      {missing ? "—" : formatCount(value)}
    </span>
  );
}

function usageVisual(tag: string) {
  if (tag === "Calls + CRM" || tag === "Using CRM") return "is-ok";
  if (tag === "Leads only" || tag === "Calls only") return "is-warn";
  if (tag === "No CRM activity" || tag === "API error") return "is-risk";
  return "is-muted";
}

function stageClass(status: string) {
  if (status === "live" || status === "active") return "is-live";
  if (status === "onboarding") return "is-onboarding";
  if (status === "suspended" || status === "suspend_and_close" || status === "inactive" || status === "closed") {
    return "is-risk";
  }
  return "";
}

function optionLabel(options: { value: string; label: string }[], value: string) {
  return options.find((item) => item.value === value)?.label ?? value;
}

function needsFill(row: CrmUsageBoardRow) {
  return row.connected && (row.savedDays < row.expectedDays || row.failedDays > 0);
}

function CrmUsageLayout() {
  const isDetail = useRouterState({
    select: (s) => s.location.pathname.startsWith("/crm/usage/") && s.location.pathname !== "/crm/usage",
  });
  if (isDetail) return <Outlet />;
  return <CrmUsagePage />;
}

function CrmUsagePage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const reduceMotion = useReducedMotion();

  const [filters, setFilters] = useSessionFilterState<CrmUsageFilters>(
    "crm.usage.list",
    CRM_USAGE_FILTER_DEFAULTS,
  );

  const {
    windowId,
    from,
    to,
    card,
    statusFilter,
    managerFilter,
    support1Filter,
    support2Filter,
    userGroupFilter,
    cityFilter,
    connectionFilter,
    dateAppliesTo,
    onboardingFrom,
    onboardingTo,
    query,
  } = filters;
  const datesApplyToOnboarding = dateAppliesTo === "onboarding";
  const dateFromValue = datesApplyToOnboarding ? onboardingFrom : from;
  const dateToValue = datesApplyToOnboarding ? onboardingTo : to;

  const [board, setBoard] = useState<CrmUsageBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [filling, setFilling] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [tableSort, setTableSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  const [pageTab, setPageTab] = useState<"list" | "analysis">("list");

  const appliedSearch = useRef("");

  // Apply dates from the URL only when those search params change, so a later
  // From/To edit is not overwritten by the previous account-detail range.
  useEffect(() => {
    const key = search.from && search.to ? `${search.from}|${search.to}` : "";
    if (key && appliedSearch.current !== key) {
      appliedSearch.current = key;
      if (search.from !== from || search.to !== to) {
        setFilters({
          from: search.from,
          to: search.to,
          windowId: windowIdForRange(search.from, search.to),
        });
      }
      return;
    }
    if (!key) appliedSearch.current = "";
    if (windowId !== "custom") {
      const expected = rangeFor(Number(windowId));
      if (to !== expected.to || from !== expected.from) {
        setFilters({
          from: expected.from,
          to: expected.to,
        });
      }
    }
  }, [search.from, search.to, windowId, from, to, setFilters]);

  useEffect(() => {
    if (!from || !to) return;
    if (search.from === from && search.to === to) return;
    void navigate({
      to: "/crm/usage",
      search: { from, to },
      replace: true,
    });
  }, [from, to, navigate, search.from, search.to]);

  const load = useCallback(async (range: { from: string; to: string }) => {
    setLoading(true);
    try {
      const next = await getCrmUsageBoard({ data: range });
      setBoard(next);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load saved usage");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!from || !to) return;
    if (from > to) {
      toast.error("Start date must be on or before the end date");
      return;
    }
    if (eachIsoDay(from, to).length > 92) {
      toast.error("Choose 92 days or fewer");
      return;
    }
    void load({ from, to });
  }, [from, to, load]);

  const hasActiveFilters = Boolean(
    card !== "all" ||
      statusFilter !== "all" ||
      managerFilter !== "all" ||
      support1Filter !== "all" ||
      support2Filter !== "all" ||
      userGroupFilter !== "all" ||
      cityFilter !== "all" ||
      connectionFilter !== "all" ||
      Boolean(onboardingFrom || onboardingTo) ||
      query.trim() !== "" ||
      windowId !== "7",
  );

  const clearFilters = useCallback(() => {
    const fresh7 = rangeFor(7);
    setFilters({
      windowId: "7",
      from: fresh7.from,
      to: fresh7.to,
      card: "all",
      statusFilter: "all",
      managerFilter: "all",
      support1Filter: "all",
      support2Filter: "all",
      userGroupFilter: "all",
      cityFilter: "all",
      connectionFilter: "all",
      dateAppliesTo: "usage",
      onboardingFrom: "",
      onboardingTo: "",
      query: "",
    });
  }, [setFilters]);

  const rows = board?.rows ?? [];
  const statusOptions = useMemo(() => {
    const values = [...new Set(rows.map((row) => row.status))].sort();
    return [
      { value: "all", label: "All statuses" },
      ...values.map((status) => ({ value: status, label: crmAccountStatusLabel(status) })),
    ];
  }, [rows]);
  const managerOptions = useMemo(
    () => managerFilterOptions(rows.map((row) => row.salesManagerName), "All sales managers"),
    [rows],
  );
  const support1Options = useMemo(
    () => managerFilterOptions(rows.map((row) => row.supportManager1), "All Support 1"),
    [rows],
  );
  const support2Options = useMemo(
    () => managerFilterOptions(rows.map((row) => row.supportManager2), "All Support 2"),
    [rows],
  );
  const cityOptions = useMemo(() => {
    const cities = [...new Set(rows.map((row) => row.city.trim()).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    );
    return [
      { value: "all", label: "All cities" },
      { value: "unassigned", label: "No city" },
      ...cities.map((city) => ({ value: city, label: city })),
    ];
  }, [rows]);

  const filtered = rows.filter((row) => {
    if (statusFilter !== "all" && row.status !== statusFilter) return false;
    if (!matchesManagerFilter(row.salesManagerName, managerFilter)) return false;
    if (!matchesManagerFilter(row.supportManager1, support1Filter)) return false;
    if (!matchesManagerFilter(row.supportManager2, support2Filter)) return false;
    if (!matchesUserGroup(row.licensedUsers, userGroupFilter)) return false;
    if (cityFilter === "unassigned" && row.city.trim()) return false;
    if (cityFilter !== "all" && cityFilter !== "unassigned" && row.city.trim() !== cityFilter) {
      return false;
    }
    if (connectionFilter === "connected" && !row.connected) return false;
    if (connectionFilter === "disconnected" && row.connected) return false;
    if (!matchesOnboardingDate(row.startDate, onboardingFrom, onboardingTo)) return false;
    return true;
  });

  const counts = {
    all: filtered.length,
    using: filtered.filter((row) => row.summary?.ok && row.summary.hasCrmActivity).length,
    quiet: filtered.filter((row) => row.summary?.ok && !row.summary.hasCrmActivity).length,
    leads: filtered.filter((row) => row.summary?.ok && row.summary.leadOnly).length,
    error: filtered.filter((row) => row.summary && !row.summary.ok).length,
    disconnected: filtered.filter((row) => !row.connected).length,
    missing: filtered.filter(needsFill).length,
  };

  const visible = filtered.filter((row) => {
    if (card === "using") return Boolean(row.summary?.ok && row.summary.hasCrmActivity);
    if (card === "quiet") return Boolean(row.summary?.ok && !row.summary.hasCrmActivity);
    if (card === "leads") return Boolean(row.summary?.ok && row.summary.leadOnly);
    if (card === "error") return Boolean(row.summary && !row.summary.ok);
    if (card === "disconnected") return !row.connected;
    if (card === "missing") return needsFill(row);
    return true;
  });

  const tableRows = visible.map((row) => ({
    ...row,
    tag: row.summary ? usageTag(row.summary) : row.connected ? "Not saved" : "Not connected",
    focus: !row.connected
      ? "No Buildesk dashboard key on this account."
      : row.summary
        ? usageFocus(row.summary, row.licensedUsers)
        : "No saved days in this window. The nightly job stores yesterday. Fill missing days to load this range.",
    leads: row.summary?.ok ? row.summary.leads : -1,
    followups: row.summary?.ok ? row.summary.followups : -1,
    bookings: row.summary?.ok && row.summary.bookings != null ? row.summary.bookings : -1,
    siteVisits: row.summary?.ok ? row.summary.visitsConducted : -1,
    visitsScheduled: row.summary?.ok ? row.summary.visitsScheduled : -1,
    calls: row.summary?.ok ? row.summary.calls : -1,
    activeUsers: row.summary?.ok ? row.summary.activeUsers : -1,
  }));

  async function fillMissing() {
    if (from > to) {
      toast.error("Start date must be on or before the end date");
      return;
    }
    const targets = rows.filter(needsFill);
    if (!targets.length) {
      toast.success("This window is already saved");
      return;
    }
    setFilling(true);
    setProgress({ done: 0, total: targets.length });
    const slices: { from: string; to: string }[] = [];
    const days = eachIsoDay(from, to);
    for (let index = 0; index < days.length; index += 5) {
      const slice = days.slice(index, index + 5);
      slices.push({ from: slice[0], to: slice[slice.length - 1] });
    }
    try {
      for (let index = 0; index < targets.length; index += 1) {
        for (const slice of slices) {
          await refreshCrmUsageAccount({
            data: { accountId: targets[index].id, ...slice, force: false },
          });
        }
        setProgress({ done: index + 1, total: targets.length });
      }
      await load({ from, to });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not fill missing days");
      await load({ from, to });
    } finally {
      setFilling(false);
    }
  }

  const cards: { id: CardId; label: string; value: number }[] = [
    { id: "all", label: "Accounts", value: counts.all },
    { id: "using", label: "Using CRM", value: counts.using },
    { id: "quiet", label: "No CRM activity", value: counts.quiet },
    { id: "leads", label: "Leads only", value: counts.leads },
    { id: "missing", label: "Missing days", value: counts.missing },
    { id: "error", label: "Account suspended", value: counts.error },
    { id: "disconnected", label: "Not connected", value: counts.disconnected },
  ];

  const sortedRows = useMemo(() => {
    if (tableSort) {
      const sign = tableSort.dir === "asc" ? 1 : -1;
      return [...tableRows].sort((a, b) => {
        const av = (a as Record<string, unknown>)[tableSort.key];
        const bv = (b as Record<string, unknown>)[tableSort.key];
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * sign;
        return (
          String(av ?? "").localeCompare(String(bv ?? ""), undefined, {
            numeric: true,
            sensitivity: "base",
          }) * sign
        );
      });
    }
    return tableRows;
  }, [tableRows, tableSort]);

  const exportRows = useMemo(() => filterCrmUsageExportRows(sortedRows, query), [sortedRows, query]);

  const filterChips: { id: string; label: string; patch: Partial<CrmUsageFilters> }[] = [];
  if (query.trim()) filterChips.push({ id: "query", label: `Search: ${query.trim()}`, patch: { query: "" } });
  if (windowId === "custom") {
    const fresh = rangeFor(7);
    filterChips.push({
      id: "dates",
      label: `${from} – ${to}`,
      patch: { windowId: "7", from: fresh.from, to: fresh.to, card: "all" },
    });
  }
  if (statusFilter !== "all") {
    filterChips.push({
      id: "status",
      label: optionLabel(statusOptions, statusFilter),
      patch: { statusFilter: "all" },
    });
  }
  if (managerFilter !== "all") {
    filterChips.push({
      id: "sales",
      label: optionLabel(managerOptions, managerFilter),
      patch: { managerFilter: "all" },
    });
  }
  if (support1Filter !== "all") {
    filterChips.push({
      id: "support1",
      label: optionLabel(support1Options, support1Filter),
      patch: { support1Filter: "all" },
    });
  }
  if (support2Filter !== "all") {
    filterChips.push({
      id: "support2",
      label: optionLabel(support2Options, support2Filter),
      patch: { support2Filter: "all" },
    });
  }
  if (userGroupFilter !== "all") {
    filterChips.push({
      id: "users",
      label: optionLabel(USER_GROUP_OPTIONS, userGroupFilter),
      patch: { userGroupFilter: "all" },
    });
  }
  if (cityFilter !== "all") {
    filterChips.push({
      id: "city",
      label: optionLabel(cityOptions, cityFilter),
      patch: { cityFilter: "all" },
    });
  }
  if (connectionFilter !== "all") {
    filterChips.push({
      id: "connection",
      label: optionLabel(CONNECTION_OPTIONS, connectionFilter),
      patch: { connectionFilter: "all" },
    });
  }
  if (onboardingFrom || onboardingTo) {
    filterChips.push({
      id: "onboarding",
      label: `Onboarding ${onboardingFrom || "…"} – ${onboardingTo || "…"}`,
      patch: { dateAppliesTo: "usage", onboardingFrom: "", onboardingTo: "" },
    });
  }

  const drawerFilters =
    Number(statusFilter !== "all") +
    Number(managerFilter !== "all") +
    Number(support1Filter !== "all") +
    Number(support2Filter !== "all") +
    Number(userGroupFilter !== "all") +
    Number(cityFilter !== "all") +
    Number(connectionFilter !== "all") +
    Number(Boolean(onboardingFrom || onboardingTo)) +
    Number(windowId === "custom");

  function openAccount(accountId: string) {
    void navigate({
      to: "/crm/usage/$accountId",
      params: { accountId },
      search: { from, to },
    });
  }

  return (
    <PageWrap className="usage-page">
      <header className="usage-head">
        <div className="usage-head-title">
          <h1>Usage</h1>
        </div>
        <div className="usage-head-actions">
          <button type="button" className="usage-export" onClick={() => setExportOpen(true)} disabled={loading}>
            <Download className="h-4 w-4" />
            Export Report
          </button>
          <button type="button" className="usage-fill" onClick={() => void fillMissing()} disabled={filling || loading}>
            <RefreshCw className={cn("h-4 w-4", filling && "usage-spin")} />
            {filling ? `${progress.done}/${progress.total}` : "Fill missing days"}
          </button>
        </div>
      </header>

      <div
        className="mt-3 flex items-end gap-6 border-b border-border"
        role="tablist"
        aria-label="Usage views"
      >
        {(
          [
            { id: "list", label: "Usage List" },
            { id: "analysis", label: "CRM Usage Analysis" },
          ] as const
        ).map((tab) => {
          const active = pageTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setPageTab(tab.id)}
              className={cn(
                "relative -mb-px pb-2 text-sm leading-none transition-colors",
                active ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
              {active ? (
                <motion.span
                  layoutId="crm-usage-view-tab"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                  transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                />
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="usage-toolbar">
        <div className="usage-windows" role="tablist" aria-label="Usage window">
          {[...WINDOWS, { id: "custom" as const, label: "Custom range" }].map((item) => {
            const on = windowId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={cn("usage-window", on && "is-on")}
                onClick={() => {
                  if (item.id === "custom") {
                    setFilters({ windowId: "custom", card: "all" });
                    setFiltersOpen(true);
                    return;
                  }
                  const next = rangeFor(Number(item.id));
                  setFilters({
                    windowId: item.id,
                    from: next.from,
                    to: next.to,
                    card: "all",
                  });
                }}
              >
                {on ? (
                  <motion.span
                    layoutId="usage-window-pill"
                    className="usage-window-slide"
                    transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  />
                ) : null}
                <span className="usage-window-label">{item.label}</span>
              </button>
            );
          })}
        </div>
        {pageTab === "list" ? (
          <div className="usage-search">
            <input
              value={query}
              onChange={(event) => setFilters({ query: event.target.value })}
              placeholder="Search account, user ID, city, sales, or support..."
              aria-label="Search accounts"
            />
            {query ? (
              <button type="button" onClick={() => setFilters({ query: "" })} title="Clear search">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          className="usage-filter-btn"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
          Filters
          {drawerFilters > 0 ? <span className="usage-count">{drawerFilters}</span> : null}
        </button>
        {hasActiveFilters ? (
          <button type="button" className="usage-reset" onClick={clearFilters}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        ) : null}
        {filterChips.length > 0 ? (
          <div className="usage-chips">
            {filterChips.map((chip) => (
              <button key={chip.id} type="button" className="usage-chip-btn" onClick={() => setFilters(chip.patch)}>
                {chip.label}
                <X className="h-3 w-3" />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className={cn("usage-drawer", filtersOpen && "is-open")} {...(!filtersOpen ? { inert: true } : {})}>
        <div className="usage-drawer-inner">
          <div className="usage-filters">
        <DesignTicketDateField
          compact
          label="From"
          value={dateFromValue}
          onChange={(value) => {
            if (datesApplyToOnboarding) {
              setFilters({ onboardingFrom: value });
              return;
            }
            setFilters({
              windowId: "custom",
              from: value,
            });
          }}
        />
        <DesignTicketDateField
          compact
          label="To"
          value={dateToValue}
          onChange={(value) => {
            if (datesApplyToOnboarding) {
              setFilters({ onboardingTo: value });
              return;
            }
            setFilters({
              windowId: "custom",
              to: value,
            });
          }}
        />
        <DesignTicketFilterField label="Date applies to" compact>
          <DesignTicketSelect
            compact
            value={dateAppliesTo}
            onChange={(value) => {
              if (value === "onboarding") {
                setFilters({
                  dateAppliesTo: "onboarding",
                  onboardingFrom: onboardingFrom || from,
                  onboardingTo: onboardingTo || to,
                });
                return;
              }
              setFilters({ dateAppliesTo: "usage" });
            }}
            options={DATE_APPLIES_TO_OPTIONS}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Status" compact>
          <DesignTicketSelect
            compact
            value={statusFilter}
            onChange={(val) => setFilters({ statusFilter: val })}
            options={statusOptions}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Sales manager" compact>
          <DesignTicketSelect
            compact
            value={managerFilter}
            onChange={(val) => setFilters({ managerFilter: val })}
            options={managerOptions}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Support 1" compact>
          <DesignTicketSelect
            compact
            value={support1Filter}
            onChange={(val) => setFilters({ support1Filter: val })}
            options={support1Options}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Support 2" compact>
          <DesignTicketSelect
            compact
            value={support2Filter}
            onChange={(val) => setFilters({ support2Filter: val })}
            options={support2Options}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="User group" compact>
          <DesignTicketSelect
            compact
            value={userGroupFilter}
            onChange={(value) => setFilters({ userGroupFilter: value as UserGroupId })}
            options={USER_GROUP_OPTIONS}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="City" compact>
          <DesignTicketSelect
            compact
            value={cityFilter}
            onChange={(val) => setFilters({ cityFilter: val })}
            options={cityOptions}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Connection" compact>
          <DesignTicketSelect
            compact
            value={connectionFilter}
            onChange={(value) => setFilters({ connectionFilter: value as ConnectionFilter })}
            options={CONNECTION_OPTIONS}
          />
        </DesignTicketFilterField>
          </div>
        </div>
      </div>

      <AnimatePresence mode="wait" initial={false}>
      {pageTab === "analysis" ? (
        <motion.div
          key="analysis"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <CrmUsageAnalysis
            rows={rows}
            loading={loading}
            from={from}
            to={to}
            onOpenAccount={openAccount}
          />
        </motion.div>
      ) : (
        <motion.div
          key="list"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
      <div className="usage-kpis">
        {cards.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setFilters({ card: item.id })}
            className={cn("usage-kpi", KPI_TONE[item.id], card === item.id && "is-on")}
          >
            <span className="usage-kpi-label">{item.label}</span>
            <span className="usage-kpi-main">
              <span className="usage-kpi-value">{loading ? "—" : item.value}</span>
              <span className="usage-kpi-badge">{loading ? "—" : shareOf(item.value, counts.all)}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="usage-table">
      <DataTable
        key={tableSort ? `${tableSort.key}:${tableSort.dir}` : "board"}
        data={sortedRows}
        density="compact"
        layout="fixed"
        hideSearch
        searchQuery={query}
        searchKeys={[
          "name",
          "userId",
          "salesManagerName",
          "supportManager1",
          "supportManager2",
          "city",
          "tag",
          "focus",
        ]}
        getRowId={(row) => row.id}
        sortKey={tableSort?.key ?? null}
        sortDir={tableSort?.dir ?? "asc"}
        onSortChange={(key, dir) => setTableSort({ key, dir })}
        onRowClick={(row) => openAccount(row.id)}
        emptyState={
          <div className="flex flex-col items-center justify-center px-3 py-8 text-center text-sm text-muted-foreground">
            <p>{loading ? "Loading saved usage…" : "No accounts match these filters."}</p>
            {!loading && hasActiveFilters ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={clearFilters}
                className="mt-3 h-8 gap-1.5 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Clear filters
              </Button>
            ) : null}
          </div>
        }
        columns={[
          {
            key: "name",
            header: "Account",
            sortable: true,
            className: "w-[22%]",
            render: (row) => {
              const coverage = row.expectedDays > 0 ? Math.min(100, Math.round((row.savedDays / row.expectedDays) * 100)) : 0;
              const complete = row.expectedDays > 0 && row.savedDays >= row.expectedDays && row.failedDays === 0;
              const licensed = row.licensedUsers || 0;
              const detail = [
                row.city,
                row.salesManagerName,
                row.supportManager1 ? `S1 ${row.supportManager1}` : "",
                row.supportManager2 ? `S2 ${row.supportManager2}` : "",
                `${licensed} users`,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <div className="min-w-0">
                  <div className="usage-account" title={row.userId ? `${row.name} · ${row.userId}` : row.name}>
                    <span>{row.name}</span>
                    {row.userId ? <span className="usage-account-id">{row.userId}</span> : null}
                  </div>
                  <div className="usage-meta" title={detail}>
                    <span className={stageClass(row.status)}>{crmAccountStatusLabel(row.status)}</span>
                    {detail ? <span className="usage-meta-rest">{detail}</span> : null}
                  </div>
                  <div className={cn("usage-coverage", !complete && "is-gap")}>
                    <div className="usage-coverage-track">
                      <div className="usage-coverage-fill" style={{ width: `${coverage}%` }} />
                    </div>
                    <span className="usage-coverage-label">
                      {row.savedDays}/{row.expectedDays}
                    </span>
                  </div>
                  <div className="usage-phone">
                    <span>
                      Calls {row.calls >= 0 ? formatCount(row.calls) : "—"}
                    </span>
                    <p>{row.focus}</p>
                  </div>
                </div>
              );
            },
          },
          {
            key: "activeUsers",
            header: "Users",
            sortable: true,
            className: "usage-num w-[8%]",
            render: (row) => {
              const licensed = row.licensedUsers || 0;
              const active = row.activeUsers;
              if (active < 0) return <span className="usage-metric is-zero">—</span>;
              const fill = licensed > 0 ? Math.min(100, Math.round((active / licensed) * 100)) : 0;
              return (
                <span
                  className={cn("usage-users", active === 0 && "is-zero")}
                  style={{ "--usage-fill": `${fill}%` } as CSSProperties}
                >
                  <b>
                    {active}/{licensed || "—"}
                  </b>
                </span>
              );
            },
          },
          {
            key: "leads",
            header: "Leads",
            sortable: true,
            className: "usage-num w-[7%]",
            render: (row) => countCell(row.leads),
          },
          {
            key: "followups",
            header: "Follow-ups",
            sortable: true,
            className: "usage-num w-[9%]",
            render: (row) => countCell(row.followups),
          },
          {
            key: "bookings",
            header: "Bookings",
            sortable: true,
            className: "usage-num w-[8%]",
            render: (row) => countCell(row.bookings),
          },
          {
            key: "siteVisits",
            header: "Site visits",
            sortable: true,
            className: "usage-num w-[8%]",
            render: (row) => (
              <span title={row.visitsScheduled >= 0 ? `${row.visitsScheduled} scheduled` : undefined}>
                {countCell(row.siteVisits)}
              </span>
            ),
          },
          {
            key: "calls",
            header: "Calls",
            sortable: true,
            className: "usage-num w-[8%]",
            render: (row) => countCell(row.calls),
          },
          {
            key: "tag",
            header: "Status",
            sortable: true,
            className: "w-[14%]",
            render: (row) => (
              <span className={cn("usage-pill", usageVisual(row.tag))}>
                <i />
                {row.tag}
              </span>
            ),
          },
          {
            key: "focus",
            header: "Customer success",
            className: "w-[16%]",
            render: (row) => (
              <div className={cn("usage-insight", usageVisual(row.tag))}>
                <p>{row.focus}</p>
                <button
                  type="button"
                  className="usage-logs"
                  onClick={(event) => {
                    event.stopPropagation();
                    openAccount(row.id);
                  }}
                >
                  View logs
                </button>
              </div>
            ),
          },
        ]}
      />
      </div>
        </motion.div>
      )}
      </AnimatePresence>
      <CrmUsageExportModal
        open={exportOpen}
        onOpenChange={setExportOpen}
        rows={exportRows}
        range={{ from, to }}
      />
    </PageWrap>
  );
}
