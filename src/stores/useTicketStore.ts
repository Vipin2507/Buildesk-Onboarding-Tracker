import type { Ticket, TicketActivity, TicketStatus } from "@/types";
import { nowIso } from "@/types";
import { isCrmTicket } from "@/lib/crm-tickets";
import { mergeRemoteTicketsByUpdatedAt } from "@/lib/ticket-live-sync";
import { primaryAssigneeId, ticketSupportAssigneeIds } from "@/lib/ticket-assignees";
import {
  isTicketLinkSyncing,
  supportStatusToDesignStatus,
  withTicketLinkSyncGuard,
} from "@/lib/ticket-link-sync";
import { logActivity } from "./useActivityStore";
import { notifyInApp } from "./useNotificationStore";
import { createStore, touch } from "./persist";
import {
  createTicket as apiCreate,
  updateTicket as apiUpdate,
  deleteTicket as apiDelete,
  listTicketActivities as apiListActivities,
} from "@/lib/api";
import { serverSync, serverSyncTracked, waitForSync } from "@/lib/sync";
import {
  dispatchAutomationTrigger,
  isClosedTicketStatus,
} from "@/services/automation";
import { dispatchCrmAutomationTrigger } from "@/services/crm-automation";

function syncLinkedDesignTicketStatus(ticket: Ticket, status: TicketStatus) {
  if (!ticket.sourceDesignTicketId || isTicketLinkSyncing()) return;
  withTicketLinkSyncGuard(() => {
    // Lazy import avoids circular init with useDesignTicketStore.
    const { useDesignTicketStore } = require("./useDesignTicketStore") as typeof import("./useDesignTicketStore");
    const designStatus = supportStatusToDesignStatus(status);
    useDesignTicketStore.getState().updateStatus(ticket.sourceDesignTicketId!, designStatus, "Support Desk");
  });
}

function ticketNotifyHref(ticket: Pick<Ticket, "id" | "projectId" | "companyId">) {
  return isCrmTicket(ticket as Ticket) ? `/crm/support/${ticket.id}` : `/support/${ticket.id}`;
}

const createdTicketIds = new Map<string, string>();

function nextLocalTicketId(tickets: Ticket[]) {
  let max = 1000;
  for (const ticket of tickets) {
    const match = /^TKT-(\d+)$/.exec(ticket.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `TKT-${max + 1}`;
}

function remapTicketId(fromId: string, toId: string) {
  if (fromId === toId) return;
  const { useDesignTicketStore } = require("./useDesignTicketStore") as typeof import("./useDesignTicketStore");
  useDesignTicketStore.setState((state) => ({
    tickets: state.tickets.map((ticket) =>
      ticket.supportTicketId === fromId ? { ...ticket, supportTicketId: toId } : ticket,
    ),
  }));
  const { useChatStore } = require("./useChatStore") as typeof import("./useChatStore");
  useChatStore.setState((state) => ({
    sessions: state.sessions.map((session) =>
      session.linkedTicketId === fromId ? { ...session, linkedTicketId: toId } : session,
    ),
  }));
}

function ticketRecipientIds(
  ticket: Pick<Ticket, "assignedUserId" | "assignedUserIds" | "backendAssigneeId" | "developerId">,
) {
  return [...ticketSupportAssigneeIds(ticket), ticket.backendAssigneeId, ticket.developerId].filter(
    (id): id is string => Boolean(id?.trim()),
  );
}

function dispatchTicketAutomation(
  trigger: Parameters<typeof dispatchAutomationTrigger>[0],
  ticket: Ticket,
  opts?: { replyMessage?: string },
) {
  if (isCrmTicket(ticket)) {
    dispatchCrmAutomationTrigger(trigger, ticket, opts);
    return;
  }
  dispatchAutomationTrigger(trigger, ticket, opts);
}

type TicketState = {
  tickets: Ticket[];
  activities: TicketActivity[];
  hydrateTickets: (tickets: Ticket[]) => void;
  setActivities: (activities: TicketActivity[]) => void;
  addTicket: (
    data: Omit<
      Ticket,
      | "id"
      | "createdAt"
      | "updatedAt"
      | "backendAssigned"
      | "resolutionStatus"
      | "actionTaken"
      | "resolutionNotes"
    > &
      Partial<
        Pick<
          Ticket,
          | "backendAssigned"
          | "resolutionStatus"
          | "actionTaken"
          | "resolutionNotes"
          | "sourceDesignTicketId"
        >
      >,
  ) => Ticket;
  updateTicket: (id: string, data: Partial<Ticket> & { updateRemark?: string }) => void;
  deleteTicket: (id: string) => Ticket | undefined;
  moveTicket: (id: string, status: TicketStatus) => void;
  bulkDeleteTickets: (ticketIds: string[]) => void;
  bulkAssignDeveloper: (ticketIds: string[], developerId: string) => void;
  bulkAssignOwner: (ticketIds: string[], assignedUserId: string | undefined) => void;
  bulkUpdateStatus: (ticketIds: string[], status: TicketStatus) => void;
  bulkUpdatePriority: (ticketIds: string[], priority: Ticket["priority"]) => void;
  getById: (id: string) => Ticket | undefined;
};

export const useTicketStore = createStore<TicketState>((set, get) => ({
  tickets: [],
  activities: [],
  hydrateTickets: (tickets) =>
    set((s) => ({ tickets: mergeRemoteTicketsByUpdatedAt(s.tickets, tickets) })),
  setActivities: (activities) => set({ activities }),

  addTicket: (data) => {
    const now = nowIso();
    const ticket: Ticket = {
      ...data,
      description: data.description ?? "",
      projectId: data.projectId ?? "",
      sourceDesignTicketId: data.sourceDesignTicketId,
      assignedUserId: primaryAssigneeId(ticketSupportAssigneeIds(data)),
      assignedUserIds: ticketSupportAssigneeIds(data),
      actionTaken: data.actionTaken ?? "",
      backendAssigned: data.backendAssigned ?? false,
      backendAssigneeId: data.backendAssigneeId,
      backendForwardedAt: data.backendForwardedAt,
      resolutionStatus: data.resolutionStatus ?? "Not Resolved",
      resolutionAt: data.resolutionAt,
      etaRevisedAt: data.etaRevisedAt,
      resolutionNotes: data.resolutionNotes ?? "",
      id: nextLocalTicketId(get().tickets),
      createdAt: now,
      updatedAt: now,
    };
    set((s) => ({ tickets: [ticket, ...s.tickets] }));
    logActivity({ who: "You", what: `Created ticket ${ticket.id}: ${ticket.title}`, kind: "info" });
    notifyInApp({
      title: `New ticket ${ticket.id}`,
      body: ticket.title,
      kind: ticket.priority === "Critical" ? "danger" : "info",
      href: ticketNotifyHref(ticket),
      companyId: ticket.companyId,
      ticketId: ticket.id,
      recipientUserIds: ticketRecipientIds(ticket),
      gate: isCrmTicket(ticket) ? "none" : "ticket",
    });
    void serverSyncTracked(`ticket-create:${ticket.id}`, "createTicket", () =>
      apiCreate({
        data: {
          id: ticket.id,
          type: ticket.type,
          title: ticket.title,
          priority: ticket.priority,
          status: ticket.status,
          raisedOn: ticket.raisedOn,
          eta: ticket.eta,
          developerId: ticket.developerId,
          companyId: ticket.companyId,
          projectId: ticket.projectId || undefined,
          description: ticket.description,
          sourceDesignTicketId: ticket.sourceDesignTicketId,
          assignedUserId: ticket.assignedUserId,
          assignedUserIds: ticket.assignedUserIds,
          actionTaken: ticket.actionTaken,
          backendAssigned: ticket.backendAssigned,
          backendAssigneeId: ticket.backendAssigneeId,
          backendForwardedAt: ticket.backendForwardedAt,
          resolutionStatus: ticket.resolutionStatus,
          resolutionAt: ticket.resolutionAt,
          etaRevisedAt: ticket.etaRevisedAt,
          resolutionNotes: ticket.resolutionNotes,
        },
      }).then(async (saved) => {
        const persisted = (saved as Ticket | undefined) ?? ticket;
        createdTicketIds.set(ticket.id, persisted.id);
        if (persisted.id !== ticket.id) remapTicketId(ticket.id, persisted.id);
        set((s) => ({
          tickets: s.tickets.map((row) => (row.id === ticket.id ? persisted : row)),
        }));
        const activities = await apiListActivities({ data: { ticketId: persisted.id } });
        set((s) => ({
          activities: [
            ...activities,
            ...s.activities.filter((activity) => activity.ticketId !== ticket.id && activity.ticketId !== persisted.id),
          ],
        }));
        return persisted;
      }),
    ).catch(() => {
      set((s) => ({ tickets: s.tickets.filter((row) => row.id !== ticket.id) }));
    });
    dispatchTicketAutomation("ticket-created", ticket);
    return ticket;
  },

  updateTicket: (id, data) => {
    const prev = get().getById(id);
    const { updateRemark, ...patch } = data;
    const nextPatch = { ...patch };
    if (patch.assignedUserIds !== undefined || patch.assignedUserId !== undefined) {
      const ids = ticketSupportAssigneeIds({
        assignedUserIds: patch.assignedUserIds,
        assignedUserId: patch.assignedUserId,
      });
      nextPatch.assignedUserIds = ids;
      nextPatch.assignedUserId = primaryAssigneeId(ids);
    }
    set((s) => ({ tickets: s.tickets.map((t) => (t.id === id ? touch({ ...t, ...nextPatch }) : t)) }));
    const ticket = get().getById(id);
    if (ticket) logActivity({ who: "You", what: `Updated ticket ${id}`, kind: "info" });
    if (prev && data.status && data.status !== prev.status) {
      const t = ticket ?? prev;
      notifyInApp({
        title: `${id} → ${data.status}`,
        body: t.title,
        kind: "info",
        href: ticketNotifyHref(t),
        companyId: t.companyId,
        ticketId: id,
        recipientUserIds: ticketRecipientIds(t),
        gate: isCrmTicket(t) ? "none" : "ticket",
      });
    }
    if (prev && data.developerId && data.developerId !== prev.developerId) {
      const t = ticket ?? prev;
      notifyInApp({
        title: `${id} reassigned`,
        body: t.title,
        kind: "info",
        href: ticketNotifyHref(t),
        companyId: t.companyId,
        ticketId: id,
        recipientUserIds: ticketRecipientIds(t),
        gate: isCrmTicket(t) ? "none" : "ticket",
      });
    }
    serverSync("updateTicket", () =>
      apiUpdate({ data: { id, patch: { ...nextPatch, updateRemark } } }).then(async (saved) => {
        if (saved) {
          set((s) => ({ tickets: s.tickets.map((t) => (t.id === id ? saved as Ticket : t)) }));
        }
        const activities = await apiListActivities({ data: { ticketId: id } });
        set((s) => ({
          activities: [...activities, ...s.activities.filter((a) => a.ticketId !== id)],
        }));
        return saved;
      }),
    );
    const updated = get().getById(id);
    if (updated) {
      if (updateRemark?.trim() && !updateRemark.trim().startsWith("[Internal]")) {
        dispatchTicketAutomation("ticket-reply-from-team", updated, {
          replyMessage: updateRemark.trim(),
        });
      } else if (data.status && prev && data.status !== prev.status) {
        dispatchTicketAutomation(
          isClosedTicketStatus(data.status) ? "ticket-closed" : "ticket-updated",
          updated,
        );
        syncLinkedDesignTicketStatus(updated, data.status);
      } else if (data.status && !prev) {
        dispatchTicketAutomation(
          isClosedTicketStatus(data.status) ? "ticket-closed" : "ticket-updated",
          updated,
        );
        syncLinkedDesignTicketStatus(updated, data.status);
      }
    }
  },

  deleteTicket: (id) => {
    const ticket = get().getById(id);
    set((s) => ({ tickets: s.tickets.filter((t) => t.id !== id) }));
    if (ticket) {
      logActivity({ who: "You", what: `Deleted ticket ${id}`, kind: "warning" });
      serverSync("deleteTicket", () => apiDelete({ data: { id } }));
    }
    return ticket;
  },

  moveTicket: (id, status) => {
    const prev = get().getById(id);
    if (prev?.status === status) return;
    set((s) => ({ tickets: s.tickets.map((t) => (t.id === id ? touch({ ...t, status }) : t)) }));
    logActivity({ who: "You", what: `Ticket ${id} moved to ${status}`, kind: "info" });
    notifyInApp({
      title: `${id} → ${status}`,
      body: prev?.title ?? "Ticket status updated",
      kind: "info",
      href: prev ? ticketNotifyHref(prev) : `/support/${id}`,
      companyId: prev?.companyId,
      ticketId: id,
      recipientUserIds: prev ? ticketRecipientIds(prev) : undefined,
      gate: prev && isCrmTicket(prev) ? "none" : "ticket",
    });
    serverSync("moveTicket", () => apiUpdate({ data: { id, patch: { status } } }));
    const updated = get().getById(id);
    if (updated) {
      dispatchTicketAutomation(
        isClosedTicketStatus(status) ? "ticket-closed" : "ticket-updated",
        updated,
      );
      syncLinkedDesignTicketStatus(updated, status);
    }
  },

  getById: (id) => get().tickets.find((t) => t.id === id),

  bulkDeleteTickets: (ticketIds) => {
    for (const id of ticketIds) {
      get().deleteTicket(id);
    }
  },

  bulkAssignDeveloper: (ticketIds, developerId) => {
    for (const id of ticketIds) {
      get().updateTicket(id, { developerId });
    }
  },

  bulkAssignOwner: (ticketIds, assignedUserId) => {
    for (const id of ticketIds) {
      get().updateTicket(id, {
        assignedUserId: assignedUserId || undefined,
        assignedUserIds: assignedUserId ? [assignedUserId] : [],
      });
    }
  },

  bulkUpdateStatus: (ticketIds, status) => {
    for (const id of ticketIds) {
      get().moveTicket(id, status);
    }
  },

  bulkUpdatePriority: (ticketIds, priority) => {
    for (const id of ticketIds) {
      get().updateTicket(id, { priority });
    }
  },
}));

export async function waitForCreatedTicket(ticketId: string) {
  await waitForSync(`ticket-create:${ticketId}`);
  const persistedId = createdTicketIds.get(ticketId) ?? ticketId;
  return useTicketStore.getState().getById(persistedId) ?? null;
}
