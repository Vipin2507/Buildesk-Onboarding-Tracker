import { differenceInCalendarDays, isValid, parseISO } from "date-fns";

import { ticketCategoryStyle } from "@/components/crm/tickets/crm-tickets-format";
import type { TicketPriority, TicketStatus, TicketType } from "@/types";

export function supportPriorityDot(priority: TicketPriority) {
  if (priority === "Critical" || priority === "High") return "bg-rose-500";
  if (priority === "Medium") return "bg-amber-500";
  return "bg-emerald-500";
}

export function supportStatusPill(status: TicketStatus) {
  if (status === "Open" || status === "New") {
    return "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300";
  }
  if (status === "Resolved" || status === "Released" || status === "Closed") {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300";
  }
  return "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-300";
}

export function supportTypePill(type: TicketType | string) {
  return ticketCategoryStyle(type).bg;
}

export function supportDaysOpen(raisedOn: string, endOn?: string) {
  const start = parseSupportDate(raisedOn);
  if (!start) return 0;
  const end = endOn ? parseSupportDate(endOn) : new Date();
  if (!end) return 0;
  return Math.max(0, differenceInCalendarDays(end, start));
}

function parseSupportDate(value: string) {
  const raw = value.trim();
  if (!raw) return null;
  const date = raw.includes("T") || raw.includes(" ") ? parseISO(raw) : new Date(`${raw}T00:00:00`);
  return isValid(date) ? date : null;
}
