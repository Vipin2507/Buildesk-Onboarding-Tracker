import { useNavigate } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useMemo } from "react";

import {
  supportPriorityDot,
  supportStatusPill,
  supportTypePill,
} from "@/components/crm/support/crm-support-visual";
import {
  DesignTicketPageHeader,
  DesignTicketSection,
} from "@/components/design-ticket/design-ticket-shared";
import { EntityNotFound } from "@/components/empty-state";
import { DetailPageSkeleton } from "@/components/loading-skeleton";
import { Button } from "@/components/ui/button";
import { TICKET_KANBAN_COLUMNS } from "@/data/constants";
import { useDetailLoading } from "@/hooks/use-detail-loading";
import { isCrmTicket } from "@/lib/crm-tickets";
import { isTechDeskAssignee, isTechDeskUser } from "@/lib/product-scope";
import { SUPPORT_PRIORITIES, SUPPORT_TYPES } from "@/lib/support-tracking";
import { cn, formatDate } from "@/lib/utils";
import {
  useAuthStore,
  useCompanyStore,
  useCrmAccountStore,
  useTicketActivities,
  useTicketStore,
  useUserStore,
} from "@/stores";
import type { TicketPriority, TicketStatus, TicketType } from "@/types";

export function TechSupportTicketPage({ ticketId }: { ticketId: string }) {
  const navigate = useNavigate();
  const loading = useDetailLoading();
  const ticket = useTicketStore((s) => s.tickets.find((row) => row.id === ticketId));
  const updateTicket = useTicketStore((s) => s.updateTicket);
  const activities = useTicketActivities(ticketId);
  const companies = useCompanyStore((s) => s.companies);
  const accounts = useCrmAccountStore((s) => s.accounts);
  const users = useUserStore((s) => s.users);
  const currentUser = useAuthStore((s) => s.user);
  const techUsers = useMemo(
    () => users.filter((user) => isTechDeskAssignee(user) || user.id === ticket?.assignedUserId),
    [users, ticket?.assignedUserId],
  );

  if (loading) return <DetailPageSkeleton />;
  if (!ticket || (isTechDeskUser(currentUser) && ticket.assignedUserId !== currentUser?.id)) {
    return <EntityNotFound entity="Ticket" listPath="/admin/support" listLabel="Tech Support" />;
  }

  const crm = isCrmTicket(ticket);
  const clientName = crm
    ? accounts.find((account) => account.id === ticket.companyId)?.name ?? "CRM account"
    : companies.find((company) => company.id === ticket.companyId)?.name ?? "ERP company";

  return (
    <div className="space-y-3 pb-4">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-2 gap-1.5 text-muted-foreground"
        onClick={() => void navigate({ to: "/admin/support" })}
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Tech Support
      </Button>

      <DesignTicketPageHeader compact title={ticket.title} />
      <p className="text-xs text-muted-foreground">
        {ticket.id} · {crm ? "CRM" : "ERP"} · {clientName}
      </p>

      <div className="grid gap-2.5 lg:grid-cols-[1fr_280px]">
        <DesignTicketSection compact title="Details">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div className="sm:col-span-2">
              <dt className="text-[10px] uppercase text-muted-foreground">Description</dt>
              <dd className="mt-0.5 whitespace-pre-wrap text-sm">{ticket.description || "—"}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase text-muted-foreground">Type</dt>
              <dd className="mt-1">
                <select
                  className={cn("h-8 w-full rounded-full border px-2 text-xs font-semibold", supportTypePill(ticket.type))}
                  value={ticket.type}
                  onChange={(event) => updateTicket(ticket.id, { type: event.target.value as TicketType })}
                >
                  {SUPPORT_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase text-muted-foreground">Priority</dt>
              <dd className="mt-1 flex items-center gap-2">
                <span className={cn("h-2 w-2 shrink-0 rounded-full", supportPriorityDot(ticket.priority))} />
                <select
                  className="h-8 w-full rounded-md border bg-background px-2 text-xs"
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
              </dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <select
                  className={cn("h-8 w-full rounded-full border px-2 text-xs font-semibold", supportStatusPill(ticket.status))}
                  value={ticket.status}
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
              </dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase text-muted-foreground">Assignee</dt>
              <dd className="mt-1">
                <select
                  className="h-8 w-full rounded border bg-background px-2 text-xs"
                  value={ticket.assignedUserId ?? ""}
                  onChange={(event) =>
                    updateTicket(ticket.id, { assignedUserId: event.target.value || undefined })
                  }
                >
                  <option value="">Unassigned</option>
                  {techUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.name}
                    </option>
                  ))}
                </select>
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[10px] uppercase text-muted-foreground">Action taken</dt>
              <dd className="mt-1">
                <textarea
                  className="min-h-[72px] w-full rounded border bg-background px-2 py-1.5 text-xs"
                  defaultValue={ticket.actionTaken ?? ""}
                  onBlur={(event) => updateTicket(ticket.id, { actionTaken: event.target.value })}
                  placeholder="Notes on work done…"
                />
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[10px] uppercase text-muted-foreground">Resolution notes</dt>
              <dd className="mt-1">
                <textarea
                  className="min-h-[72px] w-full rounded border bg-background px-2 py-1.5 text-xs"
                  defaultValue={ticket.resolutionNotes ?? ""}
                  onBlur={(event) => updateTicket(ticket.id, { resolutionNotes: event.target.value })}
                  placeholder="How this ticket was resolved…"
                />
              </dd>
            </div>
          </dl>
        </DesignTicketSection>

        <div className="space-y-2.5">
          <DesignTicketSection compact title="Meta">
            <dl className="space-y-2 text-sm">
              <div>
                <dt className="text-[10px] uppercase text-muted-foreground">Source</dt>
                <dd className="mt-0.5 font-medium">{crm ? "CRM" : "ERP"}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-muted-foreground">Client</dt>
                <dd className="mt-0.5 font-medium">{clientName}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-muted-foreground">Raised</dt>
                <dd>{formatDate(ticket.raisedOn)}</dd>
              </div>
              <div>
                <dt className="text-[10px] uppercase text-muted-foreground">ETA</dt>
                <dd>{ticket.eta ? formatDate(ticket.eta) : "—"}</dd>
              </div>
            </dl>
          </DesignTicketSection>
          <DesignTicketSection compact title="Activity">
            {activities.length === 0 ? (
              <p className="text-xs text-muted-foreground">No activity yet.</p>
            ) : (
              <ul className="space-y-2">
                {activities.slice(0, 12).map((activity) => (
                  <li key={activity.id} className="text-xs">
                    <div className="font-medium">{activity.actorName}</div>
                    <div className="text-muted-foreground">
                      {activity.eventType.replaceAll("_", " ")}
                      {activity.remark ? ` · ${activity.remark}` : ""}
                    </div>
                    <div className="text-[10px] text-muted-foreground">{formatDate(activity.createdAt)}</div>
                  </li>
                ))}
              </ul>
            )}
          </DesignTicketSection>
        </div>
      </div>
    </div>
  );
}
