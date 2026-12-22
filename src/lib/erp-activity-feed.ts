import { isCrmTicket } from "@/lib/crm-tickets";
import type { ActivityEntry, ActivityKind } from "@/types";
import type { ClientVisit, FollowUpTask } from "@/types/crm";
import type { ErpMeeting } from "@/types/erp-meeting";
import { ERP_MEETING_TYPE_LABELS } from "@/types/erp-meeting";
import type { Ticket } from "@/types/ticket";

export type ErpActivityCategory = "all" | "meeting" | "task" | "visit" | "ticket" | "tracker";

export type ErpActivityDateRange = "7d" | "30d" | "90d" | "all";

export type ErpActivityItem = {
  id: string;
  what: string;
  who: string;
  createdAt: string;
  kind: ActivityKind;
  category: Exclude<ErpActivityCategory, "all">;
  entityId: string;
  companyId?: string;
  companyName?: string;
  remarks?: string;
};

export const ERP_ACTIVITY_CATEGORY_LABEL: Record<ErpActivityCategory, string> = {
  all: "All",
  meeting: "Meetings",
  task: "Tasks",
  visit: "Visits",
  ticket: "Tickets",
  tracker: "Tracker",
};

export const ERP_ACTIVITY_STATUS_LABEL: Record<ActivityKind, string> = {
  success: "Done",
  info: "Update",
  warning: "Attention",
  danger: "Issue",
};

type Named = { id: string; name: string };

function nameOf(people: Named[], id?: string) {
  if (!id) return "";
  return people.find((person) => person.id === id)?.name ?? "";
}

function companyName(companies: Named[], companyId?: string) {
  if (!companyId) return "";
  return companies.find((company) => company.id === companyId)?.name ?? "";
}

export function buildErpActivityFeed(input: {
  companies: Named[];
  users: Named[];
  meetings: ErpMeeting[];
  tasks: FollowUpTask[];
  visits: ClientVisit[];
  tickets: Ticket[];
  activities: ActivityEntry[];
  /** Project id -> ERP company id, so unscoped tracker logs stay on the ERP side. */
  projectCompanyId?: Map<string, string>;
}): ErpActivityItem[] {
  const companyIds = new Set(input.companies.map((company) => company.id));
  const items: ErpActivityItem[] = [];

  for (const meeting of input.meetings) {
    if (!companyIds.has(meeting.companyId)) continue;
    const kind: ActivityKind =
      meeting.status === "completed"
        ? "success"
        : meeting.status === "cancelled" || meeting.status === "no_show"
          ? "danger"
          : meeting.status === "postponed"
            ? "warning"
            : "info";
    items.push({
      id: `meeting-${meeting.id}`,
      entityId: meeting.id,
      category: "meeting",
      what: meeting.title || ERP_MEETING_TYPE_LABELS[meeting.meetingType],
      who: nameOf(input.users, meeting.hostUserId) || meeting.attendeeName || "Unassigned",
      createdAt: meeting.updatedAt || meeting.createdAt || meeting.startsAt,
      kind,
      companyId: meeting.companyId,
      companyName: companyName(input.companies, meeting.companyId),
      remarks: meeting.outcome || meeting.notes,
    });
  }

  for (const task of input.tasks) {
    if (task.productScope === "crm") continue;
    if (!companyIds.has(task.companyId)) continue;
    const kind: ActivityKind =
      task.status === "completed"
        ? "success"
        : task.status === "overdue" || task.status === "blocked"
          ? "warning"
          : "info";
    items.push({
      id: `task-${task.id}`,
      entityId: task.id,
      category: "task",
      what: task.title,
      who: nameOf(input.users, task.assigneeUserId) || "Unassigned",
      createdAt: task.updatedAt || task.createdAt,
      kind,
      companyId: task.companyId,
      companyName: companyName(input.companies, task.companyId),
      remarks: task.latestRemark || task.description,
    });
  }

  for (const visit of input.visits) {
    if (!companyIds.has(visit.companyId)) continue;
    const kind: ActivityKind =
      visit.status === "completed"
        ? "success"
        : visit.status === "cancelled" || visit.status === "no_show"
          ? "danger"
          : "info";
    items.push({
      id: `visit-${visit.id}`,
      entityId: visit.id,
      category: "visit",
      what: visit.purpose || visit.visitType || "Client visit",
      who: nameOf(input.users, visit.assignedUserId) || visit.contactName || "Unassigned",
      createdAt: visit.updatedAt || visit.createdAt || visit.scheduledAt,
      kind,
      companyId: visit.companyId,
      companyName: companyName(input.companies, visit.companyId),
      remarks: visit.outcome || visit.remarks || visit.notes,
    });
  }

  for (const ticket of input.tickets) {
    if (isCrmTicket(ticket)) continue;
    if (!companyIds.has(ticket.companyId)) continue;
    const kind: ActivityKind =
      ticket.status === "Resolved" || ticket.status === "Closed" || ticket.status === "Released"
        ? "success"
        : ticket.priority === "Critical"
          ? "danger"
          : ticket.status === "Pending"
            ? "warning"
            : "info";
    items.push({
      id: `ticket-${ticket.id}`,
      entityId: ticket.id,
      category: "ticket",
      what: ticket.title,
      who:
        (ticket.assignedUserIds?.length
          ? ticket.assignedUserIds
          : ticket.assignedUserId
            ? [ticket.assignedUserId]
            : ticket.developerId
              ? [ticket.developerId]
              : []
        )
          .map((id) => nameOf(input.users, id))
          .filter(Boolean)
          .join(", ") || "Unassigned",
      createdAt: ticket.updatedAt || ticket.createdAt || ticket.raisedOn,
      kind,
      companyId: ticket.companyId,
      companyName: companyName(input.companies, ticket.companyId),
      remarks: ticket.actionTaken || ticket.resolutionNotes,
    });
  }

  for (const entry of input.activities) {
    const projectCompany = entry.projectId ? input.projectCompanyId?.get(entry.projectId) : undefined;
    const companyId = companyIds.has(entry.companyId ?? "") ? entry.companyId : projectCompany;
    if (!companyId || !companyIds.has(companyId)) continue;
    items.push({
      id: `log-${entry.id}`,
      entityId: entry.id,
      category: "tracker",
      what: entry.what,
      who: entry.who || "System",
      createdAt: entry.createdAt,
      kind: entry.kind,
      companyId,
      companyName: companyName(input.companies, companyId),
    });
  }

  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function erpActivityRangeStart(range: ErpActivityDateRange): string | null {
  if (range === "all") return null;
  const date = new Date();
  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  date.setDate(date.getDate() - days);
  return date.toISOString();
}

export function filterErpActivityItems(
  items: ErpActivityItem[],
  filters: {
    category?: ErpActivityCategory;
    companyId?: string;
    kind?: ActivityKind | "all";
    query?: string;
    user?: string;
    dateRange?: ErpActivityDateRange;
    dateFrom?: string;
    dateTo?: string;
  },
): ErpActivityItem[] {
  const query = filters.query?.trim().toLowerCase();
  const rangeStart = filters.dateRange ? erpActivityRangeStart(filters.dateRange) : null;
  const dateFrom = filters.dateFrom?.trim();
  const dateTo = filters.dateTo?.trim();
  return items.filter((item) => {
    if (filters.category && filters.category !== "all" && item.category !== filters.category) return false;
    if (filters.companyId && filters.companyId !== "all" && item.companyId !== filters.companyId) return false;
    if (filters.kind && filters.kind !== "all" && item.kind !== filters.kind) return false;
    if (filters.user && filters.user !== "all") {
      if (filters.user === "unassigned") {
        if (item.who && item.who !== "Unassigned") return false;
      } else if (item.who !== filters.user) return false;
    }
    const day = item.createdAt.slice(0, 10);
    if (dateFrom && day < dateFrom) return false;
    if (dateTo && day > dateTo) return false;
    if (!dateFrom && !dateTo && rangeStart && item.createdAt < rangeStart) return false;
    if (!query) return true;
    return [item.what, item.who, item.companyName, item.remarks]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}
