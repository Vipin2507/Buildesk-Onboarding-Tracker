import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Outlet, useChildMatches, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Eye, Kanban, LifeBuoy, List, Plus } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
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
import { TicketListSearch } from "@/components/tickets/ticket-list-search";
import { Button } from "@/components/ui/button";
import { TICKET_KANBAN_COLUMNS } from "@/data/constants";
import { useSessionFilterState } from "@/hooks/use-session-filter";
import { CRM_TICKET_PROJECT_ID, isCrmTicket } from "@/lib/crm-tickets";
import {
  isTechDeskAdmin,
  isTechDeskAssignee,
  isTechDeskLimitedUser,
  techDeskSelfAssignIds,
} from "@/lib/product-scope";
import {
  formatAssigneeNames,
  ticketHasAssignee,
  ticketSupportAssigneeIds,
} from "@/lib/ticket-assignees";
import { MultiAssigneeSelect } from "@/components/tasks/multi-assignee-select";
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
  useTicketStore,
  useUserStore,
} from "@/stores";
import { waitForCreatedTicket } from "@/stores/useTicketStore";
import type { Ticket, TicketPriority, TicketStatus, TicketType } from "@/types";
import { nowIso } from "@/types/common";

const FILTER_DEFAULTS = {
  kpiFilter: "all" as "all" | "open" | "critical" | "resolved",
  sourceFilter: "all" as "all" | "erp" | "crm",
  typeFilter: "all",
  priorityFilter: "all",
  assigneeFilter: "all",
  stageFilter: "all",
  originFilter: "all",
  dateFrom: "",
  dateTo: "",
  highlightOn: "on",
  tableSearch: "",
};

const SOURCE_CHIPS = [
  { id: "all", label: "All tickets" },
  { id: "erp", label: "ERP" },
  { id: "crm", label: "CRM" },
] as const;

type KpiFilterId = "all" | "open" | "critical" | "resolved";
type SourceId = (typeof SOURCE_CHIPS)[number]["id"];

type BoardTicket = {
  id: string;
  title: string;
  priority: TicketPriority;
  sourceLabel: string;
  clientLabel: string;
  fromTracking: boolean;
};

function TechBoardCard({
  ticket,
  overlay,
  highlightOn,
  onOpen,
}: {
  ticket: BoardTicket;
  overlay?: boolean;
  highlightOn?: boolean;
  onOpen?: (ticketId: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen?.(ticket.id)}
      className={cn(
        "block w-full cursor-grab rounded-lg border border-border/70 bg-background p-2.5 text-left transition-colors active:cursor-grabbing",
        overlay
          ? "shadow-lg ring-1 ring-primary/30"
          : "hover:border-primary/40 hover:bg-primary/[0.03]",
        highlightOn &&
          ticket.fromTracking &&
          "border-amber-400/70 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold text-primary">{ticket.id}</span>
        <span className="text-[10px] font-semibold text-muted-foreground">
          {ticket.fromTracking ? "Tracking" : ticket.sourceLabel}
        </span>
      </div>
      <div className="mt-0.5 text-xs font-medium leading-snug">{ticket.title}</div>
      <div className="mt-1 truncate text-[10px] text-muted-foreground">{ticket.clientLabel}</div>
      <div className="mt-2 flex items-center gap-1.5">
        <span className={cn("h-2 w-2 rounded-full", supportPriorityDot(ticket.priority))} />
        <span className="text-[10px] text-muted-foreground">{ticket.priority}</span>
      </div>
    </button>
  );
}

function TechBoardDraggable({
  ticket,
  highlightOn,
  onOpen,
}: {
  ticket: BoardTicket;
  highlightOn: boolean;
  onOpen: (ticketId: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: ticket.id });
  return (
    <div
      ref={setNodeRef}
      className={cn("touch-none", isDragging && "opacity-40")}
      {...listeners}
      {...attributes}
    >
      <TechBoardCard ticket={ticket} highlightOn={highlightOn} onOpen={onOpen} />
    </div>
  );
}

function TechBoardColumn({
  status,
  tickets,
  highlightOn,
  onOpen,
}: {
  status: TicketStatus;
  tickets: BoardTicket[];
  highlightOn: boolean;
  onOpen: (ticketId: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "rounded-xl border border-border/80 bg-card p-2 shadow-sm transition-colors",
        isOver && "border-primary/50 bg-primary/[0.06]",
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold", supportStatusPill(status))}>
          {status}
        </span>
        <span className="text-[10px] tabular-nums text-muted-foreground">{tickets.length}</span>
      </div>
      <div className="min-h-28 space-y-1.5">
        {tickets.length === 0 ? (
          <p className="py-4 text-center text-[10px] text-muted-foreground">Empty</p>
        ) : (
          tickets.map((ticket) => (
            <TechBoardDraggable
              key={ticket.id}
              ticket={ticket}
              highlightOn={highlightOn}
              onOpen={onOpen}
            />
          ))
        )}
      </div>
    </div>
  );
}

function matchesKpi(ticket: Ticket, kpiFilter: KpiFilterId) {
  if (kpiFilter === "open") return isTicketOpen(ticket);
  if (kpiFilter === "critical") return ticket.priority === "Critical" && isTicketOpen(ticket);
  if (kpiFilter === "resolved") return ticket.status === "Resolved" || ticket.status === "Closed";
  return true;
}

function twoLinePersonName(value?: string | null) {
  const name = value?.trim();
  if (!name) {
    return <span className="block min-h-[2rem] text-xs leading-4 text-muted-foreground">Unassigned</span>;
  }
  const parts = name.split(/\s+/).filter(Boolean);
  const splitAt = Math.max(1, Math.ceil(parts.length / 2));
  return (
    <span className="block min-h-[2rem] text-xs leading-4">
      <span className="block truncate">{parts.slice(0, splitAt).join(" ")}</span>
      <span className="block truncate text-muted-foreground">{parts.slice(splitAt).join(" ") || "\u00A0"}</span>
    </span>
  );
}

export function TechSupportLayout() {
  const childMatches = useChildMatches();
  if (childMatches.length > 0) return <Outlet />;
  return <TechSupportDeskPage />;
}

function TechSupportDeskPage() {
  const navigate = useNavigate();
  const tableRef = useRef<HTMLDivElement>(null);
  const allTickets = useTicketStore((s) => s.tickets);
  const addTicket = useTicketStore((s) => s.addTicket);
  const updateTicket = useTicketStore((s) => s.updateTicket);
  const companies = useCompanyStore((s) => s.companies);
  const accounts = useCrmAccountStore((s) => s.accounts);
  const users = useUserStore((s) => s.users);
  const currentUser = useAuthStore((s) => s.user);

  const [view, setView] = useState<"board" | "list">("list");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    source: "erp" as "erp" | "crm",
    clientId: "",
    title: "",
    description: "",
    type: "Bug" as TicketType,
    priority: "Medium" as TicketPriority,
  });
  const [filters, setFilters] = useSessionFilterState("admin.tech-support.list", FILTER_DEFAULTS);
  const {
    kpiFilter,
    sourceFilter,
    typeFilter,
    priorityFilter,
    assigneeFilter,
    stageFilter,
    originFilter,
    dateFrom,
    dateTo,
    highlightOn,
    tableSearch,
  } = filters;
  const deskHighlightOn = highlightOn !== "off";

  const setFilter = useCallback(
    (patch: Partial<typeof FILTER_DEFAULTS>) => setFilters(patch),
    [setFilters],
  );

  const clientName = useCallback(
    (ticket: Ticket) => {
      if (isCrmTicket(ticket)) {
        return accounts.find((account) => account.id === ticket.companyId)?.name ?? "CRM account";
      }
      return companies.find((company) => company.id === ticket.companyId)?.name ?? "ERP company";
    },
    [accounts, companies],
  );

  const tickets = useMemo(() => {
    if (!isTechDeskLimitedUser(currentUser)) return allTickets;
    return allTickets.filter((ticket) => ticketHasAssignee(ticket, currentUser?.id));
  }, [allTickets, currentUser]);
  const techUsers = useMemo(
    () => users.filter((user) => isTechDeskAssignee(user)),
    [users],
  );
  const userName = useCallback(
    (id?: string) => (id ? users.find((user) => user.id === id)?.name.trim() || "" : ""),
    [users],
  );

  const scoped = useMemo(() => {
    return tickets.filter((ticket) => {
      const crm = isCrmTicket(ticket);
      if (sourceFilter === "erp") return !crm;
      if (sourceFilter === "crm") return crm;
      return true;
    });
  }, [tickets, sourceFilter, accounts]);

  const kpiCounts = useMemo(
    () => ({
      all: scoped.length,
      open: scoped.filter((ticket) => isTicketOpen(ticket)).length,
      critical: scoped.filter((ticket) => ticket.priority === "Critical" && isTicketOpen(ticket)).length,
      resolved: scoped.filter((ticket) => ticket.status === "Resolved" || ticket.status === "Closed").length,
    }),
    [scoped],
  );

  const filtered = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return scoped.filter((ticket) => {
      if (!matchesKpi(ticket, kpiFilter)) return false;
      if (typeFilter !== "all" && ticket.type !== typeFilter) return false;
      if (priorityFilter !== "all" && ticket.priority !== priorityFilter) return false;
      if (stageFilter !== "all" && ticket.status !== stageFilter) return false;
      if (!matchesSupportExecutive(ticket, assigneeFilter)) return false;
      if (originFilter === "tracking" && !isSupportTicketFromTracking(ticket)) return false;
      if (originFilter === "desk" && isSupportTicketFromTracking(ticket)) return false;
      if (!matchesDateRange(ticket.raisedOn, dateFrom, dateTo)) return false;
      if (!q) return true;
      return (
        ticket.title.toLowerCase().includes(q) ||
        ticket.id.toLowerCase().includes(q) ||
        clientName(ticket).toLowerCase().includes(q)
      );
    });
  }, [
    scoped,
    kpiFilter,
    typeFilter,
    priorityFilter,
    assigneeFilter,
    stageFilter,
    originFilter,
    dateFrom,
    dateTo,
    tableSearch,
    clientName,
  ]);

  const displayRows = useMemo(
    () =>
      filtered.map((ticket) => {
        const closed =
          ticket.status === "Resolved" || ticket.status === "Closed" || ticket.status === "Released";
        return {
          ...ticket,
          sourceLabel: isCrmTicket(ticket) ? "CRM" : "ERP",
          clientLabel: clientName(ticket),
          fromTracking: isSupportTicketFromTracking(ticket),
          assigneeName: formatAssigneeNames(ticketSupportAssigneeIds(ticket), userName),
          daysOpen: supportDaysOpen(
            ticket.raisedOn,
            closed ? ticket.resolutionAt || ticket.updatedAt : undefined,
          ),
        };
      }),
    [filtered, clientName, userName],
  );

  const activeFilterCount = [
    kpiFilter !== "all",
    sourceFilter !== "all",
    typeFilter !== "all",
    priorityFilter !== "all",
    assigneeFilter !== "all",
    stageFilter !== "all",
    originFilter !== "all",
    Boolean(dateFrom),
    Boolean(dateTo),
    Boolean(tableSearch),
  ].filter(Boolean).length;

  function clearFilters() {
    setFilters({ ...FILTER_DEFAULTS });
  }

  function openTicket(ticketId: string) {
    void navigate({ to: "/admin/support/$ticketId", params: { ticketId } });
  }

  function onBoardDragStart(event: DragStartEvent) {
    setDraggingId(String(event.active.id));
  }

  function onBoardDragEnd(event: DragEndEvent) {
    setDraggingId(null);
    const ticketId = String(event.active.id);
    const nextStatus = event.over ? String(event.over.id) : "";
    if (!(TICKET_KANBAN_COLUMNS as readonly string[]).includes(nextStatus)) return;
    const ticket = displayRows.find((row) => row.id === ticketId);
    if (!ticket || ticket.status === nextStatus) return;
    updateTicket(ticketId, { status: nextStatus as TicketStatus });
    toast.success(`${ticket.id} moved to ${nextStatus}`);
  }

  function onBoardDragCancel() {
    setDraggingId(null);
  }

  const draggingTicket = draggingId ? displayRows.find((row) => row.id === draggingId) : undefined;
  const boardColumns = TICKET_KANBAN_COLUMNS.filter(
    (status) =>
      status === "Open" ||
      status === "In Progress" ||
      status === "Pending" ||
      status === "Resolved" ||
      status === "Closed" ||
      displayRows.some((row) => row.status === status),
  );

  async function createTicket() {
    if (!form.clientId || form.title.trim().length < 3) {
      toast.error("Choose a client and enter a subject");
      return;
    }
    const today = nowIso().slice(0, 10);
    const draft = addTicket({
      companyId: form.clientId,
      projectId: form.source === "crm" ? CRM_TICKET_PROJECT_ID : "",
      title: form.title.trim(),
      description: form.description.trim() || "Tech support ticket",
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
      source: "erp",
      clientId: "",
      title: "",
      description: "",
      type: "Bug",
      priority: "Medium",
    });
    openTicket(ticket.id);
  }

  const clientOptions =
    form.source === "crm"
      ? [...accounts].sort((a, b) => a.name.localeCompare(b.name))
      : [...companies].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <motion.div variants={ticketPageVariants} initial="hidden" animate="show" className="space-y-3 pb-4">
      <motion.div variants={ticketSectionVariants} className="border-b border-border pb-3 pt-1">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary">
              <LifeBuoy className="h-4 w-4" />
            </span>
            <div>
              <h1 className="text-base font-semibold tracking-tight">Tech Support</h1>
              <p className="text-xs text-muted-foreground">
                {isTechDeskAdmin(currentUser)
                  ? "All ERP and CRM tickets"
                  : isTechDeskLimitedUser(currentUser)
                    ? "Tickets assigned to you"
                    : "ERP and CRM tickets"}{" "}
                · {filtered.length} shown
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-lg border border-border/80 bg-muted/30 p-0.5">
              <button
                type="button"
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs",
                  view === "list" ? "bg-background shadow-sm" : "text-muted-foreground",
                )}
                onClick={() => setView("list")}
              >
                <List className="h-3.5 w-3.5" />
                List
              </button>
              <button
                type="button"
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs",
                  view === "board" ? "bg-background shadow-sm" : "text-muted-foreground",
                )}
                onClick={() => setView("board")}
              >
                <Kanban className="h-3.5 w-3.5" />
                Board
              </button>
            </div>
            <Button size="sm" className="h-8 gap-1 text-xs" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              New ticket
            </Button>
          </div>
        </div>
      </motion.div>

      <div className="flex flex-wrap gap-1.5">
        {SOURCE_CHIPS.map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setFilter({ sourceFilter: chip.id as SourceId })}
            className={cn(
              "h-7 rounded-full border px-3 text-xs font-medium",
              sourceFilter === chip.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {chip.label}
          </button>
        ))}
      </div>

      <CrmSupportKpiCards
        counts={kpiCounts}
        active={kpiFilter}
        onSelect={(id) => {
          setFilter({ kpiFilter: id });
          tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        totalHint={sourceFilter === "crm" ? "CRM accounts" : sourceFilter === "erp" ? "ERP companies" : "ERP and CRM"}
      />

      <DesignTicketFilterBar compact activeFilterCount={activeFilterCount} onClear={clearFilters}>
        <DesignTicketFilterField label="Search">
          <TicketListSearch
            value={tableSearch}
            onChange={(value) => setFilter({ tableSearch: value })}
            placeholder="Search tickets…"
            highlightOn={deskHighlightOn}
            onToggleHighlight={() => setFilter({ highlightOn: deskHighlightOn ? "off" : "on" })}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Type">
          <DesignTicketSelect
            compact
            value={typeFilter}
            onChange={(value) => setFilter({ typeFilter: value })}
            options={[
              { value: "all", label: "All types" },
              ...SUPPORT_TYPES.map((type) => ({ value: type, label: type })),
            ]}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Priority">
          <DesignTicketSelect
            compact
            value={priorityFilter}
            onChange={(value) => setFilter({ priorityFilter: value })}
            options={[
              { value: "all", label: "All priorities" },
              ...SUPPORT_PRIORITIES.map((priority) => ({ value: priority, label: priority })),
            ]}
          />
        </DesignTicketFilterField>
        {isTechDeskLimitedUser(currentUser) ? null : (
          <DesignTicketFilterField label="Executive">
            <DesignTicketSelect
              compact
              value={assigneeFilter}
              onChange={(value) => setFilter({ assigneeFilter: value })}
              options={[
                { value: "all", label: "All executives" },
                { value: "unassigned", label: "Unassigned" },
                ...techUsers.map((user) => ({ value: user.id, label: user.name })),
              ]}
            />
          </DesignTicketFilterField>
        )}
        <DesignTicketFilterField label="Stage">
          <DesignTicketSelect
            compact
            value={stageFilter}
            onChange={(value) => setFilter({ stageFilter: value })}
            options={[
              { value: "all", label: "All stages" },
              ...TICKET_KANBAN_COLUMNS.map((status) => ({ value: status, label: status })),
            ]}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="Origin">
          <DesignTicketSelect
            compact
            value={originFilter}
            onChange={(value) => setFilter({ originFilter: value })}
            options={[
              { value: "all", label: "All origins" },
              { value: "tracking", label: "From Ticket Tracking" },
              { value: "desk", label: "Created on Support Desk" },
            ]}
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="From date">
          <DatePickerField
            compact
            value={dateFrom}
            onChange={(value) => setFilter({ dateFrom: value })}
            placeholder="From"
          />
        </DesignTicketFilterField>
        <DesignTicketFilterField label="To date">
          <DatePickerField
            compact
            value={dateTo}
            onChange={(value) => setFilter({ dateTo: value })}
            placeholder="To"
          />
        </DesignTicketFilterField>
      </DesignTicketFilterBar>

      <div ref={tableRef}>
        {tickets.length === 0 ? (
          <EmptyState
            title={isTechDeskLimitedUser(currentUser) ? "No tickets assigned to you" : "No support tickets yet"}
            description={
              isTechDeskLimitedUser(currentUser)
                ? "Tickets assigned to you from ERP or CRM Support Desk appear here."
                : "ERP and CRM support tickets appear here for the tech team."
            }
            actionLabel="New ticket"
            onAction={() => setCreateOpen(true)}
          />
        ) : filtered.length === 0 ? (
          <EmptyState
            title="No matching tickets"
            description="Try another source, filter, or search."
            actionLabel="Clear filters"
            onAction={clearFilters}
          />
        ) : view === "list" ? (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: TICKET_EASE }}
            className="overflow-hidden rounded-xl border bg-card"
          >
            <DataTable
              flush
              data={displayRows}
              getRowId={(ticket) => ticket.id}
              hideSearch
              density="compact"
              pageSize={25}
              getRowClassName={(ticket) =>
                deskHighlightOn && ticket.fromTracking ? SUPPORT_DESK_ROW_HIGHLIGHT : undefined
              }
              onRowClick={(ticket) => openTicket(ticket.id)}
              actions={(ticket) => (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-muted-foreground hover:text-primary"
                  aria-label="Open ticket"
                  onClick={() => openTicket(ticket.id)}
                >
                  <Eye className="h-3.5 w-3.5" />
                </Button>
              )}
              columns={[
                {
                  key: "id",
                  header: "Ticket ID",
                  sortable: true,
                  render: (ticket) => (
                    <div>
                      <span className="text-xs font-semibold text-primary">{ticket.id}</span>
                      {ticket.fromTracking ? (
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
                  render: (ticket) => (
                    <div className="min-w-[10rem] max-w-[16rem]">
                      <div className="truncate text-xs font-medium">{ticket.title}</div>
                      <div className="truncate text-[10px] text-muted-foreground">Raised {formatDate(ticket.raisedOn)}</div>
                    </div>
                  ),
                },
                {
                  key: "sourceLabel",
                  header: "Source",
                  sortable: true,
                  render: (ticket) => (
                    <span
                      className={cn(
                        "inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold",
                        ticket.sourceLabel === "CRM"
                          ? "bg-violet-500/10 text-violet-700 dark:text-violet-300"
                          : "bg-sky-500/10 text-sky-700 dark:text-sky-300",
                      )}
                    >
                      {ticket.sourceLabel}
                    </span>
                  ),
                },
                {
                  key: "clientLabel",
                  header: "Client",
                  sortable: true,
                  render: (ticket) => <span className="text-xs">{ticket.clientLabel}</span>,
                },
                {
                  key: "type",
                  header: "Type",
                  sortable: true,
                  render: (ticket) => (
                    <span className={cn("inline-flex max-w-[9rem] truncate rounded-full px-2 py-0.5 text-[10px] font-semibold", supportTypePill(ticket.type))}>
                      {ticket.type}
                    </span>
                  ),
                },
                {
                  key: "priority",
                  header: "Priority",
                  sortable: true,
                  render: (ticket) => (
                    <div className="flex items-center gap-1.5" onClick={(event) => event.stopPropagation()}>
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", supportPriorityDot(ticket.priority))} />
                      <select
                        className="h-7 rounded-md border bg-background px-1.5 text-[11px]"
                        value={ticket.priority}
                        onChange={(event) =>
                          updateTicket(ticket.id, { priority: event.target.value as TicketPriority })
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
                  render: (ticket) => (
                    <div className="min-w-[10rem]" onClick={(event) => event.stopPropagation()}>
                      <MultiAssigneeSelect
                        users={techUsers}
                        value={ticketSupportAssigneeIds(ticket)}
                        placeholder="Unassigned"
                        onChange={(ids) =>
                          updateTicket(ticket.id, {
                            assignedUserIds: ids,
                            assignedUserId: ids[0],
                          })
                        }
                      />
                    </div>
                  ),
                },
                {
                  key: "status",
                  header: "Status",
                  sortable: true,
                  render: (ticket) => (
                    <select
                      className={cn("h-7 rounded-full border px-2 text-[10px] font-semibold", supportStatusPill(ticket.status))}
                      value={ticket.status}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) =>
                        updateTicket(ticket.id, { status: event.target.value as TicketStatus })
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
                    >
                      {formatDaysOpen(ticket.daysOpen)}
                    </span>
                  ),
                },
              ]}
            />
          </motion.div>
        ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={pointerWithin}
            onDragStart={onBoardDragStart}
            onDragEnd={onBoardDragEnd}
            onDragCancel={onBoardDragCancel}
          >
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-5">
              {boardColumns.map((status) => (
                <TechBoardColumn
                  key={status}
                  status={status}
                  tickets={displayRows.filter((ticket) => ticket.status === status)}
                  highlightOn={deskHighlightOn}
                  onOpen={openTicket}
                />
              ))}
            </div>
            <DragOverlay>
              {draggingTicket ? (
                <TechBoardCard ticket={draggingTicket} overlay highlightOn={deskHighlightOn} />
              ) : null}
            </DragOverlay>
          </DndContext>
        )}
      </div>

      <EntityFormModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="New tech ticket"
        submitLabel="Create ticket"
        onSubmit={createTicket}
      >
        <div className="grid gap-3">
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Source</span>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={form.source}
              onChange={(event) =>
                setForm({ ...form, source: event.target.value as "erp" | "crm", clientId: "" })
              }
            >
              <option value="erp">ERP</option>
              <option value="crm">CRM</option>
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">{form.source === "crm" ? "Account" : "Company"}</span>
            <select
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={form.clientId}
              onChange={(event) => setForm({ ...form, clientId: event.target.value })}
            >
              <option value="">Choose…</option>
              {clientOptions.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Subject</span>
            <input
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
            />
          </label>
          <label className="text-xs">
            <span className="mb-1 block text-muted-foreground">Description</span>
            <textarea
              className="min-h-20 w-full rounded-md border bg-background px-2 py-1.5 text-sm"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs">
              <span className="mb-1 block text-muted-foreground">Type</span>
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={form.type}
                onChange={(event) => setForm({ ...form, type: event.target.value as TicketType })}
              >
                {SUPPORT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              <span className="mb-1 block text-muted-foreground">Priority</span>
              <select
                className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                value={form.priority}
                onChange={(event) => setForm({ ...form, priority: event.target.value as TicketPriority })}
              >
                {SUPPORT_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </EntityFormModal>
    </motion.div>
  );
}
