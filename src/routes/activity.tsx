import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Search } from "lucide-react";
import { useMemo, useRef, useState } from "react";

import { DataTable } from "@/components/data-table";
import {
  DesignTicketDateField,
  DesignTicketFilterField,
  DesignTicketSelect,
} from "@/components/design-ticket/design-ticket-fields";
import { DesignTicketFilterBar } from "@/components/design-ticket/design-ticket-shared";
import { EmptyState } from "@/components/empty-state";
import { PageWrap } from "@/components/page-header";
import { Pill } from "@/components/status-pill";
import {
  ERP_ACTIVITY_CATEGORY_LABEL,
  ERP_ACTIVITY_STATUS_LABEL,
  buildErpActivityFeed,
  filterErpActivityItems,
  type ErpActivityCategory,
  type ErpActivityDateRange,
  type ErpActivityItem,
} from "@/lib/erp-activity-feed";
import { cn, formatDate, formatTime } from "@/lib/utils";
import {
  useActivityStore,
  useClientVisitStore,
  useCompanyStore,
  useErpMeetingStore,
  useErpTaskStore,
  useProjectStore,
  useTicketStore,
  useUserStore,
} from "@/stores";
import type { ActivityKind } from "@/types";

export const Route = createFileRoute("/activity")({
  component: ErpActivityPage,
});

const CHIPS = [
  { id: "all", label: "All" },
  { id: "meeting", label: "Meetings" },
  { id: "task", label: "Tasks" },
  { id: "visit", label: "Visits" },
  { id: "ticket", label: "Tickets" },
  { id: "tracker", label: "Tracker" },
] as const satisfies ReadonlyArray<{ id: ErpActivityCategory; label: string }>;

const KIND_TONE: Record<ActivityKind, "success" | "warning" | "danger" | "muted"> = {
  success: "success",
  warning: "warning",
  danger: "danger",
  info: "muted",
};

function openItem(item: ErpActivityItem, navigate: ReturnType<typeof useNavigate>) {
  if (item.category === "meeting") {
    void navigate({ to: "/meetings", search: { meetingId: item.entityId } });
    return;
  }
  if (item.category === "task") {
    void navigate({ to: "/tasks", search: { taskId: item.entityId } });
    return;
  }
  if (item.category === "visit") {
    void navigate({ to: "/client-visits", search: { visitId: item.entityId } });
    return;
  }
  if (item.category === "ticket") {
    void navigate({ to: "/tickets/$ticketId", params: { ticketId: item.entityId } });
    return;
  }
  if (item.companyId) {
    void navigate({
      to: "/companies/$companyId",
      params: { companyId: item.companyId },
      search: { tab: "History" },
    });
  }
}

function ErpActivityPage() {
  const navigate = useNavigate();
  const tableRef = useRef<HTMLDivElement>(null);
  const companies = useCompanyStore((s) => s.companies);
  const users = useUserStore((s) => s.users);
  const meetings = useErpMeetingStore((s) => s.meetings);
  const tasks = useErpTaskStore((s) => s.tasks);
  const visits = useClientVisitStore((s) => s.visits);
  const tickets = useTicketStore((s) => s.tickets);
  const activities = useActivityStore((s) => s.activities);
  const projects = useProjectStore((s) => s.projects);

  const [tableSearch, setTableSearch] = useState("");
  const [category, setCategory] = useState<ErpActivityCategory>("all");
  const [kind, setKind] = useState<ActivityKind | "all">("all");
  const [companyFilter, setCompanyFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");
  const [dateRange, setDateRange] = useState<ErpActivityDateRange>("30d");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const items = useMemo(() => {
    const projectCompanyId = new Map(projects.map((project) => [project.id, project.companyId]));
    return buildErpActivityFeed({
      companies: companies.map((company) => ({ id: company.id, name: company.name })),
      users: users.map((user) => ({ id: user.id, name: user.name })),
      meetings,
      tasks,
      visits,
      tickets,
      activities,
      projectCompanyId,
    });
  }, [companies, users, meetings, tasks, visits, tickets, activities, projects]);

  const toolbarFilters = useMemo(
    () => ({
      kind,
      query: tableSearch,
      companyId: companyFilter,
      user: userFilter,
      dateRange: (dateFrom || dateTo ? "all" : dateRange) as ErpActivityDateRange,
      dateFrom,
      dateTo,
    }),
    [kind, tableSearch, companyFilter, userFilter, dateRange, dateFrom, dateTo],
  );

  const toolbarScoped = useMemo(
    () => filterErpActivityItems(items, { category: "all", ...toolbarFilters }),
    [items, toolbarFilters],
  );
  const filtered = useMemo(
    () => filterErpActivityItems(items, { category, ...toolbarFilters }),
    [items, category, toolbarFilters],
  );
  const last7DaysCount = useMemo(
    () =>
      filterErpActivityItems(items, {
        category: "all",
        kind,
        query: tableSearch,
        companyId: companyFilter,
        user: userFilter,
        dateRange: "7d",
      }).length,
    [items, kind, tableSearch, companyFilter, userFilter],
  );

  const userOptions = useMemo(() => {
    return [...new Set(items.map((item) => item.who).filter((name) => name && name !== "Unassigned"))].sort((a, b) =>
      a.localeCompare(b),
    );
  }, [items]);

  const activeFilterCount = [
    category !== "all",
    kind !== "all",
    companyFilter !== "all",
    userFilter !== "all",
    dateRange !== "30d",
    Boolean(dateFrom),
    Boolean(dateTo),
  ].filter(Boolean).length;

  function clearFilters() {
    setTableSearch("");
    setCategory("all");
    setKind("all");
    setCompanyFilter("all");
    setUserFilter("all");
    setDateRange("30d");
    setDateFrom("");
    setDateTo("");
  }

  return (
    <PageWrap compact flushTop>
      <div className="mb-0 border-b border-border pb-2 pt-1">
        <div className="min-w-0">
          <h1 className="text-base font-medium tracking-tight">Activity history</h1>
          <p className="text-xs text-muted-foreground">
            {filtered.length} {filtered.length === 1 ? "activity" : "activities"} · ERP companies only
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Activity categories"
          className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-7"
        >
          {CHIPS.map((chip) => {
            const active = category === chip.id;
            const count =
              chip.id === "all" ? toolbarScoped.length : toolbarScoped.filter((item) => item.category === chip.id).length;
            return (
              <button
                key={chip.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCategory(chip.id)}
                className={cn(
                  "flex min-h-[3.25rem] min-w-0 flex-col justify-center rounded-lg border bg-card px-2.5 py-2 text-left shadow-sm transition-all",
                  "hover:border-primary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                  active ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20" : "border-border/80",
                )}
              >
                <span className="truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                  {chip.label}
                </span>
                <span className="mt-1 text-lg font-semibold tabular-nums leading-none">{count}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setDateRange("7d");
              setDateFrom("");
              setDateTo("");
            }}
            className={cn(
              "flex min-h-[3.25rem] min-w-0 flex-col justify-center rounded-lg border bg-card px-2.5 py-2 text-left shadow-sm",
              dateRange === "7d" && !dateFrom && !dateTo
                ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20"
                : "border-border/80",
            )}
          >
            <span className="truncate text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Last 7 days
            </span>
            <span className="mt-1 text-lg font-semibold tabular-nums leading-none text-primary">{last7DaysCount}</span>
          </button>
        </div>
      </div>

      <div className="-mx-3 sm:-mx-4 lg:-mx-5">
        <div className="px-3 sm:px-4 lg:px-5">
          <DesignTicketFilterBar
            variant="inline"
            compact
            className="xl:grid-cols-5"
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
            onApply={() => tableRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" })}
            resultCount={filtered.length}
            resultLabel={filtered.length === 1 ? "activity" : "activities"}
            trailing={
              <div className="relative min-w-[140px] flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={tableSearch}
                  onChange={(event) => setTableSearch(event.target.value)}
                  placeholder="Search activity, company, user…"
                  aria-label="Search activity"
                  className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs outline-none focus:ring-2 focus:ring-ring/40"
                />
              </div>
            }
          >
            <DesignTicketFilterField label="Company" compact>
              <DesignTicketSelect
                compact
                value={companyFilter}
                onChange={setCompanyFilter}
                options={[
                  { value: "all", label: "All companies" },
                  ...companies.map((company) => ({ value: company.id, label: company.name })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="User" compact>
              <DesignTicketSelect
                compact
                value={userFilter}
                onChange={setUserFilter}
                options={[
                  { value: "all", label: "All users" },
                  { value: "unassigned", label: "Unassigned" },
                  ...userOptions.map((name) => ({ value: name, label: name })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Status" compact>
              <DesignTicketSelect
                compact
                value={kind}
                onChange={(value) => setKind(value as ActivityKind | "all")}
                options={[
                  { value: "all", label: "All statuses" },
                  ...Object.entries(ERP_ACTIVITY_STATUS_LABEL).map(([value, label]) => ({ value, label })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Quick range" compact>
              <DesignTicketSelect
                compact
                value={dateRange}
                onChange={(value) => setDateRange(value as ErpActivityDateRange)}
                options={[
                  { value: "7d", label: "Last 7 days" },
                  { value: "30d", label: "Last 30 days" },
                  { value: "90d", label: "Last 90 days" },
                  { value: "all", label: "All time" },
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketDateField compact label="From" value={dateFrom} onChange={setDateFrom} placeholder="From" />
            <DesignTicketDateField compact label="To" value={dateTo} onChange={setDateTo} placeholder="To" />
          </DesignTicketFilterBar>
        </div>

        <div ref={tableRef} className="min-w-0">
          {filtered.length === 0 ? (
            <div className="px-3 sm:px-4 lg:px-5">
              <EmptyState
                title="No activity matches your filters"
                description="ERP meetings, tasks, visits, tickets, and tracker updates appear here. CRM account activity stays on the CRM activity page."
                actionLabel={activeFilterCount > 0 || tableSearch ? "Clear filters" : undefined}
                onAction={activeFilterCount > 0 || tableSearch ? clearFilters : undefined}
              />
            </div>
          ) : (
            <motion.div
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="bg-card [&_tbody_tr]:bg-card [&_thead]:bg-card"
            >
              <DataTable
                flush
                data={filtered}
                hideSearch
                pageSize={25}
                density="compact"
                initialSortKey="createdAt"
                initialSortDir="desc"
                getRowId={(row) => row.id}
                onRowClick={(row) => openItem(row, navigate)}
                columns={[
                  {
                    key: "createdAt",
                    header: "When",
                    sortable: true,
                    render: (row) => (
                      <div className="whitespace-nowrap">
                        <div className="text-xs font-medium">{formatDate(row.createdAt)}</div>
                        <div className="text-[10px] tabular-nums text-muted-foreground">{formatTime(row.createdAt)}</div>
                      </div>
                    ),
                  },
                  {
                    key: "category",
                    header: "Type",
                    sortable: true,
                    render: (row) => (
                      <Pill tone="muted" className="text-[10px]">
                        {ERP_ACTIVITY_CATEGORY_LABEL[row.category]}
                      </Pill>
                    ),
                  },
                  {
                    key: "what",
                    header: "Activity",
                    sortable: true,
                    render: (row) => (
                      <div className="min-w-[12rem] max-w-[360px]">
                        <div className="text-xs font-medium leading-snug">{row.what}</div>
                        {row.remarks ? (
                          <div className="mt-0.5 line-clamp-2 text-[10px] text-muted-foreground">{row.remarks}</div>
                        ) : null}
                      </div>
                    ),
                  },
                  {
                    key: "companyName",
                    header: "Company",
                    sortable: true,
                    render: (row) =>
                      row.companyId ? (
                        <Link
                          to="/companies/$companyId"
                          params={{ companyId: row.companyId }}
                          className="text-xs font-medium text-primary hover:underline"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {row.companyName || "Company"}
                        </Link>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not linked</span>
                      ),
                  },
                  {
                    key: "who",
                    header: "Performed by",
                    sortable: true,
                    render: (row) => (
                      <span className={cn("text-xs", row.who === "Unassigned" && "italic text-muted-foreground")}>
                        {row.who}
                      </span>
                    ),
                  },
                  {
                    key: "kind",
                    header: "Status",
                    sortable: true,
                    render: (row) => (
                      <Pill tone={KIND_TONE[row.kind]} className="text-[10px]">
                        {ERP_ACTIVITY_STATUS_LABEL[row.kind]}
                      </Pill>
                    ),
                  },
                ]}
              />
            </motion.div>
          )}
        </div>
      </div>
    </PageWrap>
  );
}
