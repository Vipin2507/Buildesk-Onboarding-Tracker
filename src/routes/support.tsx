import { createFileRoute, Link, Outlet, useChildMatches, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Eye, Kanban, LifeBuoy, List, Plus } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";

import { DatePickerField } from "@/components/date-picker-field";
import { DataTable } from "@/components/data-table";
import { CrmSupportKpiCards } from "@/components/crm/support/crm-support-kpi-cards";
import {
  supportDaysOpen,
  supportPriorityDot,
  supportStatusPill,
  supportTypePill,
} from "@/components/crm/support/crm-support-visual";
import {
  formatDaysOpen,
  personInitials,
  TICKET_AGING_DAYS,
} from "@/components/crm/tickets/crm-tickets-format";
import {
  DesignTicketFilterField,
  DesignTicketSelect,
} from "@/components/design-ticket/design-ticket-fields";
import {
  DesignTicketFilterBar,
  TICKET_EASE,
  ticketPageVariants,
  ticketSectionVariants,
} from "@/components/design-ticket/design-ticket-shared";
import { EmptyState } from "@/components/empty-state";
import { EntityFormModal } from "@/components/entity-form-modal";
import { PageWrap } from "@/components/page-header";
import { TicketListSearch } from "@/components/tickets/ticket-list-search";
import { Button } from "@/components/ui/button";
import { TICKET_KANBAN_COLUMNS } from "@/data/constants";
import { useSessionFilterState } from "@/hooks/use-session-filter";
import { isCrmTicket } from "@/lib/crm-tickets";
import { isTechDeskAssignee, techDeskSelfAssignIds } from "@/lib/product-scope";
import { formatAssigneeNames, ticketSupportAssigneeIds } from "@/lib/ticket-assignees";
import { isTicketOpen } from "@/lib/tickets";
import { SUPPORT_PRIORITIES, SUPPORT_TYPES } from "@/lib/support-tracking";
import {
  isSupportTicketFromTracking,
  matchesDateRange,
  matchesSupportExecutive,
  SUPPORT_DESK_ROW_HIGHLIGHT,
} from "@/lib/ticket-support-link";
import { cn, formatDate } from "@/lib/utils";
import {
  useAuthStore,
  useCompanyStore,
  useCrmAccountStore,
  useProjectStore,
  useTicketStore,
  useUserStore,
} from "@/stores";
import { waitForCreatedTicket } from "@/stores/useTicketStore";
import type { Ticket, TicketPriority, TicketStatus, TicketType } from "@/types";
import { nowIso } from "@/types/common";

export const Route = createFileRoute("/support")({
  validateSearch: (search) =>
    z
      .object({
        filter: z.enum(["all", "open", "in-progress", "critical", "resolved"]).optional(),
      })
      .parse(search),
  component: SupportLayout,
});

const SUPPORT_LIST_FILTER_DEFAULTS = {
  kpiFilter: "all" as "all" | "open" | "critical" | "resolved",
  companyFilter: "all",
  typeFilter: "all",
  priorityFilter: "all",
  stageFilter: "all",
  executiveFilter: "all",
  originFilter: "all",
  dateFrom: "",
  dateTo: "",
  highlightOn: "on",
  tableSearch: "",
};

const KPI_CHIPS = [
  { id: "all", label: "All" },
  { id: "open", label: "Open" },
  { id: "critical", label: "Critical" },
  { id: "resolved", label: "Resolved" },
] as const;

type KpiFilterId = (typeof KPI_CHIPS)[number]["id"];

function twoLinePersonName(value?: string | null) {
  const name = value?.trim();
  if (!name) {
    return <span className="block min-h-[2rem] text-xs leading-4 text-muted-foreground">Unassigned</span>;
  }
  const parts = name.split(/\s+/).filter(Boolean);
  const splitAt = Math.max(1, Math.ceil(parts.length / 2));
  const first = parts.slice(0, splitAt).join(" ");
  const second = parts.slice(splitAt).join(" ");
  return (
    <span className="block min-h-[2rem] text-xs leading-4">
      <span className="block truncate">{first}</span>
      <span className="block truncate text-muted-foreground">{second || "\u00A0"}</span>
    </span>
  );
}

function matchesKpi(ticket: Ticket, kpiFilter: KpiFilterId) {
  if (kpiFilter === "open") return isTicketOpen(ticket);
  if (kpiFilter === "critical") return ticket.priority === "Critical" && isTicketOpen(ticket);
  if (kpiFilter === "resolved") return ticket.status === "Resolved" || ticket.status === "Closed";
  return true;
}

function SupportLayout() {
  const childMatches = useChildMatches();
  if (childMatches.length > 0) return <Outlet />;
  return <ErpSupportDeskPage />;
}

function ErpSupportDeskPage() {
  const navigate = useNavigate();
  const tableRef = useRef<HTMLDivElement>(null);
  const tickets = useTicketStore((s) => s.tickets);
  const addTicket = useTicketStore((s) => s.addTicket);
  const updateTicket = useTicketStore((s) => s.updateTicket);
  const companies = useCompanyStore((s) => s.companies);
  const projects = useProjectStore((s) => s.projects);
  const crmAccounts = useCrmAccountStore((s) => s.accounts);
  const currentUser = useAuthStore((s) => s.user);
  const users = useUserStore((s) => s.users);

  const erpTickets = useMemo(
    () => tickets.filter((ticket) => !isCrmTicket(ticket)),
    [tickets, crmAccounts, companies],
  );
  const companyName = useMemo(() => {
    const map = new Map(companies.map((company) => [company.id, company.name]));
    return (id: string) => map.get(id) ?? "Company";
  }, [companies]);

  const [view, setView] = useState<"board" | "list">("list");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    type: "Customization" as TicketType,
    priority: "Medium" as TicketPriority,
    companyId: "",
  });

  const [listFilters, setListFilters] = useSessionFilterState(
    "erp.support.list",
    SUPPORT_LIST_FILTER_DEFAULTS,
  );
  const {
    kpiFilter,
    companyFilter,
    typeFilter,
    priorityFilter,
    stageFilter,
    executiveFilter,
    originFilter,
    dateFrom,
    dateTo,
    highlightOn,
    tableSearch,
  } = listFilters;
  const deskHighlightOn = highlightOn !== "off";

  const setKpiFilter = useCallback(
    (value: KpiFilterId) => setListFilters({ kpiFilter: value }),
    [setListFilters],
  );
  const setCompanyFilter = useCallback(
    (value: string) => setListFilters({ companyFilter: value }),
    [setListFilters],
  );
  const setTypeFilter = useCallback(
    (value: string) => setListFilters({ typeFilter: value }),
    [setListFilters],
  );
  const setPriorityFilter = useCallback(
    (value: string) => setListFilters({ priorityFilter: value }),
    [setListFilters],
  );
  const setStageFilter = useCallback(
    (value: string) => setListFilters({ stageFilter: value }),
    [setListFilters],
  );
  const setExecutiveFilter = useCallback(
    (value: string) => setListFilters({ executiveFilter: value }),
    [setListFilters],
  );
  const setOriginFilter = useCallback(
    (value: string) => setListFilters({ originFilter: value }),
    [setListFilters],
  );
  const setDateFrom = useCallback(
    (value: string) => setListFilters({ dateFrom: value }),
    [setListFilters],
  );
  const setDateTo = useCallback(
    (value: string) => setListFilters({ dateTo: value }),
    [setListFilters],
  );
  const setTableSearch = useCallback(
    (value: string) => setListFilters({ tableSearch: value }),
    [setListFilters],
  );

  const kpiCounts = useMemo(
    () => ({
      all: erpTickets.length,
      open: erpTickets.filter((t) => isTicketOpen(t)).length,
      critical: erpTickets.filter((t) => t.priority === "Critical" && isTicketOpen(t)).length,
      resolved: erpTickets.filter((t) => t.status === "Resolved" || t.status === "Closed").length,
    }),
    [erpTickets],
  );

  const filtered = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return erpTickets.filter((t) => {
      if (!matchesKpi(t, kpiFilter)) return false;
      if (companyFilter !== "all" && t.companyId !== companyFilter) return false;
      if (typeFilter !== "all" && t.type !== typeFilter) return false;
      if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
      if (stageFilter !== "all" && t.status !== stageFilter) return false;
      if (!matchesSupportExecutive(t, executiveFilter)) return false;
      if (originFilter === "tracking" && !isSupportTicketFromTracking(t)) return false;
      if (originFilter === "desk" && isSupportTicketFromTracking(t)) return false;
      if (!matchesDateRange(t.raisedOn, dateFrom, dateTo)) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        companyName(t.companyId).toLowerCase().includes(q)
      );
    });
  }, [
    erpTickets,
    kpiFilter,
    companyFilter,
    typeFilter,
    priorityFilter,
    stageFilter,
    executiveFilter,
    originFilter,
    dateFrom,
    dateTo,
    tableSearch,
    companyName,
  ]);

  const activeFilterCount = [
    kpiFilter !== "all",
    companyFilter !== "all",
    typeFilter !== "all",
    priorityFilter !== "all",
    stageFilter !== "all",
    executiveFilter !== "all",
    originFilter !== "all",
    Boolean(dateFrom),
    Boolean(dateTo),
    Boolean(tableSearch),
  ].filter(Boolean).length;

  const assignees = useMemo(
    () => users.filter((u) => isTechDeskAssignee(u)),
    [users],
  );
  const companyOptions = useMemo(
    () => [...companies].sort((a, b) => a.name.localeCompare(b.name)),
    [companies],
  );
  const userName = useMemo(() => {
    const map = new Map(users.map((user) => [user.id, user.name]));
    return (id?: string) => (id ? map.get(id)?.trim() || "" : "");
  }, [users]);
  const displayRows = useMemo(
    () =>
      filtered.map((ticket) => {
        const closed =
          ticket.status === "Resolved" || ticket.status === "Closed" || ticket.status === "Released";
        return {
          ...ticket,
          companyLabel: companyName(ticket.companyId),
          assigneeName:
            formatAssigneeNames(ticketSupportAssigneeIds(ticket), userName) ||
            userName(ticket.developerId),
          daysOpen: supportDaysOpen(
            ticket.raisedOn,
            closed ? ticket.resolutionAt || ticket.updatedAt : undefined,
          ),
        };
      }),
    [filtered, companyName, userName],
  );

  function clearFilters() {
    setListFilters({ ...SUPPORT_LIST_FILTER_DEFAULTS });
  }

  function applyFilters() {
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function createTicket() {
    if (!form.title.trim()) {
      toast.error("Enter a title");
      return;
    }
    if (!form.companyId) {
      toast.error("Select a company");
      return;
    }
    const today = nowIso().slice(0, 10);
    const projectId = projects.find((project) => project.companyId === form.companyId)?.id ?? "";
    const draft = addTicket({
      companyId: form.companyId,
      projectId,
      title: form.title.trim(),
      description: form.description.trim() || "Support ticket",
      type: form.type,
      priority: form.priority,
      status: "Open",
      raisedOn: today,
      eta: today,
      developerId: currentUser?.id ?? "",
      assignedUserId: techDeskSelfAssignIds(currentUser)?.[0],
      assignedUserIds: techDeskSelfAssignIds(currentUser),
    });
    const ticket = await waitForCreatedTicket(draft.id);
    if (!ticket) {
      toast.error("Could not create ticket");
      return;
    }
    toast.success("Ticket created");
    setCreateOpen(false);
    setForm({
      title: "",
      description: "",
      type: "Customization",
      priority: "Medium",
      companyId: "",
    });
    void navigate({ to: "/support/$ticketId", params: { ticketId: ticket.id } });
  }

  return (
    <PageWrap compact flushTop>
      <motion.div variants={ticketPageVariants} initial="hidden" animate="show" className="space-y-3 pb-4">
      <motion.div variants={ticketSectionVariants} className="border-b border-border pb-3 pt-1">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
                <LifeBuoy className="h-4 w-4" />
              </span>
              <div>
                <h1 className="text-base font-semibold tracking-tight">Support Desk</h1>
                <p className="text-xs text-muted-foreground">
                  ERP companies · {filtered.length} shown
                </p>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-lg border border-border/80 bg-muted/30 p-0.5">
              <button
                type="button"
                onClick={() => setView("list")}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors",
                  view === "list"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
              <button
                type="button"
                onClick={() => setView("board")}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors",
                  view === "board"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Kanban className="h-3.5 w-3.5" />
                Board
              </button>
            </div>
            <Button
              size="sm"
              className="h-8 gap-1 bg-primary px-3 text-xs shadow-sm shadow-primary/20"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              New ticket
            </Button>
          </div>
        </div>
      </motion.div>

      <motion.div variants={ticketSectionVariants}>
        <CrmSupportKpiCards
          counts={kpiCounts}
          active={kpiFilter}
          onSelect={setKpiFilter}
          totalHint="ERP companies"
        />
      </motion.div>

      <motion.div variants={ticketSectionVariants} className="-mx-3 sm:-mx-4 lg:-mx-5">
        <div className="px-3 sm:px-4 lg:px-5">
          <DesignTicketFilterBar
            variant="inline"
            compact
            className="xl:grid-cols-3 2xl:grid-cols-4"
            activeFilterCount={activeFilterCount}
            onClear={clearFilters}
            onApply={applyFilters}
            resultCount={filtered.length}
            resultLabel={filtered.length === 1 ? "ticket" : "tickets"}
            trailing={
              <TicketListSearch
                value={tableSearch}
                onChange={setTableSearch}
                placeholder="Search tickets…"
                highlightOn={deskHighlightOn}
                onToggleHighlight={() =>
                  setListFilters({ highlightOn: deskHighlightOn ? "off" : "on" })
                }
              />
            }
          >
            <DesignTicketFilterField label="Company" compact>
              <DesignTicketSelect
                compact
                value={companyFilter}
                onChange={setCompanyFilter}
                options={[
                  { value: "all", label: "All companies" },
                  ...companyOptions.map((company) => ({ value: company.id, label: company.name })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Type" compact>
              <DesignTicketSelect
                compact
                value={typeFilter}
                onChange={setTypeFilter}
                options={[
                  { value: "all", label: "All types" },
                  ...SUPPORT_TYPES.map((t) => ({ value: t, label: t })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Priority" compact>
              <DesignTicketSelect
                compact
                value={priorityFilter}
                onChange={setPriorityFilter}
                options={[
                  { value: "all", label: "All priorities" },
                  ...SUPPORT_PRIORITIES.map((p) => ({ value: p, label: p })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Stage" compact>
              <DesignTicketSelect
                compact
                value={stageFilter}
                onChange={setStageFilter}
                options={[
                  { value: "all", label: "All stages" },
                  ...TICKET_KANBAN_COLUMNS.map((status) => ({ value: status, label: status })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Executive" compact>
              <DesignTicketSelect
                compact
                value={executiveFilter}
                onChange={setExecutiveFilter}
                options={[
                  { value: "all", label: "All executives" },
                  { value: "unassigned", label: "Unassigned" },
                  ...assignees.map((user) => ({ value: user.id, label: user.name })),
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="Origin" compact>
              <DesignTicketSelect
                compact
                value={originFilter}
                onChange={setOriginFilter}
                options={[
                  { value: "all", label: "All origins" },
                  { value: "tracking", label: "From Ticket Tracking" },
                  { value: "desk", label: "Created on Support Desk" },
                ]}
              />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="From date" compact>
              <DatePickerField compact value={dateFrom} onChange={setDateFrom} placeholder="From" />
            </DesignTicketFilterField>
            <DesignTicketFilterField label="To date" compact>
              <DatePickerField compact value={dateTo} onChange={setDateTo} placeholder="To" />
            </DesignTicketFilterField>
          </DesignTicketFilterBar>
        </div>
      </motion.div>

      {view === "list" ? (
        <motion.div variants={ticketSectionVariants} className="-mx-3 sm:-mx-4 lg:-mx-5">
          <div ref={tableRef} className="min-w-0">
            {erpTickets.length === 0 ? (
              <div className="px-3 sm:px-4 lg:px-5">
                <EmptyState
                  title="No support tickets yet"
                  description="Create a ticket for an ERP company."
                  actionLabel="New ticket"
                  onAction={() => setCreateOpen(true)}
                />
              </div>
            ) : filtered.length === 0 ? (
              <div className="px-3 sm:px-4 lg:px-5">
                <EmptyState
                  title="No matching tickets"
                  description="Try another filter or clear your search."
                  actionLabel="Clear filters"
                  onAction={clearFilters}
                />
              </div>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: TICKET_EASE }}
                className="bg-card [&_tbody_tr]:bg-card [&_tbody_tr]:transition-colors [&_tbody_tr:hover]:bg-primary/[0.03] [&_thead]:bg-card"
              >
                <DataTable
                  flush
                  data={displayRows}
                  getRowId={(t) => t.id}
                  hideSearch
                  density="compact"
                  pageSize={25}
                  getRowClassName={(t) =>
                    deskHighlightOn && isSupportTicketFromTracking(t)
                      ? SUPPORT_DESK_ROW_HIGHLIGHT
                      : undefined
                  }
                  onRowClick={(t) =>
                    void navigate({ to: "/support/$ticketId", params: { ticketId: t.id } })
                  }
                  actions={(t) => (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-primary"
                      aria-label="Open ticket"
                      onClick={() =>
                        void navigate({ to: "/support/$ticketId", params: { ticketId: t.id } })
                      }
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  columns={[
                    {
                      key: "id",
                      header: "Ticket ID",
                      sortable: true,
                      render: (t) => (
                        <div>
                          <span className="text-xs font-semibold text-primary">{t.id}</span>
                          {isSupportTicketFromTracking(t) ? (
                            <div className="mt-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              From Tracking
                            </div>
                          ) : null}
                        </div>
                      ),
                    },
                    {
                      key: "title",
                      header: "Subject",
                      sortable: true,
                      render: (t) => (
                        <div className="min-w-[10rem] max-w-[16rem]">
                          <div className="truncate text-xs font-medium">{t.title}</div>
                          <div className="truncate text-[10px] text-muted-foreground">
                            Raised {formatDate(t.raisedOn)}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "companyLabel",
                      header: "Company",
                      sortable: true,
                      render: (t) => (
                        <Link
                          to="/companies/$companyId"
                          params={{ companyId: t.companyId }}
                          className="text-xs text-primary hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {t.companyLabel}
                        </Link>
                      ),
                    },
                    {
                      key: "type",
                      header: "Type",
                      sortable: true,
                      render: (t) => (
                        <span
                          className={cn(
                            "inline-flex max-w-[9rem] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold",
                            supportTypePill(t.type),
                          )}
                        >
                          {t.type}
                        </span>
                      ),
                    },
                    {
                      key: "priority",
                      header: "Priority",
                      sortable: true,
                      render: (t) => (
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <span className={cn("h-2 w-2 shrink-0 rounded-full", supportPriorityDot(t.priority))} />
                          <select
                            className="h-7 rounded-md border bg-background px-1.5 text-[11px]"
                            value={t.priority}
                            onChange={(e) =>
                              updateTicket(t.id, { priority: e.target.value as TicketPriority })
                            }
                          >
                            {SUPPORT_PRIORITIES.map((priority) => (
                              <option key={priority} value={priority}>
                                {priority}
                              </option>
                            ))}
                          </select>
                        </div>
                      ),
                    },
                    {
                      key: "assigneeName",
                      header: "Assignee",
                      sortable: true,
                      render: (t) =>
                        t.assigneeName ? (
                          <div className="flex min-w-[6.5rem] items-center gap-1.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary">
                              {personInitials(t.assigneeName)}
                            </span>
                            {twoLinePersonName(t.assigneeName)}
                          </div>
                        ) : (
                          twoLinePersonName("")
                        ),
                    },
                    {
                      key: "status",
                      header: "Status",
                      sortable: true,
                      render: (t) => (
                        <select
                          className={cn(
                            "h-7 rounded-full border px-2 text-[10px] font-semibold",
                            supportStatusPill(t.status),
                          )}
                          value={t.status}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            updateTicket(t.id, { status: e.target.value as TicketStatus })
                          }
                        >
                          {TICKET_KANBAN_COLUMNS.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
                      ),
                    },
                    {
                      key: "daysOpen",
                      header: "Days open",
                      sortable: true,
                      render: (t) => (
                        <span
                          className={cn(
                            "text-xs font-medium tabular-nums",
                            t.daysOpen >= TICKET_AGING_DAYS
                              ? "text-rose-600 dark:text-rose-400"
                              : t.daysOpen >= 3
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-muted-foreground",
                          )}
                          title={`Raised ${formatDate(t.raisedOn)}`}
                        >
                          {formatDaysOpen(t.daysOpen)}
                        </span>
                      ),
                    },
                  ]}
                />
              </motion.div>
            )}
          </div>
        </motion.div>
      ) : erpTickets.length === 0 ? (
        <div className="px-3 pt-3 sm:px-4 lg:px-5">
          <EmptyState
            title="No support tickets yet"
            description="Create a ticket for an ERP company."
            actionLabel="New ticket"
            onAction={() => setCreateOpen(true)}
          />
        </div>
      ) : (
        <motion.div variants={ticketSectionVariants} className="grid gap-2 md:grid-cols-2 xl:grid-cols-5">
          {TICKET_KANBAN_COLUMNS.filter(
            (status) =>
              status === "Open" ||
              status === "In Progress" ||
              status === "Pending" ||
              status === "Resolved" ||
              status === "Closed" ||
              displayRows.some((row) => row.status === status),
          ).map((status) => {
            const col = displayRows.filter((t) => t.status === status);
            return (
              <div key={status} className="rounded-xl border border-border/80 bg-card p-2 shadow-sm">
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                  <span
                    className={cn(
                      "inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                      supportStatusPill(status),
                    )}
                  >
                    {status}
                  </span>
                  <span className="text-[10px] tabular-nums text-muted-foreground">{col.length}</span>
                </div>
                <div className="space-y-1.5">
                  {col.length === 0 ? (
                    <p className="py-4 text-center text-[10px] text-muted-foreground">Empty</p>
                  ) : (
                    col.map((t) => (
                      <Link
                        key={t.id}
                        to="/support/$ticketId"
                        params={{ ticketId: t.id }}
                        className={cn(
                          "block rounded-lg border border-border/70 bg-background p-2.5 transition-colors hover:border-primary/40 hover:bg-primary/[0.03]",
                          deskHighlightOn &&
                            isSupportTicketFromTracking(t) &&
                            "border-amber-400/70 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[10px] font-semibold text-primary">{t.id}</div>
                          {isSupportTicketFromTracking(t) ? (
                            <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                              Tracking
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-xs font-medium leading-snug">{t.title}</div>
                        <div className="mt-1 truncate text-[10px] text-muted-foreground">{t.companyLabel}</div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className={cn("h-2 w-2 rounded-full", supportPriorityDot(t.priority))} />
                          <span className="text-[10px] text-muted-foreground">{t.priority}</span>
                          <span
                            className={cn(
                              "inline-flex max-w-[8rem] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold",
                              supportTypePill(t.type),
                            )}
                          >
                            {t.type}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          {t.assigneeName ? (
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[8px] font-semibold text-primary">
                                {personInitials(t.assigneeName)}
                              </span>
                              <span className="truncate text-[10px]">{t.assigneeName}</span>
                            </span>
                          ) : (
                            <span className="text-[10px] text-muted-foreground">Unassigned</span>
                          )}
                          <span
                            className={cn(
                              "shrink-0 text-[10px] font-medium tabular-nums",
                              t.daysOpen >= TICKET_AGING_DAYS
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-muted-foreground",
                            )}
                          >
                            {formatDaysOpen(t.daysOpen)}
                          </span>
                        </div>
                      </Link>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </motion.div>
      )}
      </motion.div>

      <EntityFormModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="New support ticket"
        submitLabel="Create"
        onSubmit={createTicket}
      >
        <div className="grid gap-2">
          <label className="text-xs font-medium">
            Company
            <select
              className="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
              value={form.companyId}
              onChange={(e) => setForm({ ...form, companyId: e.target.value })}
            >
              <option value="">Select company</option>
              {companyOptions.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Title
            <input
              className="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Brief summary"
            />
          </label>
          <label className="text-xs font-medium">
            Description
            <textarea
              className="mt-1 min-h-[80px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-medium">
              Type
              <select
                className="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as TicketType })}
              >
                {SUPPORT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium">
              Priority
              <select
                className="mt-1 h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value as TicketPriority })}
              >
                {SUPPORT_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {assignees.length ? (
            <p className="text-[11px] text-muted-foreground">
              Assign a tech executive from the ticket detail.
            </p>
          ) : null}
        </div>
      </EntityFormModal>
    </PageWrap>
  );
}
