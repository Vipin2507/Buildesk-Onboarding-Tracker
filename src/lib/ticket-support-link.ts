import { ticketSupportAssigneeIds } from "@/lib/ticket-assignees";
import type { DesignTicket } from "@/types/design-ticket";
import type { Ticket } from "@/types/ticket";

/** Amber row treatment for tickets that sit on both Ticket Tracking and Support Desk. */
export const SUPPORT_DESK_ROW_HIGHLIGHT =
  "!bg-amber-50 hover:!bg-amber-100/90 dark:!bg-amber-500/10 dark:hover:!bg-amber-500/15 shadow-[inset_3px_0_0_0_#d97706]";

export function ticketDateYmd(value?: string | null): string {
  return value?.trim().slice(0, 10) ?? "";
}

export function matchesDateRange(value: string | null | undefined, from: string, to: string): boolean {
  if (!from && !to) return true;
  const ymd = ticketDateYmd(value);
  if (!ymd) return false;
  if (from && ymd < from) return false;
  if (to && ymd > to) return false;
  return true;
}

export function linkedDesignTicketIds(
  designTickets: Array<Pick<DesignTicket, "id" | "supportTicketId">>,
  supportTickets: Array<Pick<Ticket, "id" | "sourceDesignTicketId">>,
): Set<string> {
  const ids = new Set<string>();
  for (const ticket of designTickets) {
    if (ticket.supportTicketId?.trim()) ids.add(ticket.id);
  }
  for (const ticket of supportTickets) {
    const sourceId = ticket.sourceDesignTicketId?.trim();
    if (sourceId) ids.add(sourceId);
  }
  return ids;
}

export function isSupportTicketFromTracking(
  ticket: Pick<Ticket, "sourceDesignTicketId">,
): boolean {
  return Boolean(ticket.sourceDesignTicketId?.trim());
}

export function supportTicketForDesignTicket(
  design: Pick<DesignTicket, "id" | "supportTicketId">,
  supportTickets: Ticket[],
): Ticket | undefined {
  const linkedId = design.supportTicketId?.trim();
  if (linkedId) {
    const linked = supportTickets.find((ticket) => ticket.id === linkedId);
    if (linked) return linked;
  }
  return supportTickets.find((ticket) => ticket.sourceDesignTicketId === design.id);
}

export function supportTicketExecutiveIds(ticket: {
  assignedUserId?: string | null;
  assignedUserIds?: string[] | null;
  developerId?: string | null;
}): string[] {
  const assigned = ticketSupportAssigneeIds(ticket);
  if (assigned.length > 0) return assigned;
  return ticket.developerId?.trim() ? [ticket.developerId.trim()] : [];
}

export function matchesSupportExecutive(
  ticket: {
    assignedUserId?: string | null;
    assignedUserIds?: string[] | null;
    developerId?: string | null;
  },
  executiveFilter: string,
): boolean {
  if (executiveFilter === "all") return true;
  const ids = supportTicketExecutiveIds(ticket);
  if (executiveFilter === "unassigned") return ids.length === 0;
  return ids.includes(executiveFilter);
}
