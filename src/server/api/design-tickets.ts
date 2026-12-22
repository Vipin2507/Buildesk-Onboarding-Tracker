import { createServerFn } from "@tanstack/react-start";
import { asc, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { requirePermission } from "@/server/auth/permissions";
import { ApiError, newId, nowIso, requireUser } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import * as t from "@/server/db/schema";
import { insertNotificationsForAdmins } from "@/server/api/notifications";
import { dispatchCrmPortalTicketCreatedAutomation } from "@/server/crm-portal-ticket-automation";
import { resolveSupportManager1Assignee } from "@/server/lib/design-ticket-assignee";
import { isCrmAccountCompanyStub } from "@/lib/design-ticket-portal";
import {
  designTicketAssigneeIds,
  primaryAssigneeId,
  serializeAssigneeIds,
} from "@/lib/ticket-assignees";
import { isPlaceholderContactName, isValidEmail, isValidPortalPhone } from "@/lib/utils";
import type {
  DesignTicket,
  DesignTicketAttachment,
  DesignTicketMessage,
  DesignTicketPriority,
  DesignTicketStatus,
} from "@/types/design-ticket";

const attachmentSchema = z.object({
  name: z.string(),
  url: z.string().optional(),
  mimeType: z.string().optional(),
});

function parseAttachments(json: string | null | undefined): DesignTicketAttachment[] | undefined {
  if (!json) return undefined;
  try {
    const parsed = JSON.parse(json) as DesignTicketAttachment[];
    return parsed.length ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function serializeAttachments(attachments?: DesignTicketAttachment[]) {
  return attachments?.length ? JSON.stringify(attachments) : null;
}

function mapMessage(row: typeof t.designTicketMessages.$inferSelect): DesignTicketMessage {
  return {
    id: row.id,
    ticketId: row.ticketId,
    kind: row.kind as DesignTicketMessage["kind"],
    authorType: row.authorType as DesignTicketMessage["authorType"],
    authorName: row.authorName,
    message: row.message,
    attachments: parseAttachments(row.attachmentsJson),
    createdAt: row.createdAt,
  };
}

function mapTicket(
  row: typeof t.designTickets.$inferSelect,
  messages: typeof t.designTicketMessages.$inferSelect[],
): DesignTicket {
  return {
    id: row.id,
    ticketNumber: row.ticketNumber,
    companyId: row.companyId,
    subject: row.subject,
    description: row.description,
    category: row.category ?? undefined,
    priority: row.priority as DesignTicketPriority,
    status: row.status as DesignTicketStatus,
    assigneeId: designTicketAssigneeIds(row)[0],
    assigneeIds: designTicketAssigneeIds(row),
    supportTicketId: row.supportTicketId ?? undefined,
    createdBy: {
      type: row.createdByType as "client" | "team",
      name: row.createdByName,
    },
    resolvedAt: row.resolvedAt ?? undefined,
    messages: messages.map(mapMessage),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function loadTicket(db: ReturnType<typeof getDb>, ticketId: string): DesignTicket | null {
  const row = db.select().from(t.designTickets).where(eq(t.designTickets.id, ticketId)).get();
  if (!row) return null;
  const messages = db
    .select()
    .from(t.designTicketMessages)
    .where(eq(t.designTicketMessages.ticketId, ticketId))
    .orderBy(asc(t.designTicketMessages.createdAt))
    .all();
  return mapTicket(row, messages);
}

function loadTickets(db: ReturnType<typeof getDb>, companyId?: string): DesignTicket[] {
  const rows = companyId
    ? db
        .select()
        .from(t.designTickets)
        .where(eq(t.designTickets.companyId, companyId))
        .orderBy(desc(t.designTickets.updatedAt))
        .all()
    : db.select().from(t.designTickets).orderBy(desc(t.designTickets.updatedAt)).all();

  if (rows.length === 0) return [];

  const ticketIds = rows.map((r) => r.id);
  const allMessages = db
    .select()
    .from(t.designTicketMessages)
    .orderBy(asc(t.designTicketMessages.createdAt))
    .all()
    .filter((m) => ticketIds.includes(m.ticketId));

  const byTicket = new Map<string, typeof t.designTicketMessages.$inferSelect[]>();
  for (const msg of allMessages) {
    const list = byTicket.get(msg.ticketId) ?? [];
    list.push(msg);
    byTicket.set(msg.ticketId, list);
  }

  return rows.map((row) => mapTicket(row, byTicket.get(row.id) ?? []));
}

function nextDesignTicketNumber(db: ReturnType<typeof getDb>) {
  const rows = db.select({ ticketNumber: t.designTickets.ticketNumber }).from(t.designTickets).all();
  let max = 0;
  for (const row of rows) {
    const match = /^DT-(\d+)$/.exec(row.ticketNumber);
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return `DT-${String(max + 1).padStart(3, "0")}`;
}

function statusLabel(status: DesignTicketStatus) {
  return status === "in-progress" ? "In Progress" : status.charAt(0).toUpperCase() + status.slice(1);
}

function insertSystemMessage(
  db: ReturnType<typeof getDb>,
  ticketId: string,
  text: string,
) {
  const msg = {
    id: newId(),
    ticketId,
    kind: "system",
    authorType: "system",
    authorName: "System",
    message: text,
    attachmentsJson: null,
    createdAt: nowIso(),
  };
  db.insert(t.designTicketMessages).values(msg).run();
  return msg;
}

function resolveActivePortal(db: ReturnType<typeof getDb>, slug: string) {
  const row = db
    .select()
    .from(t.companyPortalAccess)
    .where(eq(t.companyPortalAccess.slug, slug))
    .get();
  if (!row) throw new ApiError(404, "Portal not found");
  if (!row.isActive) throw new ApiError(403, "Portal inactive");
  return row;
}

function assertPortalTicket(
  db: ReturnType<typeof getDb>,
  slug: string,
  ticketId: string,
) {
  const portal = resolveActivePortal(db, slug);
  const ticket = db.select().from(t.designTickets).where(eq(t.designTickets.id, ticketId)).get();
  if (!ticket || ticket.companyId !== portal.companyId) {
    throw new ApiError(404, "Ticket not found");
  }
  return { portal, ticket };
}

function insertPortalTicketNotification(
  db: ReturnType<typeof getDb>,
  ticket: DesignTicket,
  opts?: { title?: string; body?: string },
) {
  const company = db
    .select({ billingInfo: t.companies.billingInfo })
    .from(t.companies)
    .where(eq(t.companies.id, ticket.companyId))
    .get();
  const href = isCrmAccountCompanyStub(company?.billingInfo)
    ? `/crm/accounts/${ticket.companyId}`
    : `/tickets/${ticket.id}`;
  insertNotificationsForAdmins(db, {
    title: opts?.title ?? `New client ticket ${ticket.ticketNumber}`,
    body: opts?.body ?? ticket.subject,
    kind: "info",
    href,
    companyId: ticket.companyId,
    ticketId: ticket.id,
  });
}

const createInputSchema = z.object({
  id: z.string().optional(),
  companyId: z.string(),
  subject: z.string().min(1),
  description: z.string(),
  category: z.string().optional(),
  priority: z.enum(["low", "medium", "high"]).optional(),
  /** Optional; when omitted, Support Manager 1 is used when resolvable. */
  assigneeId: z.string().optional(),
  assigneeIds: z.array(z.string()).optional(),
  createdBy: z.object({
    type: z.enum(["client", "team"]),
    name: z.string(),
  }),
  attachments: z.array(attachmentSchema).optional(),
});

/* ---------- Admin (authenticated) ---------- */

export const listDesignTickets = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ companyId: z.string().optional() }).optional().parse(data ?? {}),
  )
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    return loadTickets(db, data?.companyId);
  });

export const getDesignTicket = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    const ticket = loadTicket(db, data.id);
    if (!ticket) throw new ApiError(404, "Ticket not found");
    return ticket;
  });

export const createDesignTicket = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => createInputSchema.parse(data))
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    const now = nowIso();
    const id = data.id ?? newId();
    const ticketNumber = nextDesignTicketNumber(db);

    const supportDefault = resolveSupportManager1Assignee(db, data.companyId);
    const assigneeIds =
      data.assigneeIds !== undefined
        ? designTicketAssigneeIds({ assigneeIds: data.assigneeIds })
        : data.assigneeId !== undefined
          ? data.assigneeId.trim()
            ? [data.assigneeId.trim()]
            : []
          : supportDefault?.assigneeId
            ? [supportDefault.assigneeId]
            : [];
    const assigneeId = primaryAssigneeId(assigneeIds) ?? null;
    const assigneeNames = assigneeIds.map((id) => {
      if (supportDefault?.assigneeId === id) return supportDefault.assigneeName;
      return (
        db.select().from(t.users).where(eq(t.users.id, id)).get()?.name ??
        db.select().from(t.employees).where(eq(t.employees.id, id)).get()?.name ??
        "Assignee"
      );
    });
    const assigneeName = assigneeNames.join(", ") || null;

    db.insert(t.designTickets)
      .values({
        id,
        ticketNumber,
        companyId: data.companyId,
        subject: data.subject.trim(),
        description: data.description.trim(),
        category: data.category ?? null,
        priority: data.priority ?? "medium",
        status: "open",
        assigneeId,
        assigneeIdsJson: serializeAssigneeIds(assigneeIds),
        createdByType: data.createdBy.type,
        createdByName: data.createdBy.name,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    if (data.description.trim()) {
      db.insert(t.designTicketMessages)
        .values({
          id: newId(),
          ticketId: id,
          kind: "message",
          authorType: data.createdBy.type,
          authorName: data.createdBy.name,
          message: data.description.trim(),
          attachmentsJson: serializeAttachments(data.attachments),
          createdAt: now,
        })
        .run();
    }

    if (assigneeId && assigneeName) {
      insertSystemMessage(
        db,
        id,
        `Assignee set to ${assigneeName} by ${data.createdBy.name}`,
      );
    }

    return loadTicket(db, id)!;
  });

export const addDesignTicketMessage = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ticketId: z.string(),
        authorType: z.enum(["client", "team"]),
        authorName: z.string(),
        message: z.string().min(1),
        attachments: z.array(attachmentSchema).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    const ticket = db.select().from(t.designTickets).where(eq(t.designTickets.id, data.ticketId)).get();
    if (!ticket) throw new ApiError(404, "Ticket not found");

    const now = nowIso();
    db.insert(t.designTicketMessages)
      .values({
        id: newId(),
        ticketId: data.ticketId,
        kind: "message",
        authorType: data.authorType,
        authorName: data.authorName,
        message: data.message.trim(),
        attachmentsJson: serializeAttachments(data.attachments),
        createdAt: now,
      })
      .run();
    db.update(t.designTickets)
      .set({ updatedAt: now })
      .where(eq(t.designTickets.id, data.ticketId))
      .run();

    return loadTicket(db, data.ticketId)!;
  });

export const updateDesignTicketStatus = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ticketId: z.string(),
        status: z.enum(["open", "in-progress", "resolved", "closed"]),
        actorName: z.string(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    const ticket = db.select().from(t.designTickets).where(eq(t.designTickets.id, data.ticketId)).get();
    if (!ticket) throw new ApiError(404, "Ticket not found");
    if (ticket.status === data.status) return loadTicket(db, data.ticketId)!;

    const now = nowIso();
    const resolvedAt =
      data.status === "resolved" || data.status === "closed"
        ? ticket.resolvedAt ?? now
        : null;

    insertSystemMessage(
      db,
      data.ticketId,
      `Status changed to ${statusLabel(data.status)} by ${data.actorName}`,
    );
    db.update(t.designTickets)
      .set({
        status: data.status,
        resolvedAt,
        updatedAt: now,
      })
      .where(eq(t.designTickets.id, data.ticketId))
      .run();

    return loadTicket(db, data.ticketId)!;
  });

export const updateDesignTicketPriority = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ticketId: z.string(),
        priority: z.enum(["low", "medium", "high"]),
        actorName: z.string(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    const ticket = db.select().from(t.designTickets).where(eq(t.designTickets.id, data.ticketId)).get();
    if (!ticket) throw new ApiError(404, "Ticket not found");
    if (ticket.priority === data.priority) return loadTicket(db, data.ticketId)!;

    const now = nowIso();
    insertSystemMessage(
      db,
      data.ticketId,
      `Priority changed to ${data.priority.charAt(0).toUpperCase() + data.priority.slice(1)} by ${data.actorName}`,
    );
    db.update(t.designTickets)
      .set({ priority: data.priority, updatedAt: now })
      .where(eq(t.designTickets.id, data.ticketId))
      .run();

    return loadTicket(db, data.ticketId)!;
  });

export const assignDesignTicket = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        ticketId: z.string(),
        assigneeId: z.string().optional(),
        assigneeIds: z.array(z.string()).optional(),
        assigneeName: z.string(),
        actorName: z.string(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    const ticket = db.select().from(t.designTickets).where(eq(t.designTickets.id, data.ticketId)).get();
    if (!ticket) throw new ApiError(404, "Ticket not found");

    const now = nowIso();
    const assigneeIds =
      data.assigneeIds !== undefined
        ? designTicketAssigneeIds({ assigneeIds: data.assigneeIds })
        : data.assigneeId
          ? [data.assigneeId]
          : [];
    const label = assigneeIds.length ? data.assigneeName : "Unassigned";
    insertSystemMessage(db, data.ticketId, `Assignee set to ${label} by ${data.actorName}`);
    db.update(t.designTickets)
      .set({
        assigneeId: primaryAssigneeId(assigneeIds) ?? null,
        assigneeIdsJson: serializeAssigneeIds(assigneeIds),
        updatedAt: now,
      })
      .where(eq(t.designTickets.id, data.ticketId))
      .run();

    return loadTicket(db, data.ticketId)!;
  });

export const deleteDesignTicket = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => {
    requireUser();
    const db = getDb();
    db.delete(t.designTicketMessages)
      .where(eq(t.designTicketMessages.ticketId, data.id))
      .run();
    db.delete(t.designTickets).where(eq(t.designTickets.id, data.id)).run();
    return { ok: true };
  });

/* ---------- Portal (public, slug-scoped) ---------- */

export const listPortalDesignTickets = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ slug: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    const db = getDb();
    const portal = resolveActivePortal(db, data.slug);
    return loadTickets(db, portal.companyId);
  });

export const getPortalDesignTicket = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ slug: z.string().min(1), ticketId: z.string() }).parse(data),
  )
  .handler(async ({ data }) => {
    const db = getDb();
    assertPortalTicket(db, data.slug, data.ticketId);
    const ticket = loadTicket(db, data.ticketId);
    if (!ticket) throw new ApiError(404, "Ticket not found");
    return ticket;
  });

export const createPortalDesignTicket = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        slug: z.string().min(1),
        subject: z.string().min(1),
        description: z.string().min(1),
        category: z.string().optional(),
        priority: z.enum(["low", "medium", "high"]).optional(),
        authorName: z.string().min(2),
        authorEmail: z.string().email(),
        authorPhone: z.string().min(8),
        attachments: z.array(attachmentSchema).optional(),
      })
      .refine((v) => !isPlaceholderContactName(v.authorName), {
        message: "Enter your real name",
        path: ["authorName"],
      })
      .refine((v) => isValidEmail(v.authorEmail), {
        message: "Enter a valid email",
        path: ["authorEmail"],
      })
      .refine((v) => isValidPortalPhone(v.authorPhone), {
        message: "Enter a valid phone number (at least 10 digits)",
        path: ["authorPhone"],
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const db = getDb();
    const portal = resolveActivePortal(db, data.slug);
    const now = nowIso();
    const id = newId();
    const ticketNumber = nextDesignTicketNumber(db);
    const authorName = data.authorName.trim();
    const authorEmail = data.authorEmail.trim().toLowerCase();
    const authorPhone = data.authorPhone.trim();
    const description = [
      `Contact: ${authorName}`,
      `Phone: ${authorPhone}`,
      `Email: ${authorEmail}`,
      "",
      data.description.trim(),
    ].join("\n");

    const supportAssignee = resolveSupportManager1Assignee(db, portal.companyId);

    db.insert(t.designTickets)
      .values({
        id,
        ticketNumber,
        companyId: portal.companyId,
        subject: data.subject.trim(),
        description,
        category: data.category ?? null,
        priority: data.priority ?? "medium",
        status: "open",
        assigneeId: supportAssignee?.assigneeId ?? null,
        assigneeIdsJson: serializeAssigneeIds(
          supportAssignee?.assigneeId ? [supportAssignee.assigneeId] : [],
        ),
        createdByType: "client",
        createdByName: authorName,
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .run();

    db.insert(t.designTicketMessages)
      .values({
        id: newId(),
        ticketId: id,
        kind: "message",
        authorType: "client",
        authorName,
        message: description,
        attachmentsJson: serializeAttachments(data.attachments),
        createdAt: now,
      })
      .run();

    if (supportAssignee) {
      insertSystemMessage(
        db,
        id,
        `Assignee set to ${supportAssignee.assigneeName} (Support 1) automatically`,
      );
    }

    // Keep portal contact in sync with the person who submitted.
    if (!isPlaceholderContactName(authorName) || authorEmail) {
      db.update(t.companyPortalAccess)
        .set({
          contactName: authorName,
          contactEmail: authorEmail,
          updatedAt: now,
        })
        .where(eq(t.companyPortalAccess.companyId, portal.companyId))
        .run();
    }

    const created = loadTicket(db, id)!;
    insertPortalTicketNotification(db, created);
    void dispatchCrmPortalTicketCreatedAutomation(db, created).catch((err) => {
      console.warn("[portal-ticket-created automation]", err);
    });
    return created;
  });

export const addPortalDesignTicketMessage = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        slug: z.string().min(1),
        ticketId: z.string(),
        authorName: z.string().min(1),
        message: z.string().min(1),
        attachments: z.array(attachmentSchema).optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const db = getDb();
    assertPortalTicket(db, data.slug, data.ticketId);

    const now = nowIso();
    db.insert(t.designTicketMessages)
      .values({
        id: newId(),
        ticketId: data.ticketId,
        kind: "message",
        authorType: "client",
        authorName: data.authorName,
        message: data.message.trim(),
        attachmentsJson: serializeAttachments(data.attachments),
        createdAt: now,
      })
      .run();
    db.update(t.designTickets)
      .set({ updatedAt: now })
      .where(eq(t.designTickets.id, data.ticketId))
      .run();

    const updated = loadTicket(db, data.ticketId)!;
    insertPortalTicketNotification(db, updated, {
      title: `Client reply on ${updated.ticketNumber}`,
      body: data.message.trim().slice(0, 120),
    });
    return updated;
  });

/** Persist DT ↔ Support Desk link after client clones a design ticket into Support Desk. */
export const linkDesignTicketToSupportDesk = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        designTicketId: z.string().min(1),
        supportTicketId: z.string().min(1),
        actorName: z.string().min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    requirePermission("manageTickets");
    const db = getDb();
    const design = db
      .select()
      .from(t.designTickets)
      .where(eq(t.designTickets.id, data.designTicketId))
      .get();
    if (!design) throw new ApiError(404, "Design ticket not found");

    const support = db.select().from(t.tickets).where(eq(t.tickets.id, data.supportTicketId)).get();
    if (!support) throw new ApiError(404, "Support Desk ticket not found");

    if (design.supportTicketId && design.supportTicketId !== data.supportTicketId) {
      throw new ApiError(409, "Design ticket is already linked to another Support Desk ticket");
    }

    const now = nowIso();
    db.update(t.designTickets)
      .set({
        supportTicketId: data.supportTicketId,
        updatedAt: now,
      })
      .where(eq(t.designTickets.id, data.designTicketId))
      .run();

    db.update(t.tickets)
      .set({
        sourceDesignTicketId: data.designTicketId,
        updatedAt: now,
      })
      .where(eq(t.tickets.id, data.supportTicketId))
      .run();

    if (!design.supportTicketId) {
      insertSystemMessage(
        db,
        data.designTicketId,
        `Linked to Support Desk ticket ${data.supportTicketId} by ${data.actorName}`,
      );
    }

    return loadTicket(db, data.designTicketId)!;
  });
