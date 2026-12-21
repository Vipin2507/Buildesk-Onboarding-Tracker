import { eq } from "drizzle-orm";

import { absoluteAppUrl } from "@/lib/app-base-url";
import { phoneToWahaChatId } from "@/lib/automationEndpoints";
import { resolveUserWorkEmail } from "@/lib/user-email";
import { DEFAULT_WAHA_CONFIG } from "@/data/automationDefaults";
import { ApiError, hashPassword, newId, nowIso, toPublicUser } from "@/server/auth/session";
import { getDb, getSqlite } from "@/server/db/client";
import { appConfig, companies, crmAccounts, users } from "@/server/db/schema";
import { insertNotificationsForUserIds } from "@/server/api/notifications";
import { requirePlatformOwner, writeAdminAudit } from "@/server/lib/command-center";
import { renderAutomationSubject, renderAutomationTemplate } from "@/services/automationTemplate";
import type { Ticket, User } from "@/types";
import type { WahaConfig } from "@/types/automation";

const CONFIG_KEY = "tech-desk";

export const DEFAULT_ASSIGN_EMAIL_SUBJECT = "{{ticketId}} assigned to you";
export const DEFAULT_ASSIGN_EMAIL_BODY = [
  "Hi {{assigneeName}},",
  "",
  "A {{source}} support ticket has been assigned to you.",
  "",
  "Ticket: {{ticketId}}",
  "Client: {{client}}",
  "Subject: {{title}}",
  "Priority: {{priority}}",
  "Status: {{status}}",
  "",
  "Open Tech Support: {{ticketUrl}}",
].join("\n");
export const DEFAULT_ASSIGN_WHATSAPP_BODY = [
  "Hi {{assigneeName}}, {{ticketId}} has been assigned to you.",
  "{{source}} · {{client}}",
  "{{title}}",
  "Priority: {{priority}}",
  "{{ticketUrl}}",
].join("\n");

export type TechDeskAutomation = {
  emailOnCreate: boolean;
  emailOnAssign: boolean;
  emailOnUpdate: boolean;
  emailOnClose: boolean;
  whatsappOnAssign: boolean;
  extraEmails: string[];
  assignEmailSubject: string;
  assignEmailBody: string;
  assignWhatsappBody: string;
};

export type TechDeskChannelStatus = {
  emailReady: boolean;
  whatsappReady: boolean;
  emailHint: string;
  whatsappHint: string;
};

const DEFAULT_AUTOMATION: TechDeskAutomation = {
  emailOnCreate: true,
  emailOnAssign: true,
  emailOnUpdate: true,
  emailOnClose: true,
  whatsappOnAssign: true,
  extraEmails: [],
  assignEmailSubject: DEFAULT_ASSIGN_EMAIL_SUBJECT,
  assignEmailBody: DEFAULT_ASSIGN_EMAIL_BODY,
  assignWhatsappBody: DEFAULT_ASSIGN_WHATSAPP_BODY,
};

let schemaReady = false;

export function ensureTechDeskSchema() {
  if (schemaReady) return;
  const sqlite = getSqlite();
  const columns = sqlite.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
  if (!columns.some((column) => column.name === "tech_desk")) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN tech_desk INTEGER NOT NULL DEFAULT 0`);
  }
  schemaReady = true;
}

function normalizeEmails(values: string[]) {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const value of values) {
    const email = value.trim().toLowerCase();
    if (!email || !email.includes("@") || seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

function textOrDefault(value: unknown, fallback: string) {
  return typeof value === "string" && value.trim() ? value : fallback;
}

export function getTechDeskAutomation(): TechDeskAutomation {
  ensureTechDeskSchema();
  const row = getDb().select().from(appConfig).where(eq(appConfig.key, CONFIG_KEY)).get();
  if (!row?.valueJson) return { ...DEFAULT_AUTOMATION, extraEmails: [] };
  try {
    const parsed = JSON.parse(row.valueJson) as Partial<TechDeskAutomation>;
    return {
      emailOnCreate: parsed.emailOnCreate !== false,
      emailOnAssign: parsed.emailOnAssign !== false,
      emailOnUpdate: parsed.emailOnUpdate !== false,
      emailOnClose: parsed.emailOnClose !== false,
      whatsappOnAssign: parsed.whatsappOnAssign !== false,
      extraEmails: normalizeEmails(Array.isArray(parsed.extraEmails) ? parsed.extraEmails : []),
      assignEmailSubject: textOrDefault(parsed.assignEmailSubject, DEFAULT_ASSIGN_EMAIL_SUBJECT),
      assignEmailBody: textOrDefault(parsed.assignEmailBody, DEFAULT_ASSIGN_EMAIL_BODY),
      assignWhatsappBody: textOrDefault(parsed.assignWhatsappBody, DEFAULT_ASSIGN_WHATSAPP_BODY),
    };
  } catch {
    return { ...DEFAULT_AUTOMATION, extraEmails: [] };
  }
}

export function saveTechDeskAutomation(input: Partial<TechDeskAutomation> & {
  emailOnCreate: boolean;
  emailOnAssign: boolean;
  emailOnUpdate: boolean;
  emailOnClose: boolean;
  extraEmails: string[];
}) {
  const actor = requirePlatformOwner();
  ensureTechDeskSchema();
  const current = getTechDeskAutomation();
  const next: TechDeskAutomation = {
    emailOnCreate: Boolean(input.emailOnCreate),
    emailOnAssign: Boolean(input.emailOnAssign),
    emailOnUpdate: Boolean(input.emailOnUpdate),
    emailOnClose: Boolean(input.emailOnClose),
    whatsappOnAssign: input.whatsappOnAssign ?? current.whatsappOnAssign,
    extraEmails: normalizeEmails(input.extraEmails ?? []),
    assignEmailSubject: textOrDefault(input.assignEmailSubject, current.assignEmailSubject),
    assignEmailBody: textOrDefault(input.assignEmailBody, current.assignEmailBody),
    assignWhatsappBody: textOrDefault(input.assignWhatsappBody, current.assignWhatsappBody),
  };
  const now = nowIso();
  const db = getDb();
  const existing = db.select().from(appConfig).where(eq(appConfig.key, CONFIG_KEY)).get();
  if (existing) {
    db.update(appConfig)
      .set({ valueJson: JSON.stringify(next), updatedAt: now })
      .where(eq(appConfig.key, CONFIG_KEY))
      .run();
  } else {
    db.insert(appConfig)
      .values({ key: CONFIG_KEY, valueJson: JSON.stringify(next), updatedAt: now })
      .run();
  }
  writeAdminAudit(actor, "tech-desk.settings", "tech-desk", CONFIG_KEY, next);
  return next;
}

type AutomationSnapshot = {
  settings?: { automationsEnabled?: boolean; n8nWebhookBase?: string };
  endpoints?: { channel?: string; isEnabled?: boolean; webhookUrl?: string }[];
  waha?: Partial<WahaConfig>;
};

function readAutomationSnapshot(key: "automation" | "crm-automation"): AutomationSnapshot | null {
  const row = getDb().select().from(appConfig).where(eq(appConfig.key, key)).get();
  if (!row?.valueJson) return null;
  try {
    return JSON.parse(row.valueJson) as AutomationSnapshot;
  } catch {
    return null;
  }
}

function emailWebhookFromSnapshot(snap: AutomationSnapshot | null) {
  if (!snap) return { enabled: true, webhook: "" };
  const enabled = snap.settings?.automationsEnabled !== false;
  const emailEp = snap.endpoints?.find((endpoint) => endpoint.channel === "email" && endpoint.isEnabled);
  let webhook = emailEp?.webhookUrl?.trim() || "";
  if (!webhook && snap.settings?.n8nWebhookBase) {
    webhook = `${snap.settings.n8nWebhookBase.replace(/\/+$/, "")}/buildesk-email`;
  }
  return { enabled, webhook };
}

function wahaFromSnapshots() {
  const erp = readAutomationSnapshot("automation");
  const crm = readAutomationSnapshot("crm-automation");
  const pick = (snap: AutomationSnapshot | null) => {
    if (!snap) return null;
    if (snap.settings?.automationsEnabled === false) return null;
    const whatsappEp = snap.endpoints?.find((endpoint) => endpoint.channel === "whatsapp");
    if (whatsappEp && whatsappEp.isEnabled === false) return null;
    const waha = { ...DEFAULT_WAHA_CONFIG, ...snap.waha };
    if (!waha.isEnabled || !waha.apiUrl?.trim() || !waha.sessionName?.trim()) return null;
    return waha;
  };
  return pick(erp) ?? pick(crm);
}

export function getTechDeskChannelStatus(): TechDeskChannelStatus {
  requirePlatformOwner();
  const email = emailWebhookFromSnapshot(readAutomationSnapshot("automation"));
  const waha = wahaFromSnapshots();
  return {
    emailReady: email.enabled && Boolean(email.webhook),
    whatsappReady: Boolean(waha),
    emailHint: !email.enabled
      ? "ERP automation is turned off."
      : email.webhook
        ? "Email uses the ERP n8n webhook."
        : "Set the ERP email webhook in Automation settings.",
    whatsappHint: waha
      ? `WhatsApp uses WAHA session ${waha.sessionName}.`
      : "Enable WAHA in ERP or CRM automation settings.",
  };
}

export function listTechDeskUsers() {
  requirePlatformOwner();
  ensureTechDeskSchema();
  return getDb()
    .select()
    .from(users)
    .all()
    .filter((row) => Boolean(row.techDesk))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((row) => toPublicUser(row));
}

export async function saveTechDeskUser(input: {
  id?: string;
  name: string;
  email: string;
  workEmail?: string;
  phone?: string;
  active: boolean;
  password?: string;
}) {
  const actor = requirePlatformOwner();
  ensureTechDeskSchema();
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const workEmail = input.workEmail?.trim().toLowerCase() || null;
  const now = nowIso();
  if (!input.name.trim()) throw new ApiError(400, "Name is required");
  if (!email.includes("@")) throw new ApiError(400, "Login email is required");

  if (input.id) {
    const row = db.select().from(users).where(eq(users.id, input.id)).get();
    if (!row || !row.techDesk) throw new ApiError(404, "Tech team profile not found");
    const taken = db.select().from(users).where(eq(users.email, email)).get();
    if (taken && taken.id !== row.id) throw new ApiError(400, "Email already exists");
    db.update(users)
      .set({
        name: input.name.trim(),
        email,
        workEmail,
        phone: input.phone?.trim() || null,
        active: input.active,
        role: "Viewer",
        productScope: "erp",
        techDesk: true,
        department: "Tech",
        jobTitle: row.jobTitle || "Tech support",
        updatedAt: now,
      })
      .where(eq(users.id, row.id))
      .run();
    if (input.password) {
      if (input.password.length < 6) {
        throw new ApiError(400, "A password of at least 6 characters is required");
      }
      const passwordHash = await hashPassword(input.password);
      db.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, row.id)).run();
    }
    writeAdminAudit(actor, "tech-desk.user.update", "user", row.id, { email });
    return toPublicUser(db.select().from(users).where(eq(users.id, row.id)).get()!);
  }

  if (db.select().from(users).where(eq(users.email, email)).get()) {
    throw new ApiError(400, "Email already exists");
  }
  if (!input.password || input.password.length < 6) {
    throw new ApiError(400, "A password of at least 6 characters is required");
  }
  const id = newId();
  const passwordHash = await hashPassword(input.password);
  db.insert(users)
    .values({
      id,
      name: input.name.trim(),
      email,
      workEmail,
      passwordHash,
      role: "Viewer",
      productScope: "erp",
      platformOwner: false,
      techDesk: true,
      active: input.active,
      phone: input.phone?.trim() || null,
      jobTitle: "Tech support",
      department: "Tech",
      notifyEmail: true,
      notifyInApp: true,
      timezone: "Asia/Kolkata",
      createdAt: now,
      updatedAt: now,
    })
    .run();
  writeAdminAudit(actor, "tech-desk.user.create", "user", id, { email });
  return toPublicUser(db.select().from(users).where(eq(users.id, id)).get()!);
}

export function removeTechDeskUser(id: string) {
  const actor = requirePlatformOwner();
  ensureTechDeskSchema();
  const db = getDb();
  const row = db.select().from(users).where(eq(users.id, id)).get();
  if (!row || !row.techDesk) throw new ApiError(404, "Tech team profile not found");
  db.delete(users).where(eq(users.id, id)).run();
  writeAdminAudit(actor, "tech-desk.user.delete", "user", id, { email: row.email });
  return { ok: true };
}

function ticketSource(ticket: Pick<Ticket, "projectId" | "companyId">) {
  if (ticket.projectId === "crm") return "CRM" as const;
  const account = getDb().select().from(crmAccounts).where(eq(crmAccounts.id, ticket.companyId)).get();
  return account ? ("CRM" as const) : ("ERP" as const);
}

function ticketClientName(ticket: Pick<Ticket, "projectId" | "companyId">) {
  if (ticketSource(ticket) === "CRM") {
    return (
      getDb().select().from(crmAccounts).where(eq(crmAccounts.id, ticket.companyId)).get()?.name ??
      "CRM account"
    );
  }
  return getDb().select().from(companies).where(eq(companies.id, ticket.companyId)).get()?.name ?? "ERP company";
}

export function isTechDeskExecutive(user: { techDesk?: boolean | number | null; platformOwner?: boolean | number | null }) {
  return Boolean(user.techDesk) && !user.platformOwner;
}

export function listActiveTechDeskAssignees() {
  ensureTechDeskSchema();
  return getDb()
    .select()
    .from(users)
    .all()
    .filter((row) => row.techDesk && row.active)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((row) => toPublicUser(row));
}

export function requireTechDeskAssignee(userId: string | null | undefined) {
  if (!userId) return;
  ensureTechDeskSchema();
  const row = getDb().select().from(users).where(eq(users.id, userId)).get();
  if (!row || !row.active || !row.techDesk) {
    throw new ApiError(400, "Assignee must be an active tech executive");
  }
}

export function assertTechDeskTicketAccess(
  user: { id: string; techDesk?: boolean | number | null; platformOwner?: boolean | number | null },
  ticket: { assignedUserId?: string | null },
) {
  if (!isTechDeskExecutive(user)) return;
  if (ticket.assignedUserId !== user.id) {
    throw new ApiError(404, "Ticket not found");
  }
}

function activeTechUsers() {
  return listActiveTechDeskAssignees();
}

function recipientEmails(members: User[], extra: string[]) {
  return normalizeEmails([
    ...members.map((member) => resolveUserWorkEmail(member) ?? member.email),
    ...extra,
  ]);
}

async function sendTechDeskEmail(to: string, subject: string, body: string, recipientName: string) {
  const { enabled, webhook } = emailWebhookFromSnapshot(readAutomationSnapshot("automation"));
  if (!enabled || !webhook) return false;
  try {
    const res = await fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        to,
        subject,
        body,
        recipientName,
        recipientEmail: to,
        recipientEmailAddress: to,
        messageBody: body,
        emailSubject: subject,
        trigger: "tech-desk-ticket",
        channel: "email",
        delayHours: 0,
        waitAmount: 0,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function sendTechDeskWhatsApp(phone: string | undefined, text: string) {
  const waha = wahaFromSnapshots();
  const chatId = phoneToWahaChatId(phone);
  if (!waha || !chatId) return false;
  try {
    const res = await fetch(`${waha.apiUrl.replace(/\/+$/, "")}/api/sendText`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Api-Key": waha.apiKey,
      },
      body: JSON.stringify({
        session: waha.sessionName,
        chatId,
        text,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function assignVars(opts: {
  ticket: Ticket;
  assignee: User | undefined;
  source: string;
  client: string;
  ticketUrl: string;
}) {
  return {
    assigneeName: opts.assignee?.name ?? "Tech team",
    ticketId: opts.ticket.id,
    ticketNumber: opts.ticket.id,
    title: opts.ticket.title,
    subject: opts.ticket.title,
    source: opts.source,
    client: opts.client,
    companyName: opts.client,
    accountName: opts.client,
    priority: opts.ticket.priority,
    status: opts.ticket.status,
    ticketUrl: opts.ticketUrl,
  };
}

export async function notifyTechDeskTicket(opts: {
  ticket: Ticket;
  event: "created" | "assigned" | "updated" | "closed";
  actorUserId?: string;
  previousAssigneeId?: string;
}) {
  try {
    ensureTechDeskSchema();
    const config = getTechDeskAutomation();
    const emailEnabled =
      (opts.event === "created" && config.emailOnCreate) ||
      (opts.event === "assigned" && config.emailOnAssign) ||
      (opts.event === "updated" && config.emailOnUpdate) ||
      (opts.event === "closed" && config.emailOnClose);
    const whatsappEnabled = opts.event === "assigned" && config.whatsappOnAssign;

    const members = activeTechUsers();
    const assignee = members.find((member) => member.id === opts.ticket.assignedUserId);
    const targets =
      opts.event === "assigned" && assignee
        ? [assignee]
        : assignee && opts.event !== "created"
          ? [assignee]
          : members;
    const notifyTargets = targets.filter((member) => member.id !== opts.actorUserId);
    if (notifyTargets.length === 0 && !(opts.event === "created" && config.extraEmails.length > 0)) {
      return;
    }

    const source = ticketSource(opts.ticket);
    const client = ticketClientName(opts.ticket);
    const href = `/admin/support/${opts.ticket.id}`;
    const ticketUrl = absoluteAppUrl(href);
    const title =
      opts.event === "created"
        ? `New ${source} ticket ${opts.ticket.id}`
        : opts.event === "assigned"
          ? `${opts.ticket.id} assigned`
          : opts.event === "closed"
            ? `${opts.ticket.id} closed`
            : `${opts.ticket.id} updated`;
    const defaultBody = [
      `${title}`,
      "",
      `Source: ${source}`,
      `Client: ${client}`,
      `Subject: ${opts.ticket.title}`,
      `Priority: ${opts.ticket.priority}`,
      `Status: ${opts.ticket.status}`,
      "",
      `Open Tech Support: ${ticketUrl}`,
    ].join("\n");
    const vars = assignVars({ ticket: opts.ticket, assignee, source, client, ticketUrl });
    const emailSubject =
      opts.event === "assigned" ? renderAutomationSubject(config.assignEmailSubject, vars) : title;
    const emailBody =
      opts.event === "assigned" ? renderAutomationTemplate(config.assignEmailBody, vars) : defaultBody;

    if (notifyTargets.length > 0) {
      insertNotificationsForUserIds(
        getDb(),
        notifyTargets.map((member) => member.id),
        {
          title,
          body: `${client} · ${opts.ticket.title}`,
          kind: opts.ticket.priority === "Critical" ? "danger" : "info",
          href,
          companyId: opts.ticket.companyId,
          ticketId: opts.ticket.id,
        },
      );
    }

    if (emailEnabled) {
      const emails = recipientEmails(
        notifyTargets,
        opts.event === "created" ? config.extraEmails : [],
      );
      for (const email of emails) {
        const member = targets.find((row) => (resolveUserWorkEmail(row) ?? row.email) === email);
        await sendTechDeskEmail(email, emailSubject, emailBody, member?.name ?? "Tech team");
      }
    }

    if (whatsappEnabled && assignee && assignee.id !== opts.actorUserId) {
      const message = renderAutomationTemplate(config.assignWhatsappBody, vars);
      await sendTechDeskWhatsApp(assignee.phone, message);
    }
  } catch (error) {
    console.error("[tech-desk] ticket notice dropped", error);
  }
}
