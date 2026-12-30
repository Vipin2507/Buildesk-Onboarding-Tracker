import type {
  DesignTicket,
  DesignTicketAttachment,
  DesignTicketMessage,
  DesignTicketPriority,
  DesignTicketStatus,
} from "@/types/design-ticket";
import { newId, nowIso } from "@/types";
import {
  addDesignTicketMessage,
  addPortalDesignTicketMessage,
  assignDesignTicket,
  createDesignTicket,
  createPortalDesignTicket,
  deleteDesignTicket,
  linkDesignTicketToSupportDesk,
  listPortalDesignTickets,
  updateDesignTicketPriority,
  updateDesignTicketStatus,
} from "@/lib/api";
import { CRM_TICKET_PROJECT_ID } from "@/lib/crm-tickets";
import { mergeRemoteTicketsByUpdatedAt } from "@/lib/ticket-live-sync";
import { designTicketAssigneeIds, primaryAssigneeId } from "@/lib/ticket-assignees";
import {
  designCategoryToSupportType,
  designPriorityToSupportPriority,
  designStatusToSupportStatus,
  isTicketLinkSyncing,
  withTicketLinkSyncGuard,
} from "@/lib/ticket-link-sync";
import { serverSync } from "@/lib/sync";
import { createStore, touch } from "./persist";
import { useCrmAccountStore } from "./useCrmAccountStore";
import { useTicketStore, waitForCreatedTicket } from "./useTicketStore";

function syncLinkedSupportTicketStatus(ticket: DesignTicket, status: DesignTicketStatus) {
  if (!ticket.supportTicketId || isTicketLinkSyncing()) return;
  withTicketLinkSyncGuard(() => {
    const supportStatus = designStatusToSupportStatus(status);
    const support = useTicketStore.getState().getById(ticket.supportTicketId!);
    if (!support || support.status === supportStatus) return;
    useTicketStore.getState().moveTicket(ticket.supportTicketId!, supportStatus);
    if (supportStatus === "Resolved" || supportStatus === "Closed") {
      useTicketStore.getState().updateTicket(ticket.supportTicketId!, {
        resolutionStatus: "Resolved",
      });
    }
  });
}

export type CreateDesignTicketInput = {
  companyId: string;
  subject: string;
  description: string;
  category?: string;
  priority?: DesignTicketPriority;
  /** Pass empty string for unassigned; omit to let server default to Support 1. */
  assigneeId?: string;
  assigneeIds?: string[];
  createdBy: { type: "client" | "team"; name: string };
  attachments?: DesignTicketAttachment[];
};

type DesignTicketState = {
  tickets: DesignTicket[];
  /** Ticket ids to highlight as newly created (cleared after a few seconds). */
  highlightIds: string[];
  hydrateTickets: (tickets: DesignTicket[]) => void;
  hydrateCompanyTickets: (companyId: string, tickets: DesignTicket[]) => void;
  mergeTicket: (ticket: DesignTicket) => void;
  createPortalTicket: (
    slug: string,
    input: Omit<CreateDesignTicketInput, "companyId" | "createdBy"> & {
      authorName: string;
      authorEmail: string;
      authorPhone: string;
    },
  ) => Promise<DesignTicket>;
  createTeamTicket: (
    input: Omit<CreateDesignTicketInput, "createdBy">,
    actorName: string,
  ) => Promise<DesignTicket>;
  bulkDeleteTickets: (ticketIds: string[]) => void;
  bulkAssignTickets: (
    ticketIds: string[],
    assigneeId: string | undefined,
    assigneeName: string,
    actorName: string,
  ) => void;
  bulkUpdateStatus: (ticketIds: string[], status: DesignTicketStatus, actorName: string) => void;
  bulkUpdatePriority: (
    ticketIds: string[],
    priority: DesignTicketPriority,
    actorName: string,
  ) => void;
  addMessage: (
    ticketId: string,
    input: {
      authorType: "client" | "team";
      authorName: string;
      message: string;
      attachments?: DesignTicketAttachment[];
    },
    opts?: { portalSlug?: string },
  ) => void;
  updateStatus: (ticketId: string, status: DesignTicketStatus, actorName: string) => void;
  assignTicket: (
    ticketId: string,
    assigneeId: string | undefined,
    assigneeName: string,
    actorName: string,
    assigneeIds?: string[],
  ) => void;
  updatePriority: (ticketId: string, priority: DesignTicketPriority, actorName: string) => void;
  /** Clone this tracking ticket into Support Desk and link both sides. */
  linkToSupportDesk: (
    ticketId: string,
    actorName: string,
    assignedUserIds: string[],
  ) => Promise<{ supportTicketId: string; alreadyLinked: boolean } | null>;
  deleteTicket: (ticketId: string) => void;
  getById: (id: string) => DesignTicket | undefined;
  clearHighlight: (ticketId: string) => void;
};

function userMessage(
  ticketId: string,
  input: {
    authorType: "client" | "team";
    authorName: string;
    message: string;
    attachments?: DesignTicketAttachment[];
  },
): DesignTicketMessage {
  return {
    id: newId(),
    ticketId,
    kind: "message",
    authorType: input.authorType,
    authorName: input.authorName,
    message: input.message,
    attachments: input.attachments?.length ? input.attachments : undefined,
    createdAt: nowIso(),
  };
}

function statusLabel(status: DesignTicketStatus) {
  return status === "in-progress" ? "In Progress" : status.charAt(0).toUpperCase() + status.slice(1);
}

function systemMessage(ticketId: string, text: string): DesignTicketMessage {
  return {
    id: newId(),
    ticketId,
    kind: "system",
    authorType: "system",
    authorName: "System",
    message: text,
    createdAt: nowIso(),
  };
}

function highlightTicket(get: () => DesignTicketState, set: (fn: (s: DesignTicketState) => Partial<DesignTicketState>) => void, ticketId: string) {
  set((s) => ({
    highlightIds: [...s.highlightIds.filter((x) => x !== ticketId), ticketId],
  }));
  if (typeof window !== "undefined") {
    window.setTimeout(() => get().clearHighlight(ticketId), 8000);
  }
}

export const useDesignTicketStore = createStore<DesignTicketState>((set, get) => ({
    tickets: [],
    highlightIds: [],

    hydrateTickets: (tickets) => {
      set((s) => ({ tickets: mergeRemoteTicketsByUpdatedAt(s.tickets, tickets) }));
    },

    hydrateCompanyTickets: (companyId, tickets) => {
      set((s) => {
        const others = s.tickets.filter((t) => t.companyId !== companyId);
        const current = s.tickets.filter((t) => t.companyId === companyId);
        return { tickets: [...others, ...mergeRemoteTicketsByUpdatedAt(current, tickets)] };
      });
    },

    mergeTicket: (ticket) => {
      set((s) => {
        const idx = s.tickets.findIndex((t) => t.id === ticket.id);
        if (idx === -1) return { tickets: [ticket, ...s.tickets] };
        const next = [...s.tickets];
        next[idx] = ticket;
        return { tickets: next };
      });
    },

    createPortalTicket: async (slug, input) => {
      const ticket = await createPortalDesignTicket({
        data: {
          slug,
          subject: input.subject,
          description: input.description,
          category: input.category,
          priority: input.priority,
          authorName: input.authorName,
          authorEmail: input.authorEmail,
          authorPhone: input.authorPhone,
          attachments: input.attachments,
        },
      });
      get().mergeTicket(ticket);
      try {
        const tickets = await listPortalDesignTickets({ data: { slug } });
        get().hydrateCompanyTickets(ticket.companyId, tickets);
      } catch (err) {
        console.warn("[portal tickets] refresh after create failed", err);
      }
      highlightTicket(get, set, ticket.id);
      return ticket;
    },

    createTeamTicket: async (input, actorName) => {
      const ticket = await createDesignTicket({
        data: {
          companyId: input.companyId,
          subject: input.subject,
          description: input.description,
          category: input.category,
          priority: input.priority ?? "medium",
          assigneeId: input.assigneeId,
          assigneeIds: input.assigneeIds,
          createdBy: { type: "team", name: actorName },
          attachments: input.attachments,
        },
      });
      get().mergeTicket(ticket);
      highlightTicket(get, set, ticket.id);
      return ticket;
    },

    bulkDeleteTickets: (ticketIds) => {
      const ids = new Set(ticketIds);
      set((s) => ({
        tickets: s.tickets.filter((t) => !ids.has(t.id)),
        highlightIds: s.highlightIds.filter((id) => !ids.has(id)),
      }));
      for (const id of ticketIds) {
        serverSync("delete design ticket", () => deleteDesignTicket({ data: { id } }));
      }
    },

    bulkAssignTickets: (ticketIds, assigneeId, assigneeName, actorName) => {
      for (const id of ticketIds) {
        get().assignTicket(id, assigneeId, assigneeName, actorName);
      }
    },

    bulkUpdateStatus: (ticketIds, status, actorName) => {
      for (const id of ticketIds) {
        get().updateStatus(id, status, actorName);
      }
    },

    bulkUpdatePriority: (ticketIds, priority, actorName) => {
      for (const id of ticketIds) {
        get().updatePriority(id, priority, actorName);
      }
    },

    addMessage: (ticketId, input, opts) => {
      if (!input.message.trim()) return;
      const msg = userMessage(ticketId, { ...input, message: input.message.trim() });
      set((s) => ({
        tickets: s.tickets.map((t) =>
          t.id === ticketId ? touch({ ...t, messages: [...t.messages, msg] }) : t,
        ),
      }));

      if (opts?.portalSlug) {
        serverSync("portal reply", () =>
          addPortalDesignTicketMessage({
            data: {
              slug: opts.portalSlug!,
              ticketId,
              authorName: input.authorName,
              message: input.message.trim(),
              attachments: input.attachments,
            },
          }).then((ticket) => get().mergeTicket(ticket)),
        );
        return;
      }

      serverSync("design ticket reply", () =>
        addDesignTicketMessage({
          data: {
            ticketId,
            authorType: input.authorType,
            authorName: input.authorName,
            message: input.message.trim(),
            attachments: input.attachments,
          },
        }).then((ticket) => get().mergeTicket(ticket)),
      );
    },

    updateStatus: (ticketId, status, actorName) => {
      const prev = get().getById(ticketId);
      if (!prev || prev.status === status) return;
      const now = nowIso();
      const log = systemMessage(
        ticketId,
        `Status changed to ${statusLabel(status)} by ${actorName}`,
      );
      set((s) => ({
        tickets: s.tickets.map((t) =>
          t.id === ticketId
            ? touch({
                ...t,
                status,
                resolvedAt:
                  status === "resolved"
                    ? (t.resolvedAt ?? now)
                    : status === "closed"
                      ? (t.resolvedAt ?? now)
                      : undefined,
                messages: [...t.messages, log],
              })
            : t,
        ),
      }));
      serverSync("design ticket status", () =>
        updateDesignTicketStatus({ data: { ticketId, status, actorName } }).then((ticket) =>
          get().mergeTicket(ticket),
        ),
      );
      const updated = get().getById(ticketId);
      if (updated) syncLinkedSupportTicketStatus(updated, status);
    },

    linkToSupportDesk: async (ticketId, actorName, assignedUserIds) => {
      const design = get().getById(ticketId);
      if (!design) return null;
      const supportAssigneeIds = assignedUserIds.map((id) => id.trim()).filter(Boolean);
      if (supportAssigneeIds.length === 0) return null;

      if (design.supportTicketId) {
        return { supportTicketId: design.supportTicketId, alreadyLinked: true };
      }

      const isCrm = Boolean(useCrmAccountStore.getState().getById(design.companyId));
      const today = new Date().toISOString().slice(0, 10);
      const title = isCrm ? `[CRM] ${design.subject}` : design.subject;
      const description = [
        `Cloned from Ticket Tracking ${design.ticketNumber}`,
        `Raised by: ${design.createdBy.name} (${design.createdBy.type})`,
        design.category ? `Category: ${design.category}` : null,
        "",
        design.description.trim(),
      ]
        .filter((line) => line !== null)
        .join("\n");

      const draftTicket = useTicketStore.getState().addTicket({
        type: designCategoryToSupportType(design.category),
        title,
        priority: designPriorityToSupportPriority(design.priority),
        status: designStatusToSupportStatus(design.status),
        raisedOn: today,
        eta: "",
        developerId: designTicketAssigneeIds(design)[0] ?? "",
        companyId: design.companyId,
        projectId: isCrm ? CRM_TICKET_PROJECT_ID : "",
        description,
        assignedUserId: supportAssigneeIds[0],
        assignedUserIds: supportAssigneeIds,
        sourceDesignTicketId: design.id,
        resolutionStatus:
          design.status === "resolved" || design.status === "closed" ? "Resolved" : "Not Resolved",
      });

      const supportTicket = await waitForCreatedTicket(draftTicket.id);
      if (!supportTicket) return null;

      const log = systemMessage(
        ticketId,
        `Linked to Support Desk ticket ${supportTicket.id} by ${actorName}`,
      );
      set((s) => ({
        tickets: s.tickets.map((t) =>
          t.id === ticketId
            ? touch({
                ...t,
                supportTicketId: supportTicket.id,
                messages: [...t.messages, log],
              })
            : t,
        ),
      }));

      serverSync("link design ticket to support desk", () =>
        linkDesignTicketToSupportDesk({
          data: {
            designTicketId: ticketId,
            supportTicketId: supportTicket.id,
            actorName,
          },
        }).then((ticket) => get().mergeTicket(ticket)),
      );

      return { supportTicketId: supportTicket.id, alreadyLinked: false };
    },

    assignTicket: (ticketId, assigneeId, assigneeName, actorName, assigneeIds) => {
      const prev = get().getById(ticketId);
      if (!prev) return;
      const ids =
        assigneeIds !== undefined
          ? designTicketAssigneeIds({ assigneeIds })
          : designTicketAssigneeIds({ assigneeId });
      const primary = primaryAssigneeId(ids);
      const label = ids.length ? assigneeName : "Unassigned";
      const log = systemMessage(ticketId, `Assignee set to ${label} by ${actorName}`);
      set((s) => ({
        tickets: s.tickets.map((t) =>
          t.id === ticketId
            ? touch({
                ...t,
                assigneeId: primary,
                assigneeIds: ids,
                messages: [...t.messages, log],
              })
            : t,
        ),
      }));
      serverSync("design ticket assignee", () =>
        assignDesignTicket({
          data: { ticketId, assigneeId: primary, assigneeIds: ids, assigneeName: label, actorName },
        }).then((ticket) => get().mergeTicket(ticket)),
      );
    },

    updatePriority: (ticketId, priority, actorName) => {
      const prev = get().getById(ticketId);
      if (!prev || prev.priority === priority) return;
      const log = systemMessage(
        ticketId,
        `Priority changed to ${priority.charAt(0).toUpperCase() + priority.slice(1)} by ${actorName}`,
      );
      set((s) => ({
        tickets: s.tickets.map((t) =>
          t.id === ticketId
            ? touch({
                ...t,
                priority,
                messages: [...t.messages, log],
              })
            : t,
        ),
      }));
      serverSync("design ticket priority", () =>
        updateDesignTicketPriority({ data: { ticketId, priority, actorName } }).then((ticket) =>
          get().mergeTicket(ticket),
        ),
      );
    },

    deleteTicket: (ticketId) => {
      set((s) => ({
        tickets: s.tickets.filter((t) => t.id !== ticketId),
        highlightIds: s.highlightIds.filter((id) => id !== ticketId),
      }));
      serverSync("delete design ticket", () => deleteDesignTicket({ data: { id: ticketId } }));
    },

    getById: (id) => get().tickets.find((t) => t.id === id),

    clearHighlight: (ticketId) => {
      set((s) => ({
        highlightIds: s.highlightIds.filter((id) => id !== ticketId),
      }));
    },
  }),
);
