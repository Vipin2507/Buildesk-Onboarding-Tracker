import { createFileRoute, Link, Outlet, useChildMatches, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Eye, Headset, Link2, MoreHorizontal, Plus, Search, UserRoundPlus } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { DataTable } from "@/components/data-table";
import { CrmTicketPreviewSheet } from "@/components/crm/tickets/crm-ticket-preview-sheet";
import { CrmTicketsAnalytics } from "@/components/crm/tickets/crm-tickets-analytics";
import {
  TICKET_AGING_DAYS,
  daysOpenForTicket,
  formatDaysOpen,
  matchesTicketKpi,
  personInitials,
  priorityDotClass,
  statusPillClass,
  ticketCategoryLabel,
  ticketCategoryStyle,
  type TicketKpiFilter,
} from "@/components/crm/tickets/crm-tickets-format";
import { CrmTicketsKpiCards } from "@/components/crm/tickets/crm-tickets-kpi-cards";
import {
  DESIGN_TICKET_PRIORITIES,
  DESIGN_TICKET_STATUSES,
} from "@/components/design-ticket/design-ticket-chips";
import {
  DesignTicketFilterField,
  DesignTicketSelect,
} from "@/components/design-ticket/design-ticket-fields";
import {
  DesignTicketFilterBar,
  InternalTicketsNav,
  TICKET_EASE,
  ticketPageVariants,
  ticketSectionVariants,
} from "@/components/design-ticket/design-ticket-shared";
import { EmptyState } from "@/components/empty-state";
import { PageWrap } from "@/components/page-header";
import { TicketCreateDialog } from "@/components/tickets/ticket-create-dialog";
import { Button } from "@/components/ui/button";
import { useSessionFilterState } from "@/hooks/use-session-filter";
import { crmSalesManagerNamesMatch } from "@/lib/crm-account-access";
import { filterErpDesignTickets } from "@/lib/crm-tickets";
import { resolveAssigneeLabel, resolveAssigneeName } from "@/lib/managers";
import { isTechDeskAssignee } from "@/lib/product-scope";
import {
  designTicketAssigneeIds,
  formatAssigneeNames,
  ticketSupportAssigneeIds,
} from "@/lib/ticket-assignees";
import { ticketsSearchSchema } from "@/lib/ticket-tracking";
import {
  linkedDesignTicketIds,
  SUPPORT_DESK_ROW_HIGHLIGHT,
  supportTicketForDesignTicket,
} from "@/lib/ticket-support-link";
import { cn, formatDate } from "@/lib/utils";
import { isDesignTicketActive } from "@/stores/design-ticket-selectors";
import {
  useCompanyPortalStore,
  useCompanyStore,
  useCrmAccountStore,
  useCurrentUser,
  useEmployeeStore,
  useTicketStore,
  useUserStore,
} from "@/stores";
import { useDesignTicketStore } from "@/stores/useDesignTicketStore";
import type { DesignTicket, DesignTicketPriority, DesignTicketStatus } from "@/types/design-ticket";
import {
  DESIGN_TICKET_CATEGORIES,
  DESIGN_TICKET_PRIORITY_LABEL,
  DESIGN_TICKET_STATUS_LABEL,
} from "@/types/design-ticket";

const TICKET_LIST_FILTER_DEFAULTS = {
  kpiFilter: "all" as TicketKpiFilter,
  statusFilter: "all",
  priorityFilter: "all",
  categoryFilter: "all",
  companyFilter: "all",
  support1Filter: "all",
  support2Filter: "all",
  salesFilter: "all",
  supportDeskFilter: "all",
  techExecutiveFilter: "all",
  query: "",
};

type TicketListRow = DesignTicket & {
  accountName: string;
  supportManager1: string;
  supportManager2: string;
  salesManagerName: string;
  raisedByName: string;
  assigneeName: string;
  daysOpen: number;
  categoryLabel: string;
  supportDeskId: string;
  supportExecutiveIds: string[];
  supportExecutiveName: string;
};

function uniqueSortedNames(values: string[]) {
  return [...new Set(values.map((v) => v.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
}

function normalizeKpiFilter(value: string): TicketKpiFilter {
  if (
    value === "open" ||
    value === "in-progress" ||
    value === "resolved" ||
    value === "aging" ||
    value === "all"
  ) {
    return value;
  }
  return "all";
}

function twoLinePersonName(value?: string | null) {
  const name = value?.trim();
  if (!name) {
    return <span className="block min-h-[2rem] text-xs leading-4 text-muted-foreground">—</span>;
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

export const Route = createFileRoute("/tickets")({
  validateSearch: (search) => ticketsSearchSchema.parse(search),
  component: TicketsLayout,
});

function TicketsLayout() {
  const childMatches = useChildMatches();
  if (childMatches.length > 0) return <Outlet />;
  return <ErpTicketTrackingPage />;
}

function ErpTicketTrackingPage() {
  const navigate = useNavigate();
  const { filter: urlFilter } = Route.useSearch();
  const tableRef = useRef<HTMLDivElement>(null);
  const currentUser = useCurrentUser();
  const allTickets = useDesignTicketStore((s) => s.tickets);
  const updateStatus = useDesignTicketStore((s) => s.updateStatus);
  const updatePriority = useDesignTicketStore((s) => s.updatePriority);
  const assignTicket = useDesignTicketStore((s) => s.assignTicket);
  const companies = useCompanyStore((s) => s.companies);
  const portalAccess = useCompanyPortalStore((s) => s.access);
  const crmAccounts = useCrmAccountStore((s) => s.accounts);
  const users = useUserStore((s) => s.users);
  const employees = useEmployeeStore((s) => s.employees);
  const supportTickets = useTicketStore((s) => s.tickets);
  const erpTickets = useMemo(
    () => filterErpDesignTickets(allTickets),
    [allTickets, companies, portalAccess, crmAccounts],
  );

  const [createOpen, setCreateOpen] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [assigningSupport1, setAssigningSupport1] = useState(false);

  const companyById = useMemo(() => new Map(companies.map((company) => [company.id, company])), [companies]);

  const companyOptions = useMemo(
    () =>
      [...companies]
        .map((company) => ({
          id: company.id,
          name: company.name,
          supportManager1Id: company.supportManager1Id,
          supportManager1: resolveAssigneeName(company.supportManager1Id, users, employees),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [companies, users, employees],
  );

  const [listFilters, setListFilters] = useSessionFilterState(
    "erp.tickets.list",
    TICKET_LIST_FILTER_DEFAULTS,
  );
  const {
    kpiFilter: kpiFilterRaw,
    statusFilter,
    priorityFilter,
    categoryFilter,
    companyFilter,
    support1Filter,
    support2Filter,
    salesFilter,
    supportDeskFilter,
    techExecutiveFilter,
    query,
  } = listFilters;
  const kpiFilter = normalizeKpiFilter(kpiFilterRaw);

  const setKpiFilter = useCallback(
    (value: TicketKpiFilter) => setListFilters({ kpiFilter: value }),
    [setListFilters],
  );
  const setStatusFilter = useCallback(
    (value: string) => setListFilters({ statusFilter: value }),
    [setListFilters],
  );
  const setPriorityFilter = useCallback(
    (value: string) => setListFilters({ priorityFilter: value }),
    [setListFilters],
  );
  const setCategoryFilter = useCallback(
    (value: string) => setListFilters({ categoryFilter: value }),
    [setListFilters],
  );
  const setCompanyFilter = useCallback(
    (value: string) => setListFilters({ companyFilter: value }),
    [setListFilters],
  );
  const setSupport1Filter = useCallback(
    (value: string) => setListFilters({ support1Filter: value }),
    [setListFilters],
  );
  const setSupport2Filter = useCallback(
    (value: string) => setListFilters({ support2Filter: value }),
    [setListFilters],
  );
  const setSalesFilter = useCallback(
    (value: string) => setListFilters({ salesFilter: value }),
    [setListFilters],
  );
  const setSupportDeskFilter = useCallback(
    (value: string) => setListFilters({ supportDeskFilter: value }),
    [setListFilters],
  );
  const setTechExecutiveFilter = useCallback(
    (value: string) => setListFilters({ techExecutiveFilter: value }),
    [setListFilters],
  );
  const setQuery = useCallback((value: string) => setListFilters({ query: value }), [setListFilters]);

  useEffect(() => {
    if (!urlFilter || urlFilter === "all") return;
    if (urlFilter === "pending" || urlFilter === "open") setKpiFilter("open");
    else if (urlFilter === "in-progress") setKpiFilter("in-progress");
    else if (urlFilter === "resolved" || urlFilter === "closed") setKpiFilter("resolved");
  }, [urlFilter, setKpiFilter]);

  const ticketRows = useMemo((): TicketListRow[] => {
    const now = new Date();
    return erpTickets.map((ticket) => {
      const company = companyById.get(ticket.companyId);
      const supportTicket = supportTicketForDesignTicket(ticket, supportTickets);
      const supportExecutiveIds = supportTicket ? ticketSupportAssigneeIds(supportTicket) : [];
      return {
        ...ticket,
        accountName: company?.name ?? "Company",
        supportManager1: resolveAssigneeName(company?.supportManager1Id, users, employees) ?? "",
        supportManager2: resolveAssigneeName(company?.supportManager2Id, users, employees) ?? "",
        salesManagerName: resolveAssigneeName(company?.salesAgentId, users, employees) ?? "",
        raisedByName: ticket.createdBy.name,
        assigneeName:
          formatAssigneeNames(designTicketAssigneeIds(ticket), (id) =>
            resolveAssigneeName(id, users, employees),
          ) || "—",
        daysOpen: daysOpenForTicket(ticket, now),
        categoryLabel: ticketCategoryLabel(ticket.category),
        supportDeskId: supportTicket?.id ?? ticket.supportTicketId ?? "",
        supportExecutiveIds,
        supportExecutiveName:
          formatAssigneeNames(supportExecutiveIds, (id) =>
            resolveAssigneeName(id, users, employees),
          ) || "",
      };
    });
  }, [erpTickets, companyById, users, employees, supportTickets]);

  const supportDeskIds = useMemo(
    () => linkedDesignTicketIds(erpTickets, supportTickets),
    [erpTickets, supportTickets],
  );
  const techExecutiveOptions = useMemo(
    () =>
      users
        .filter((user) => isTechDeskAssignee(user))
        .map((user) => ({ id: user.id, name: user.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users],
  );

  const support1Options = useMemo(
    () => uniqueSortedNames(ticketRows.map((row) => row.supportManager1)),
    [ticketRows],
  );
  const unassignedSupport1Count = useMemo(
    () => ticketRows.filter((row) => !row.supportManager1.trim()).length,
    [ticketRows],
  );
  const support2Options = useMemo(
    () => uniqueSortedNames(ticketRows.map((row) => row.supportManager2)),
    [ticketRows],
  );
  const salesOptions = useMemo(
    () => uniqueSortedNames(ticketRows.map((row) => row.salesManagerName)),
    [ticketRows],
  );
  const categoryOptions = useMemo(() => {
    const fromData = uniqueSortedNames(ticketRows.map((row) => row.categoryLabel));
    const known = DESIGN_TICKET_CATEGORIES.filter((category) => fromData.includes(category));
    const extras = fromData.filter(
      (category) => !(DESIGN_TICKET_CATEGORIES as readonly string[]).includes(category),
    );
    return [...known, ...extras];
  }, [ticketRows]);

  const kpiCounts = useMemo(
    () => ({
      all: erpTickets.length,
      open: erpTickets.filter((ticket) => ticket.status === "open").length,
      "in-progress": erpTickets.filter((ticket) => ticket.status === "in-progress").length,
      resolved: erpTickets.filter((ticket) => ticket.status === "resolved" || ticket.status === "closed")
        .length,
      aging: ticketRows.filter(
        (ticket) => isDesignTicketActive(ticket.status) && ticket.daysOpen >= TICKET_AGING_DAYS,
      ).length,
    }),
    [erpTickets, ticketRows],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ticketRows.filter((ticket) => {
      if (!matchesTicketKpi(ticket, kpiFilter)) return false;
      if (statusFilter !== "all" && ticket.status !== statusFilter) return false;
      if (priorityFilter !== "all" && ticket.priority !== priorityFilter) return false;
      if (categoryFilter !== "all" && ticket.categoryLabel !== categoryFilter) return false;
      if (companyFilter !== "all" && ticket.companyId !== companyFilter) return false;
      if (support1Filter === "unassigned") {
        if (ticket.supportManager1.trim()) return false;
      } else if (support1Filter !== "all" && ticket.supportManager1 !== support1Filter) {
        return false;
      }
      if (support2Filter !== "all" && ticket.supportManager2 !== support2Filter) return false;
      if (salesFilter !== "all" && ticket.salesManagerName !== salesFilter) return false;
      const onSupportDesk = supportDeskIds.has(ticket.id);
      if (supportDeskFilter === "added" && !onSupportDesk) return false;
      if (supportDeskFilter === "not-added" && onSupportDesk) return false;
      if (techExecutiveFilter === "unassigned") {
        if (!ticket.supportDeskId || ticket.supportExecutiveIds.length > 0) return false;
      } else if (
        techExecutiveFilter !== "all" &&
        !ticket.supportExecutiveIds.includes(techExecutiveFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ticket.subject.toLowerCase().includes(q) ||
        ticket.ticketNumber.toLowerCase().includes(q) ||
        ticket.id.toLowerCase().includes(q) ||
        ticket.supportDeskId.toLowerCase().includes(q) ||
        ticket.accountName.toLowerCase().includes(q) ||
        ticket.categoryLabel.toLowerCase().includes(q) ||
        ticket.assigneeName.toLowerCase().includes(q) ||
        ticket.supportExecutiveName.toLowerCase().includes(q) ||
        ticket.supportManager1.toLowerCase().includes(q) ||
        ticket.supportManager2.toLowerCase().includes(q) ||
        ticket.salesManagerName.toLowerCase().includes(q) ||
        ticket.raisedByName.toLowerCase().includes(q)
      );
    });
  }, [
    ticketRows,
    kpiFilter,
    statusFilter,
    priorityFilter,
    categoryFilter,
    companyFilter,
    support1Filter,
    support2Filter,
    salesFilter,
    supportDeskFilter,
    techExecutiveFilter,
    supportDeskIds,
    query,
  ]);

  const previewTicket = useMemo(
    () => (previewId ? ticketRows.find((ticket) => ticket.id === previewId) ?? null : null),
    [previewId, ticketRows],
  );

  const activeFilterCount = [
    kpiFilter !== "all",
    statusFilter !== "all",
    priorityFilter !== "all",
    categoryFilter !== "all",
    companyFilter !== "all",
    support1Filter !== "all",
    support2Filter !== "all",
    salesFilter !== "all",
    supportDeskFilter !== "all",
    techExecutiveFilter !== "all",
    Boolean(query),
  ].filter(Boolean).length;

  const actorName = currentUser?.name ?? "Team";

  const unassignedPending = useMemo(
    () =>
      ticketRows.filter(
        (ticket) => designTicketAssigneeIds(ticket).length === 0 && isDesignTicketActive(ticket.status),
      ),
    [ticketRows],
  );

  const assigneePeople = useMemo(() => {
    const fromUsers = users
      .filter((user) => user.active !== false)
      .map((user) => ({ id: user.id, name: user.name }));
    const seen = new Set(fromUsers.map((user) => user.id));
    const fromEmployees = employees
      .filter((employee) => !seen.has(employee.id))
      .map((employee) => ({ id: employee.id, name: employee.name }));
    return [...fromUsers, ...fromEmployees];
  }, [users, employees]);

  function findPersonBySupport1Label(label: string) {
    return assigneePeople.find((person) => crmSalesManagerNamesMatch(label, person.name)) ?? null;
  }

  function clearFilters() {
    setListFilters({ ...TICKET_LIST_FILTER_DEFAULTS });
  }

  function applyFilters() {
    tableRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function assignUnassignedToSupport1() {
    if (assigningSupport1) return;
    if (unassignedPending.length === 0) {
      toast.message("No unassigned open / in-progress tickets");
      return;
    }
    setAssigningSupport1(true);
    let assigned = 0;
    let skippedNoSupport = 0;
    let skippedNoMatch = 0;
    try {
      for (const ticket of unassignedPending) {
        const support = ticket.supportManager1.trim();
        if (!support) {
          skippedNoSupport += 1;
          continue;
        }
        const match = findPersonBySupport1Label(support);
        if (!match) {
          skippedNoMatch += 1;
          continue;
        }
        assignTicket(ticket.id, match.id, match.name, actorName);
        assigned += 1;
      }
      if (assigned > 0) {
        toast.success(`Assigned ${assigned} ticket${assigned === 1 ? "" : "s"} to Support 1`);
      } else {
        toast.message("No tickets could be matched to Support 1 users");
      }
      if (skippedNoSupport > 0 || skippedNoMatch > 0) {
        toast.message(
          [
            skippedNoSupport > 0 ? `${skippedNoSupport} missing Support 1 on company` : null,
            skippedNoMatch > 0 ? `${skippedNoMatch} Support 1 name not found in users` : null,
          ]
            .filter(Boolean)
            .join(" · "),
        );
      }
    } finally {
      setAssigningSupport1(false);
    }
  }

  return (
    <PageWrap compact flushTop>
      <motion.div variants={ticketPageVariants} initial="hidden" animate="show" className="space-y-3 pb-4">
        <motion.div variants={ticketSectionVariants} className="border-b border-border pb-3 pt-1">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Headset className="h-4 w-4" />
                </span>
                <div>
                  <h1 className="text-base font-semibold tracking-tight">Ticket Tracking</h1>
                  <p className="text-xs text-muted-foreground">
                    Manage, track and resolve customer tickets · {filtered.length} shown
                  </p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" asChild>
                <Link to="/tickets/links">
                  <Link2 className="h-3.5 w-3.5" />
                  Portal Links
                </Link>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 text-xs"
                onClick={assignUnassignedToSupport1}
                disabled={assigningSupport1 || unassignedPending.length === 0}
                title="Assign each unassigned open/in-progress ticket to that company’s Support 1"
              >
                <UserRoundPlus className="h-3.5 w-3.5" />
                {assigningSupport1
                  ? "Assigning…"
                  : `Assign to Support 1${unassignedPending.length ? ` (${unassignedPending.length})` : ""}`}
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1 bg-primary px-3 text-xs shadow-sm shadow-primary/20"
                onClick={() => setCreateOpen(true)}
                disabled={companyOptions.length === 0}
              >
                <Plus className="h-3.5 w-3.5" />
                Create Ticket
              </Button>
            </div>
          </div>
          <InternalTicketsNav compact />
        </motion.div>

        <motion.div variants={ticketSectionVariants}>
          <CrmTicketsKpiCards counts={kpiCounts} active={kpiFilter} onSelect={setKpiFilter} />
        </motion.div>

        <motion.div variants={ticketSectionVariants}>
          <CrmTicketsAnalytics
            tickets={ticketRows}
            onSelectExecutive={(name) => {
              setSupport1Filter(name);
              tableRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }}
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
                <div className="relative min-w-[140px] flex-1 sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Subject, ID, company, executive…"
                    aria-label="Search tickets"
                    className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs outline-none focus:ring-2 focus:ring-ring/40"
                  />
                </div>
              }
            >
              <DesignTicketFilterField label="Status" compact>
                <DesignTicketSelect
                  compact
                  value={statusFilter}
                  onChange={setStatusFilter}
                  options={[
                    { value: "all", label: "All statuses" },
                    ...DESIGN_TICKET_STATUSES.map((status) => ({
                      value: status,
                      label: DESIGN_TICKET_STATUS_LABEL[status],
                    })),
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
                    ...DESIGN_TICKET_PRIORITIES.map((priority) => ({
                      value: priority,
                      label: DESIGN_TICKET_PRIORITY_LABEL[priority],
                    })),
                  ]}
                />
              </DesignTicketFilterField>
              <DesignTicketFilterField label="Category" compact>
                <DesignTicketSelect
                  compact
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  options={[
                    { value: "all", label: "All categories" },
                    ...categoryOptions.map((category) => ({ value: category, label: category })),
                  ]}
                />
              </DesignTicketFilterField>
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
              <DesignTicketFilterField label="Support 1" compact>
                <DesignTicketSelect
                  compact
                  value={support1Filter}
                  onChange={setSupport1Filter}
                  options={[
                    { value: "all", label: "All support 1" },
                    ...(unassignedSupport1Count > 0
                      ? [{ value: "unassigned", label: `Unassigned (${unassignedSupport1Count})` }]
                      : []),
                    ...support1Options.map((name) => ({ value: name, label: name })),
                  ]}
                />
              </DesignTicketFilterField>
              <DesignTicketFilterField label="Support 2" compact>
                <DesignTicketSelect
                  compact
                  value={support2Filter}
                  onChange={setSupport2Filter}
                  options={[
                    { value: "all", label: "All support 2" },
                    ...support2Options.map((name) => ({ value: name, label: name })),
                  ]}
                />
              </DesignTicketFilterField>
              <DesignTicketFilterField label="Sales" compact>
                <DesignTicketSelect
                  compact
                  value={salesFilter}
                  onChange={setSalesFilter}
                  options={[
                    { value: "all", label: "All sales" },
                    ...salesOptions.map((name) => ({ value: name, label: name })),
                  ]}
                />
              </DesignTicketFilterField>
              <DesignTicketFilterField label="Support Desk" compact>
                <DesignTicketSelect
                  compact
                  value={supportDeskFilter}
                  onChange={setSupportDeskFilter}
                  options={[
                    { value: "all", label: "All tickets" },
                    { value: "added", label: "Added to Support Desk" },
                    { value: "not-added", label: "Not on Support Desk" },
                  ]}
                />
              </DesignTicketFilterField>
              <DesignTicketFilterField label="Tech executive" compact>
                <DesignTicketSelect
                  compact
                  value={techExecutiveFilter}
                  onChange={setTechExecutiveFilter}
                  options={[
                    { value: "all", label: "All tech executives" },
                    { value: "unassigned", label: "Unassigned" },
                    ...techExecutiveOptions.map((user) => ({ value: user.id, label: user.name })),
                  ]}
                />
              </DesignTicketFilterField>
            </DesignTicketFilterBar>
          </div>

          <div ref={tableRef} className="min-w-0">
            {erpTickets.length === 0 ? (
              <div className="px-3 sm:px-4 lg:px-5">
                <EmptyState
                  title="No portal tickets yet"
                  description="Create a ticket for a company or share portal links so clients can raise requests."
                  actionLabel="Create ticket"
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
                  data={filtered}
                  getRowId={(ticket) => ticket.id}
                  hideSearch
                  density="compact"
                  pageSize={25}
                  getRowClassName={(ticket) =>
                    cn(
                      supportDeskIds.has(ticket.id) ? SUPPORT_DESK_ROW_HIGHLIGHT : undefined,
                      previewId === ticket.id ? "bg-primary/[0.06] ring-1 ring-inset ring-primary/20" : undefined,
                    )
                  }
                  onRowClick={(ticket) => setPreviewId(ticket.id)}
                  actions={(ticket) => (
                    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground hover:text-primary"
                        aria-label="Preview ticket"
                        onClick={() => setPreviewId(ticket.id)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-7 w-7 text-muted-foreground"
                        aria-label="Open full ticket"
                        onClick={() =>
                          void navigate({ to: "/tickets/$ticketId", params: { ticketId: ticket.id } })
                        }
                      >
                        <MoreHorizontal className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                  columns={[
                    {
                      key: "ticketNumber",
                      header: "Ticket ID",
                      sortable: true,
                      render: (ticket) => (
                        <div className="min-w-[7.5rem]">
                          <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                            <button
                              type="button"
                              className="text-xs font-semibold text-primary hover:underline"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPreviewId(ticket.id);
                              }}
                            >
                              {ticket.ticketNumber}
                            </button>
                            {ticket.supportDeskId ? (
                              <Link
                                to="/support/$ticketId"
                                params={{ ticketId: ticket.supportDeskId }}
                                className="text-[10px] font-semibold text-amber-700 hover:underline dark:text-amber-300"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {ticket.supportDeskId}
                              </Link>
                            ) : null}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "subject",
                      header: "Subject / Company",
                      sortable: true,
                      render: (ticket) => (
                        <div className="min-w-[12rem] max-w-[18rem]">
                          <div className="truncate text-xs font-medium">{ticket.subject}</div>
                          <Link
                            to="/companies/$companyId"
                            params={{ companyId: ticket.companyId }}
                            className="mt-0.5 block truncate text-[11px] text-primary hover:underline"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {ticket.accountName}
                          </Link>
                          <div className="truncate text-[10px] text-muted-foreground">
                            {ticket.raisedByName}
                            {ticket.createdBy.type === "client" ? " · Client" : ""}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: "categoryLabel",
                      header: "Category",
                      sortable: true,
                      render: (ticket) => {
                        const style = ticketCategoryStyle(ticket.category);
                        return (
                          <span
                            className={cn(
                              "inline-flex max-w-[9rem] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold",
                              style.bg,
                            )}
                          >
                            {ticket.categoryLabel}
                          </span>
                        );
                      },
                    },
                    {
                      key: "priority",
                      header: "Priority",
                      sortable: true,
                      render: (ticket) => (
                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <span
                            className={cn("h-2 w-2 shrink-0 rounded-full", priorityDotClass(ticket.priority))}
                            aria-hidden
                          />
                          <select
                            className="h-7 rounded-md border bg-background px-1.5 text-[11px]"
                            value={ticket.priority}
                            onChange={(e) =>
                              updatePriority(ticket.id, e.target.value as DesignTicketPriority, actorName)
                            }
                          >
                            {DESIGN_TICKET_PRIORITIES.map((priority) => (
                              <option key={priority} value={priority}>
                                {DESIGN_TICKET_PRIORITY_LABEL[priority]}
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
                      render: (ticket) => {
                        const name = ticket.assigneeName === "—" ? "" : ticket.assigneeName;
                        if (!name) return <span className="text-xs text-muted-foreground">Unassigned</span>;
                        return (
                          <div className="flex min-w-[6.5rem] items-center gap-1.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[9px] font-semibold text-primary">
                              {personInitials(name)}
                            </span>
                            {twoLinePersonName(name)}
                          </div>
                        );
                      },
                    },
                    {
                      key: "status",
                      header: "Status",
                      sortable: true,
                      render: (ticket) => (
                        <select
                          className={cn(
                            "h-7 rounded-full border px-2 text-[10px] font-semibold",
                            statusPillClass(ticket.status),
                          )}
                          value={ticket.status}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            updateStatus(ticket.id, e.target.value as DesignTicketStatus, actorName);
                            toast.success(
                              `Status → ${DESIGN_TICKET_STATUS_LABEL[e.target.value as DesignTicketStatus]}`,
                            );
                          }}
                        >
                          {DESIGN_TICKET_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {DESIGN_TICKET_STATUS_LABEL[status]}
                            </option>
                          ))}
                        </select>
                      ),
                    },
                    {
                      key: "supportManager1",
                      header: "Support 1",
                      sortable: true,
                      render: (ticket) => twoLinePersonName(ticket.supportManager1),
                    },
                    {
                      key: "supportExecutiveName",
                      header: "Support Desk executive",
                      sortable: true,
                      render: (ticket) => {
                        if (!ticket.supportDeskId) {
                          return <span className="text-xs text-muted-foreground">—</span>;
                        }
                        const name = ticket.supportExecutiveName;
                        if (!name) {
                          return <span className="text-xs text-muted-foreground">Unassigned</span>;
                        }
                        return (
                          <div className="flex min-w-[6.5rem] items-center gap-1.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-[9px] font-semibold text-amber-800 dark:text-amber-200">
                              {personInitials(name)}
                            </span>
                            {twoLinePersonName(name)}
                          </div>
                        );
                      },
                    },
                    {
                      key: "daysOpen",
                      header: "Days open",
                      sortable: true,
                      render: (ticket) => (
                        <span
                          className={cn(
                            "text-xs font-medium tabular-nums",
                            ticket.daysOpen >= TICKET_AGING_DAYS
                              ? "text-rose-600 dark:text-rose-400"
                              : ticket.daysOpen >= 3
                                ? "text-amber-600 dark:text-amber-400"
                                : "text-muted-foreground",
                          )}
                          title={`Raised ${formatDate(ticket.createdAt)}`}
                        >
                          {formatDaysOpen(ticket.daysOpen)}
                        </span>
                      ),
                    },
                  ]}
                />
              </motion.div>
            )}
          </div>
        </motion.div>
      </motion.div>

      <CrmTicketPreviewSheet
        ticket={previewTicket}
        open={Boolean(previewId && previewTicket)}
        onOpenChange={(open) => {
          if (!open) setPreviewId(null);
        }}
        actorName={actorName}
        scope="erp"
      />

      <TicketCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        companies={companyOptions}
        actorName={actorName}
        title="Create portal ticket"
        companyLabel="Company"
        onCreated={(ticketId) => setPreviewId(ticketId)}
      />
    </PageWrap>
  );
}
