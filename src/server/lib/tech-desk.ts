import { eq } from "drizzle-orm";

import { absoluteAppUrl } from "@/lib/app-base-url";
import { automationMessageToEmailHtml } from "@/lib/automation-message-format";
import { buildN8nWebhookUrl, phoneToWahaChatId } from "@/lib/automationEndpoints";
import { resolveUserWorkEmail } from "@/lib/user-email";
import {
  DEFAULT_N8N_WEBHOOK_BASE,
  DEFAULT_WAHA_CONFIG,
  N8N_EMAIL_SEGMENT,
  N8N_HEALTH_SEGMENT,
} from "@/data/automationDefaults";
import { ApiError, hashPassword, newId, nowIso, toPublicUser } from "@/server/auth/session";
import { getDb, getSqlite } from "@/server/db/client";
import { appConfig, companies, crmAccounts, users } from "@/server/db/schema";
import { insertNotificationsForUserIds } from "@/server/api/notifications";
import { requirePlatformOwner, writeAdminAudit } from "@/server/lib/command-center";
import { renderAutomationSubject, renderAutomationTemplate } from "@/services/automationTemplate";
import { ticketSupportAssigneeIds } from "@/lib/ticket-assignees";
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
  automationsEnabled: boolean;
  n8nWebhookBase: string;
  emailEnabled: boolean;
  emailCc: string;
  wahaApiUrl: string;
  wahaApiKey: string;
  wahaSessionName: string;
  wahaEnabled: boolean;
  healthHttpMethod: "GET" | "POST";
};

export type TechDeskChannelStatus = {
  emailReady: boolean;
  whatsappReady: boolean;
  emailHint: string;
  whatsappHint: string;
  emailWebhook: string;
  healthWebhook: string;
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
  automationsEnabled: true,
  n8nWebhookBase: DEFAULT_N8N_WEBHOOK_BASE,
  emailEnabled: true,
  emailCc: "",
  wahaApiUrl: DEFAULT_WAHA_CONFIG.apiUrl,
  wahaApiKey: DEFAULT_WAHA_CONFIG.apiKey,
  wahaSessionName: DEFAULT_WAHA_CONFIG.sessionName,
  wahaEnabled: DEFAULT_WAHA_CONFIG.isEnabled,
  healthHttpMethod: "POST",
};

let schemaReady = false;

export function ensureTechDeskSchema() {
  if (schemaReady) return;
  const sqlite = getSqlite();
  const columns = sqlite.prepare(`PRAGMA table_info(users)`).all() as { name: string }[];
  if (!columns.some((column) => column.name === "tech_desk")) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN tech_desk INTEGER NOT NULL DEFAULT 0`);
  }
  if (!columns.some((column) => column.name === "tech_admin")) {
    sqlite.exec(`ALTER TABLE users ADD COLUMN tech_admin INTEGER NOT NULL DEFAULT 0`);
  }
  sqlite.exec(`
    UPDATE users
    SET role = CASE WHEN tech_admin = 1 THEN 'Tech Admin' ELSE 'Viewer' END,
        updated_at = datetime('now')
    WHERE tech_desk = 1
      AND IFNULL(platform_owner, 0) = 0
      AND lower(trim(role)) = 'admin'
  `);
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

function seedWebhookDefaults(): Pick<
  TechDeskAutomation,
  | "automationsEnabled"
  | "n8nWebhookBase"
  | "emailEnabled"
  | "emailCc"
  | "wahaApiUrl"
  | "wahaApiKey"
  | "wahaSessionName"
  | "wahaEnabled"
  | "healthHttpMethod"
> {
  const erp = readAutomationSnapshot("automation");
  const crm = readAutomationSnapshot("crm-automation");
  const waha = { ...DEFAULT_WAHA_CONFIG, ...(erp?.waha ?? crm?.waha ?? {}) };
  const emailEp = erp?.endpoints?.find((endpoint) => endpoint.channel === "email");
  return {
    automationsEnabled: erp?.settings?.automationsEnabled !== false,
    n8nWebhookBase:
      erp?.settings?.n8nWebhookBase?.trim() ||
      n8nBaseFromWebhook(emailEp?.webhookUrl) ||
      DEFAULT_N8N_WEBHOOK_BASE,
    emailEnabled: emailEp?.isEnabled !== false,
    emailCc: "",
    wahaApiUrl: waha.apiUrl || DEFAULT_WAHA_CONFIG.apiUrl,
    wahaApiKey: waha.apiKey || DEFAULT_WAHA_CONFIG.apiKey,
    wahaSessionName: waha.sessionName || DEFAULT_WAHA_CONFIG.sessionName,
    wahaEnabled: waha.isEnabled !== false,
    healthHttpMethod: "POST",
  };
}

function n8nBaseFromWebhook(url: string | undefined) {
  const value = url?.trim();
  if (!value) return "";
  return value.replace(/\/+$/, "").replace(/\/[^/]+$/, "");
}

function normalizeAutomation(parsed: Partial<TechDeskAutomation> | null): TechDeskAutomation {
  const seeded = seedWebhookDefaults();
  return {
    emailOnCreate: parsed?.emailOnCreate !== false,
    emailOnAssign: parsed?.emailOnAssign !== false,
    emailOnUpdate: parsed?.emailOnUpdate !== false,
    emailOnClose: parsed?.emailOnClose !== false,
    whatsappOnAssign: parsed?.whatsappOnAssign !== false,
    extraEmails: normalizeEmails(Array.isArray(parsed?.extraEmails) ? parsed.extraEmails : []),
    assignEmailSubject: textOrDefault(parsed?.assignEmailSubject, DEFAULT_ASSIGN_EMAIL_SUBJECT),
    assignEmailBody: textOrDefault(parsed?.assignEmailBody, DEFAULT_ASSIGN_EMAIL_BODY),
    assignWhatsappBody: textOrDefault(parsed?.assignWhatsappBody, DEFAULT_ASSIGN_WHATSAPP_BODY),
    automationsEnabled: parsed?.automationsEnabled ?? seeded.automationsEnabled,
    n8nWebhookBase: textOrDefault(parsed?.n8nWebhookBase, seeded.n8nWebhookBase),
    emailEnabled: parsed?.emailEnabled ?? seeded.emailEnabled,
    emailCc: typeof parsed?.emailCc === "string" ? parsed.emailCc : seeded.emailCc,
    wahaApiUrl: textOrDefault(parsed?.wahaApiUrl, seeded.wahaApiUrl),
    wahaApiKey: textOrDefault(parsed?.wahaApiKey, seeded.wahaApiKey),
    wahaSessionName: textOrDefault(parsed?.wahaSessionName, seeded.wahaSessionName),
    wahaEnabled: parsed?.wahaEnabled ?? seeded.wahaEnabled,
    healthHttpMethod: parsed?.healthHttpMethod === "GET" ? "GET" : "POST",
  };
}

function writeTechDeskConfig(next: TechDeskAutomation) {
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
}

export function getTechDeskAutomation(): TechDeskAutomation {
  ensureTechDeskSchema();
  const row = getDb().select().from(appConfig).where(eq(appConfig.key, CONFIG_KEY)).get();
  if (!row?.valueJson) return normalizeAutomation(null);
  try {
    return normalizeAutomation(JSON.parse(row.valueJson) as Partial<TechDeskAutomation>);
  } catch {
    return normalizeAutomation(null);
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
    ...current,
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
  writeTechDeskConfig(next);
  writeAdminAudit(actor, "tech-desk.settings", "tech-desk", CONFIG_KEY, {
    emailOnCreate: next.emailOnCreate,
    emailOnAssign: next.emailOnAssign,
    emailOnUpdate: next.emailOnUpdate,
    emailOnClose: next.emailOnClose,
    whatsappOnAssign: next.whatsappOnAssign,
  });
  return next;
}

export function saveTechDeskWebhooks(input: {
  automationsEnabled: boolean;
  n8nWebhookBase: string;
  emailEnabled: boolean;
  emailCc?: string;
  wahaApiUrl: string;
  wahaApiKey: string;
  wahaSessionName: string;
  wahaEnabled: boolean;
  healthHttpMethod: "GET" | "POST";
}) {
  const actor = requirePlatformOwner();
  ensureTechDeskSchema();
  const current = getTechDeskAutomation();
  const next: TechDeskAutomation = {
    ...current,
    automationsEnabled: Boolean(input.automationsEnabled),
    n8nWebhookBase: textOrDefault(input.n8nWebhookBase, current.n8nWebhookBase).replace(/\/+$/, ""),
    emailEnabled: Boolean(input.emailEnabled),
    emailCc: input.emailCc?.trim() ?? "",
    wahaApiUrl: textOrDefault(input.wahaApiUrl, current.wahaApiUrl).replace(/\/+$/, ""),
    wahaApiKey: input.wahaApiKey.trim() || current.wahaApiKey,
    wahaSessionName: textOrDefault(input.wahaSessionName, current.wahaSessionName),
    wahaEnabled: Boolean(input.wahaEnabled),
    healthHttpMethod: input.healthHttpMethod === "GET" ? "GET" : "POST",
  };
  writeTechDeskConfig(next);
  writeAdminAudit(actor, "tech-desk.webhooks", "tech-desk", CONFIG_KEY, {
    n8nWebhookBase: next.n8nWebhookBase,
    emailEnabled: next.emailEnabled,
    wahaEnabled: next.wahaEnabled,
    wahaSessionName: next.wahaSessionName,
  });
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

function resolveTechDeskEmail() {
  const config = getTechDeskAutomation();
  const enabled = config.automationsEnabled && config.emailEnabled;
  const webhook = config.n8nWebhookBase
    ? buildN8nWebhookUrl(config.n8nWebhookBase, N8N_EMAIL_SEGMENT)
    : "";
  return { enabled, webhook, base: config.n8nWebhookBase, cc: config.emailCc };
}

function resolveTechDeskWaha(): WahaConfig | null {
  const config = getTechDeskAutomation();
  if (!config.automationsEnabled || !config.wahaEnabled) return null;
  if (!config.wahaApiUrl.trim() || !config.wahaSessionName.trim()) return null;
  return {
    apiUrl: config.wahaApiUrl,
    apiKey: config.wahaApiKey,
    sessionName: config.wahaSessionName,
    isEnabled: true,
  };
}

export function getTechDeskChannelStatus(): TechDeskChannelStatus {
  requirePlatformOwner();
  const email = resolveTechDeskEmail();
  const waha = resolveTechDeskWaha();
  const config = getTechDeskAutomation();
  return {
    emailReady: email.enabled && Boolean(email.webhook),
    whatsappReady: Boolean(waha),
    emailHint: !config.automationsEnabled
      ? "Admin automations are turned off."
      : !config.emailEnabled
        ? "Email channel is turned off."
        : email.webhook
          ? `Email posts to ${N8N_EMAIL_SEGMENT}.`
          : "Set the n8n webhook base in Webhooks.",
    whatsappHint: waha
      ? `WhatsApp uses WAHA session ${waha.sessionName}.`
      : "Enable WAHA and set the API URL and session in Webhooks.",
    emailWebhook: email.webhook,
    healthWebhook: config.n8nWebhookBase
      ? buildN8nWebhookUrl(config.n8nWebhookBase, N8N_HEALTH_SEGMENT)
      : "",
  };
}

export async function checkTechDeskAutomationHealth() {
  requirePlatformOwner();
  const config = getTechDeskAutomation();
  const started = Date.now();
  let emailOk = false;
  let emailMessage = "n8n webhook base is missing";
  if (config.n8nWebhookBase) {
    try {
      const url = buildN8nWebhookUrl(config.n8nWebhookBase, N8N_HEALTH_SEGMENT);
      const res = await fetch(url, {
        method: config.healthHttpMethod,
        headers: {
          Accept: "application/json",
          ...(config.healthHttpMethod === "POST" ? { "Content-Type": "application/json" } : {}),
        },
        body:
          config.healthHttpMethod === "POST"
            ? JSON.stringify({ ping: true, source: "buildesk-admin" })
            : undefined,
      });
      emailOk = res.ok;
      emailMessage = emailOk ? "n8n connection OK" : `HTTP ${res.status}`;
    } catch (error) {
      emailMessage = error instanceof Error ? error.message : "Network error";
    }
  }
  const waha = resolveTechDeskWaha();
  let whatsappOk = false;
  let whatsappMessage = "WAHA is not configured";
  if (waha) {
    try {
      const res = await fetch(
        `${waha.apiUrl.replace(/\/+$/, "")}/api/sessions/${encodeURIComponent(waha.sessionName)}`,
        {
          method: "GET",
          headers: { Accept: "application/json", "X-Api-Key": waha.apiKey },
        },
      );
      whatsappOk = res.ok;
      whatsappMessage = whatsappOk ? "WAHA session OK" : `HTTP ${res.status}`;
    } catch (error) {
      whatsappMessage = error instanceof Error ? error.message : "Network error";
    }
  }
  return {
    email: {
      ok: emailOk,
      message: emailMessage,
      latencyMs: Date.now() - started,
      webhook: config.n8nWebhookBase
        ? buildN8nWebhookUrl(config.n8nWebhookBase, N8N_HEALTH_SEGMENT)
        : "",
    },
    whatsapp: {
      ok: whatsappOk,
      message: whatsappMessage,
    },
  };
}

export async function testTechDeskChannel(input: {
  channel: "email" | "whatsapp";
  to: string;
}) {
  requirePlatformOwner();
  const config = getTechDeskAutomation();
  if (!config.automationsEnabled) throw new ApiError(400, "Admin automations are turned off");
  if (input.channel === "email") {
    const ok = await sendTechDeskEmail(
      input.to.trim(),
      "Buildesk admin automation test",
      "This is a test email from Admin Automation.",
      "Admin",
    );
    if (!ok) throw new ApiError(400, "Test email failed. Check the n8n webhook settings.");
    return { ok: true as const };
  }
  const ok = await sendTechDeskWhatsApp(input.to, "Buildesk admin automation test");
  if (!ok) throw new ApiError(400, "Test WhatsApp failed. Check WAHA settings and the phone number.");
  return { ok: true as const };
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
  techAdmin?: boolean;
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
        role: input.techAdmin ? "Tech Admin" : "Viewer",
        productScope: "erp",
        techDesk: true,
        techAdmin: Boolean(input.techAdmin),
        department: "Tech",
        jobTitle: input.techAdmin ? "Tech admin" : "Tech support",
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
      role: input.techAdmin ? "Tech Admin" : "Viewer",
      productScope: "erp",
      platformOwner: false,
      techDesk: true,
      techAdmin: Boolean(input.techAdmin),
      active: input.active,
      phone: input.phone?.trim() || null,
      jobTitle: input.techAdmin ? "Tech admin" : "Tech support",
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

export function isTechDeskAdmin(user: {
  techDesk?: boolean | number | null;
  techAdmin?: boolean | number | null;
  platformOwner?: boolean | number | null;
}) {
  return Boolean(user.techDesk) && Boolean(user.techAdmin) && !user.platformOwner;
}

export function isTechDeskExecutive(user: {
  techDesk?: boolean | number | null;
  techAdmin?: boolean | number | null;
  platformOwner?: boolean | number | null;
}) {
  return Boolean(user.techDesk) && !user.platformOwner && !user.techAdmin;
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
  user: {
    id: string;
    techDesk?: boolean | number | null;
    techAdmin?: boolean | number | null;
    platformOwner?: boolean | number | null;
  },
  ticket: {
    assignedUserId?: string | null;
    assignedUserIds?: string[] | null;
    assignedUserIdsJson?: string | null;
  },
) {
  if (!isTechDeskExecutive(user)) return;
  if (!ticketSupportAssigneeIds(ticket).includes(user.id)) {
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
  const email = resolveTechDeskEmail();
  if (!email.enabled || !email.base) return false;
  const html = automationMessageToEmailHtml(body);
  try {
    const res = await fetch(buildN8nWebhookUrl(email.base, N8N_EMAIL_SEGMENT), {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        channel: "email",
        trigger: "tech-desk-ticket",
        recipientEmail: to,
        recipientName,
        messageBody: html,
        message: html,
        messageText: body,
        messageHtml: html,
        emailHtml: html,
        emailBody: html,
        html,
        emailSubject: subject,
        emailCc: email.cc,
        entityType: "ticket",
        productScope: "admin",
        subject,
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
  const waha = resolveTechDeskWaha();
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
  previousAssigneeIds?: string[];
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
    const assigneeIds = ticketSupportAssigneeIds(opts.ticket);
    const assignees = members.filter((member) => assigneeIds.includes(member.id));
    const assignee = assignees[0];
    const previousIds =
      opts.previousAssigneeIds ?? (opts.previousAssigneeId ? [opts.previousAssigneeId] : []);
    const newlyAssigned = assignees.filter((member) => !previousIds.includes(member.id));
    const targets =
      opts.event === "assigned" && newlyAssigned.length > 0
        ? newlyAssigned
        : assignees.length > 0 && opts.event !== "created"
          ? assignees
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
      if (opts.event === "assigned" && notifyTargets.length > 0) {
        for (const member of notifyTargets) {
          const email = resolveUserWorkEmail(member) ?? member.email;
          if (!email) continue;
          const memberVars = assignVars({
            ticket: opts.ticket,
            assignee: member,
            source,
            client,
            ticketUrl,
          });
          await sendTechDeskEmail(
            email,
            renderAutomationSubject(config.assignEmailSubject, memberVars),
            renderAutomationTemplate(config.assignEmailBody, memberVars),
            member.name,
          );
        }
      } else {
        const emails = recipientEmails(
          notifyTargets,
          opts.event === "created" ? config.extraEmails : [],
        );
        for (const email of emails) {
          const member = targets.find((row) => (resolveUserWorkEmail(row) ?? row.email) === email);
          await sendTechDeskEmail(email, emailSubject, emailBody, member?.name ?? "Tech team");
        }
      }
    }

    if (whatsappEnabled) {
      const whatsappTargets = (newlyAssigned.length > 0 ? newlyAssigned : assignees).filter(
        (member) => member.id !== opts.actorUserId,
      );
      for (const member of whatsappTargets) {
        const memberVars = assignVars({
          ticket: opts.ticket,
          assignee: member,
          source,
          client,
          ticketUrl,
        });
        const message = renderAutomationTemplate(config.assignWhatsappBody, memberVars);
        await sendTechDeskWhatsApp(member.phone, message);
      }
    }
  } catch (error) {
    console.error("[tech-desk] ticket notice dropped", error);
  }
}
