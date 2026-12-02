import { toast } from "sonner";

import type {
  AutomationEndpoint,
  AutomationHealthConfig,
  AutomationLog,
  AutomationPayload,
  AutomationTrigger,
} from "@/types/automation";
import type { Ticket } from "@/types";
import { useAutomationStore } from "@/stores/useAutomationStore";
import { useCompanyPortalStore } from "@/stores/useCompanyPortalStore";
import { useCompanyStore } from "@/stores/useCompanyStore";
import { useEmployeeStore, useUserStore } from "@/stores";
import { resolveCompanyManagerContact } from "@/lib/company-manager-contact";
import { pullErpAutomationConfigFromServer } from "@/lib/erp-automation-refresh";
import {
  AUTOMATION_SAMPLE_VARS,
  renderAutomationSubject,
  renderAutomationTemplate,
} from "@/services/automationTemplate";
import { checkWahaSession, phoneToWahaChatId, sendWahaMedia, sendWahaText } from "@/services/waha";
import { fetchN8nHealth, fetchN8nWebhook, normalizeIndiaPhone } from "@/lib/automationEndpoints";
import { automationMessageToEmailHtml } from "@/lib/automation-message-format";
import {
  n8nEmailFileFieldName,
  stripAttachmentBinariesFromPayload,
} from "@/lib/n8n-email-multipart";
import { N8N_EMAIL_SEGMENT, N8N_HEALTH_SEGMENT } from "@/data/automationDefaults";
import type { AutomationRule } from "@/types/automation";
import type { Company, TicketStatus } from "@/types";

function logId() {
  return `AL-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function summarizeResponse(body: string, max = 180) {
  const trimmed = body.trim();
  if (!trimmed) return "Empty response";
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

function mergeEmailCc(globalCc?: string, ruleCc?: string): string {
  const parts = [globalCc, ruleCc].flatMap((value) =>
    value
      ? value
          .split(/[,;]/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
  );
  return [...new Set(parts)].join(", ");
}

function buildN8nPayload(
  payload: AutomationPayload,
  ruleMeta?: { templateId?: string; templateName?: string; emailCc?: string },
): Record<string, unknown> {
  const store = useAutomationStore.getState();
  const { waha, settings } = store;
  const messageHtml = automationMessageToEmailHtml(payload.message);

  return {
    channel: payload.channel,
    templateId: ruleMeta?.templateId,
    templateName: ruleMeta?.templateName,
    trigger: payload.trigger,
    recipientPhone: normalizeIndiaPhone(payload.customerPhone) ?? payload.customerPhone,
    recipientEmail: payload.customerEmail,
    recipientName: payload.customerName,
    /** n8n Email node reads these. HTML so *bold* and _italic_ render in the mailbox. */
    messageBody: messageHtml,
    message: messageHtml,
    messageText: payload.message,
    messageHtml,
    emailHtml: messageHtml,
    emailBody: messageHtml,
    html: messageHtml,
    emailSubject: payload.subject,
    emailCc: mergeEmailCc(settings.emailCc, ruleMeta?.emailCc),
    entityType: payload.trigger === "company-created" ? "company" : "ticket",
    productScope: "erp",
    entityId: payload.ticketNumber,
    entityName: payload.companyName || payload.subject,
    wahaApiUrl: waha.apiUrl,
    wahaApiKey: waha.apiKey,
    wahaSession: waha.sessionName,
    test: payload.test ?? false,
    ticketNumber: payload.ticketNumber,
    companyName: payload.companyName,
    customerName: payload.customerName,
    customerEmail: payload.customerEmail,
    customerPhone: payload.customerPhone,
    subject: payload.subject,
    status: payload.status,
    ticketUrl: payload.ticketUrl,
    // Always last — n8n Wait requires a number ≥ 0 ("Invalid wait amount" if missing).
    delayHours: 0,
    waitAmount: 0,
    // Attachment metadata only — binaries go as multipart `email_file` / `email_file_N`.
    hasAttachments: (payload.attachments?.length ?? 0) > 0,
    attachmentCount: payload.attachments?.length ?? 0,
    attachments: (payload.attachments ?? []).map((a, i) => ({
      filename: a.filename,
      name: a.filename,
      mimetype: a.mimetype,
      contentType: a.mimetype,
      type: a.mimetype,
      field: n8nEmailFileFieldName(i),
    })),
    attachmentFields: (payload.attachments ?? []).map((_, i) => n8nEmailFileFieldName(i)),
    ownerName: payload.ownerName,
    ownerEmail: payload.ownerEmail,
    pocName: payload.pocName,
    pocEmail: payload.pocEmail,
  };
}

export async function sendAutomationRequest(
  endpoint: AutomationEndpoint,
  payload: AutomationPayload,
  meta?: {
    ticketId?: string;
    companyId?: string;
    existingLogId?: string;
    templateId?: string;
    templateName?: string;
    emailCc?: string;
  },
): Promise<AutomationLog> {
  const store = useAutomationStore.getState();

  if (!store.settings.automationsEnabled && !payload.test) {
    const attemptedAt = new Date().toISOString();
    const log: AutomationLog = {
      id: meta?.existingLogId ?? logId(),
      ticketId: meta?.ticketId,
      ticketNumber: payload.ticketNumber,
      companyId: meta?.companyId,
      channel: payload.channel,
      trigger: payload.trigger,
      status: "failed",
      requestPayload: payload as unknown as Record<string, unknown>,
      errorMessage: "Automations are globally disabled",
      attemptedAt,
      retryCount: 0,
    };
    store.upsertLog(log);
    return log;
  }
  const attemptedAt = new Date().toISOString();
  const baseLog: AutomationLog = {
    id: meta?.existingLogId ?? logId(),
    ticketId: meta?.ticketId,
    ticketNumber: payload.ticketNumber,
    companyId: meta?.companyId,
    channel: payload.channel,
    trigger: payload.trigger,
    status: "retrying",
    requestPayload: payload as unknown as Record<string, unknown>,
    attemptedAt,
    retryCount: meta?.existingLogId
      ? (store.logs.find((l) => l.id === meta.existingLogId)?.retryCount ?? 0) + 1
      : 0,
  };

  if (!endpoint.isEnabled) {
    const log: AutomationLog = {
      ...baseLog,
      status: "failed",
      errorMessage: `${endpoint.label} is disabled`,
    };
    store.upsertLog(log);
    return log;
  }

  store.upsertLog(baseLog);

  if (payload.channel === "whatsapp") {
    return sendViaWaha(store.waha, baseLog, payload);
  }

  const n8nBody = buildN8nPayload(payload, {
    templateId: meta?.templateId,
    templateName: meta?.templateName,
    emailCc: meta?.emailCc,
  });
  const emailFiles = (payload.attachments ?? [])
    .filter((a) => a.dataBase64?.trim())
    .map((a) => ({
      filename: a.filename,
      mimetype: a.mimetype,
      dataBase64: a.dataBase64,
    }));
  // Logs stay lean — never persist multi-MB base64 blobs.
  const logPayload =
    emailFiles.length > 0 ? stripAttachmentBinariesFromPayload(n8nBody, emailFiles) : n8nBody;

  store.upsertLog({
    ...baseLog,
    requestPayload: logPayload,
  });

  try {
    const result = await fetchN8nWebhook(
      N8N_EMAIL_SEGMENT,
      n8nBody,
      store.settings.n8nWebhookBase,
      emailFiles.length > 0 ? { files: emailFiles } : undefined,
    );
    if (!result.ok) {
      const log: AutomationLog = {
        ...baseLog,
        status: "failed",
        errorMessage: `HTTP ${result.status}: ${summarizeResponse(result.text, 240)}`,
        responseSummary: summarizeResponse(result.text),
        requestPayload: logPayload,
      };
      store.upsertLog(log);
      return log;
    }
    const log: AutomationLog = {
      ...baseLog,
      status: "success",
      responseSummary: summarizeResponse(result.text),
      requestPayload: logPayload,
    };
    store.upsertLog(log);
    return log;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network error";
    const log: AutomationLog = {
      ...baseLog,
      status: "failed",
      errorMessage: message,
      requestPayload: logPayload,
    };
    store.upsertLog(log);
    return log;
  }
}

async function sendViaWaha(
  waha: ReturnType<typeof useAutomationStore.getState>["waha"],
  baseLog: AutomationLog,
  payload: AutomationPayload,
): Promise<AutomationLog> {
  const store = useAutomationStore.getState();

  if (!waha.isEnabled) {
    const log: AutomationLog = {
      ...baseLog,
      status: "failed",
      errorMessage: "WAHA WhatsApp is disabled",
    };
    store.upsertLog(log);
    return log;
  }

  const chatId =
    payload.whatsappChatId?.trim() || phoneToWahaChatId(payload.customerPhone) || null;
  if (!chatId) {
    const log: AutomationLog = {
      ...baseLog,
      status: "failed",
      errorMessage: payload.whatsappChatId
        ? "No WhatsApp group linked for this company"
        : "No valid customer phone number for WhatsApp",
      requestPayload: {
        ...(payload as unknown as Record<string, unknown>),
        provider: "waha",
      },
    };
    store.upsertLog(log);
    return log;
  }

  const wahaRequest = {
    provider: "waha" as const,
    session: waha.sessionName,
    chatId,
    text: payload.message,
    attachmentCount: payload.attachments?.length ?? 0,
  };

  store.upsertLog({
    ...baseLog,
    requestPayload: { ...(payload as unknown as Record<string, unknown>), ...wahaRequest },
  });

  try {
    const result = await sendWahaText(waha, chatId, payload.message);
    if (!result.ok) {
      const log: AutomationLog = {
        ...baseLog,
        status: "failed",
        errorMessage: `WAHA HTTP ${result.status}: ${summarizeResponse(result.body, 240)}`,
        responseSummary: summarizeResponse(result.body),
        requestPayload: { ...(payload as unknown as Record<string, unknown>), ...wahaRequest },
      };
      store.upsertLog(log);
      return log;
    }

    const attachments = payload.attachments ?? [];
    for (const file of attachments) {
      const mediaResult = await sendWahaMedia(
        waha,
        "file",
        chatId,
        {
          mimetype: file.mimetype || "application/octet-stream",
          filename: file.filename,
          data: file.dataBase64,
        },
        { caption: file.filename },
      );
      if (!mediaResult.ok) {
        const log: AutomationLog = {
          ...baseLog,
          status: "failed",
          errorMessage: `Message sent, but attachment “${file.filename}” failed (HTTP ${mediaResult.status})`,
          responseSummary: summarizeResponse(mediaResult.body),
          requestPayload: { ...(payload as unknown as Record<string, unknown>), ...wahaRequest },
        };
        store.upsertLog(log);
        return log;
      }
    }

    const log: AutomationLog = {
      ...baseLog,
      status: "success",
      responseSummary: summarizeResponse(result.body),
      requestPayload: { ...(payload as unknown as Record<string, unknown>), ...wahaRequest },
    };
    store.upsertLog(log);
    return log;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network error";
    const log: AutomationLog = {
      ...baseLog,
      status: "failed",
      errorMessage: message,
      requestPayload: { ...(payload as unknown as Record<string, unknown>), ...wahaRequest },
    };
    store.upsertLog(log);
    return log;
  }
}

export async function retryAutomationLog(logId: string): Promise<AutomationLog | null> {
  const store = useAutomationStore.getState();
  const log = store.logs.find((l) => l.id === logId);
  if (!log) return null;
  const endpoint = store.endpoints.find((e) => e.channel === log.channel);
  if (!endpoint) return null;
  return sendAutomationRequest(endpoint, log.requestPayload as unknown as AutomationPayload, {
    ticketId: log.ticketId,
    companyId: log.companyId,
    existingLogId: log.id,
  });
}

export async function checkHealth(): Promise<{
  email: AutomationEndpoint["lastHealthCheck"];
  whatsapp: AutomationEndpoint["lastHealthCheck"];
  health: AutomationHealthConfig["lastHealthCheck"];
}> {
  const store = useAutomationStore.getState();
  const { healthCheck, endpoints, waha, settings } = store;

  const emailStarted = performance.now();
  const emailCheckedAt = new Date().toISOString();
  let emailRaw = "";
  let emailOk = false;
  let emailMessage = "";

  try {
    const result = await fetchN8nHealth(
      settings.n8nWebhookBase,
      N8N_HEALTH_SEGMENT,
      healthCheck.httpMethod,
    );
    emailRaw = result.text;
    emailOk = result.ok;
    emailMessage = emailOk ? "n8n connection OK" : `HTTP ${result.status}`;
  } catch (err) {
    emailMessage = err instanceof Error ? err.message : "Network error";
  }

  const emailLatency = Math.round(performance.now() - emailStarted);
  const emailStatus = emailOk ? ("healthy" as const) : ("unhealthy" as const);
  const emailCheck = {
    status: emailStatus,
    checkedAt: emailCheckedAt,
    latencyMs: emailLatency,
    message: emailMessage,
  };

  const wahaCheck = await checkWahaSession(waha);

  store.setEndpointHealth("email", emailCheck);
  store.setWahaHealth(wahaCheck);
  store.setHealthCheckResult({
    status: emailStatus,
    checkedAt: emailCheckedAt,
    latencyMs: emailLatency,
    message: emailMessage,
    rawResponse: summarizeResponse(emailRaw, 400),
  });

  return {
    email: endpoints.find((e) => e.channel === "email")?.lastHealthCheck ?? emailCheck,
    whatsapp: endpoints.find((e) => e.channel === "whatsapp")?.lastHealthCheck ?? wahaCheck,
    health: store.healthCheck.lastHealthCheck ?? emailCheck,
  };
}

function buildTicketContext(ticket: Ticket) {
  const company = useCompanyStore.getState().companies.find((c) => c.id === ticket.companyId);
  const portal = useCompanyPortalStore.getState().access.find((a) => a.companyId === ticket.companyId);
  const slug = portal?.slug;
  const ticketUrl =
    typeof window !== "undefined" && slug
      ? `${window.location.origin}/portal/${slug}/tickets`
      : undefined;

  return {
    companyName: company?.name ?? portal?.companyName ?? "Unknown company",
    customerName: portal?.contactName ?? company?.contact ?? company?.pocName ?? "Customer",
    customerEmail: portal?.contactEmail ?? company?.email,
    customerPhone: company?.phone || company?.pocMobile,
    ticketUrl,
  };
}

export function dispatchAutomationTrigger(
  trigger: AutomationTrigger,
  ticket: Ticket,
  opts?: { replyMessage?: string },
): void {
  void (async () => {
    const store = useAutomationStore.getState();
    if (!store.settings.automationsEnabled) return;
    const rules = store.rules.filter((r) => r.isActive && r.trigger === trigger);
    if (rules.length === 0) return;

    const ctx = buildTicketContext(ticket);
    const company = useCompanyStore.getState().companies.find((item) => item.id === ticket.companyId);
    const manager = company
      ? resolveCompanyManagerContact(
          company,
          useUserStore.getState().users,
          useEmployeeStore.getState().employees,
        )
      : null;
    const vars: Record<string, string> = {
      customerName: ctx.customerName,
      ticketNumber: ticket.id,
      companyName: ctx.companyName,
      status: ticket.status,
      ticketUrl: ctx.ticketUrl ?? "",
      subject: ticket.title,
      title: ticket.title,
      managerName: manager?.managerName ?? "",
      managerPhone: manager?.managerPhone ?? "",
      managerEmail: manager?.managerEmail ?? "",
      supportManager1Name: manager?.supportManager1Name ?? "",
      supportManager1Phone: manager?.supportManager1Phone ?? "",
      supportManager1Email: manager?.supportManager1Email ?? "",
      supportManager2Name: manager?.supportManager2Name ?? "",
      supportManager2Phone: manager?.supportManager2Phone ?? "",
      supportManager2Email: manager?.supportManager2Email ?? "",
    };

    for (const rule of rules) {
      const endpoint = store.endpoints.find((e) => e.channel === rule.channel);
      if (!endpoint) continue;

      const message = renderAutomationTemplate(
        opts?.replyMessage ? `${rule.templateBody}\n\nTeam reply:\n${opts.replyMessage}` : rule.templateBody,
        vars,
      );

      const payload: AutomationPayload = {
        channel: rule.channel,
        trigger,
        ticketNumber: ticket.id,
        companyName: ctx.companyName,
        customerName: ctx.customerName,
        customerEmail: ctx.customerEmail,
        customerPhone: ctx.customerPhone,
        subject: renderAutomationSubject(rule.templateSubject, vars),
        status: ticket.status,
        message,
        ticketUrl: ctx.ticketUrl,
      };

      const log = await sendAutomationRequest(endpoint, payload, {
        ticketId: ticket.id,
        companyId: ticket.companyId,
        templateId: rule.id,
        templateName: rule.name,
        emailCc: renderAutomationTemplate(rule.emailCc ?? "", vars),
      });

      const channelLabel = rule.channel === "email" ? "Email" : "WhatsApp";
      if (log.status === "success") {
        toast.success(`${channelLabel} notification sent`, {
          description: `${rule.name} · ${ticket.id}`,
          duration: 3500,
        });
      } else {
        toast.warning(`${channelLabel} notification failed`, {
          description: log.errorMessage ?? "Check Automation logs to retry",
          duration: 5000,
        });
      }
    }
  })().catch((err) => {
    console.warn("[automation] dispatch failed", err);
  });
}

export function isClosedTicketStatus(status: string) {
  return status === "Closed" || status === "Resolved";
}

function normalizeEmail(value?: string | null) {
  return value?.trim().toLowerCase() || "";
}

/** Kickoff email + WhatsApp when a company is created from Add Company. */
export function dispatchCompanyCreatedAutomation(company: Company): void {
  void (async () => {
    await pullErpAutomationConfigFromServer();
    const store = useAutomationStore.getState();
    if (!store.settings.automationsEnabled) return;
    const rules = store.rules.filter((r) => r.isActive && r.trigger === "company-created");
    if (rules.length === 0) return;

    const pocEmail = company.pocEmail?.trim() || company.email.trim();
    const ownerEmail = company.ownerEmail?.trim() || "";
    const ownerCc =
      ownerEmail && normalizeEmail(ownerEmail) !== normalizeEmail(pocEmail) ? ownerEmail : "";
    const pocName = company.pocName?.trim() || company.contact;
    const ownerName = company.ownerName?.trim() || company.contact;
    const groupId = company.whatsappGroupId?.trim() || "";

    // Share Excel/docs across email + WhatsApp kickoff rules (attach once, send on both).
    const sharedAttachments = (() => {
      const byKey = new Map<string, NonNullable<AutomationPayload["attachments"]>[number]>();
      for (const rule of rules) {
        for (const file of rule.attachments ?? []) {
          const key = `${file.filename}::${file.dataBase64.length}`;
          if (!byKey.has(key)) byKey.set(key, file);
        }
      }
      return [...byKey.values()];
    })();

    const manager = resolveCompanyManagerContact(
      company,
      useUserStore.getState().users,
      useEmployeeStore.getState().employees,
    );
    const vars: Record<string, string> = {
      customerName: pocName,
      companyName: company.name,
      accountName: company.name,
      pocName,
      pocEmail,
      ownerName,
      ownerEmail: ownerEmail || ownerName,
      ticketNumber: company.id,
      status: company.status,
      subject: `ERP implementation — ${company.name}`,
      title: `ERP implementation — ${company.name}`,
      ticketUrl: "",
      managerName: manager.managerName,
      managerPhone: manager.managerPhone,
      managerEmail: manager.managerEmail,
      supportManager1Name: manager.supportManager1Name,
      supportManager1Phone: manager.supportManager1Phone,
      supportManager1Email: manager.supportManager1Email,
      supportManager2Name: manager.supportManager2Name,
      supportManager2Phone: manager.supportManager2Phone,
      supportManager2Email: manager.supportManager2Email,
    };

    for (const rule of rules) {
      const endpoint = store.endpoints.find((e) => e.channel === rule.channel);
      if (!endpoint) continue;

      const message = renderAutomationTemplate(rule.templateBody, vars);
      const ownAttachments = rule.attachments ?? [];
      const attachments =
        ownAttachments.length > 0
          ? ownAttachments
          : sharedAttachments.length > 0
            ? sharedAttachments
            : undefined;
      const payload: AutomationPayload = {
        channel: rule.channel,
        trigger: "company-created",
        ticketNumber: company.id,
        companyName: company.name,
        customerName: pocName,
        customerEmail: pocEmail,
        customerPhone: company.pocMobile || company.phone,
        subject: renderAutomationSubject(rule.templateSubject, vars),
        status: company.status,
        message,
        whatsappChatId: rule.channel === "whatsapp" ? groupId || undefined : undefined,
        attachments,
        ownerName,
        ownerEmail: ownerEmail || undefined,
        pocName,
        pocEmail,
      };

      const log = await sendAutomationRequest(endpoint, payload, {
        companyId: company.id,
        templateId: rule.id,
        templateName: rule.name,
        emailCc: mergeEmailCc(ownerCc, renderAutomationTemplate(rule.emailCc ?? "", vars)),
      });

      const channelLabel = rule.channel === "email" ? "Email" : "WhatsApp";
      if (log.status === "success") {
        toast.success(`${channelLabel} kickoff sent`, {
          description: `${rule.name} · ${company.name}`,
          duration: 3500,
        });
      } else {
        toast.warning(`${channelLabel} kickoff failed`, {
          description: log.errorMessage ?? "Check Automation logs",
          duration: 5000,
        });
      }
    }
  })().catch((err) => {
    console.warn("[automation] company-created dispatch failed", err);
  });
}

function buildPayloadFromRule(
  rule: AutomationRule,
  opts?: { customerEmail?: string; customerPhone?: string; test?: boolean },
): AutomationPayload {
  const vars = { ...AUTOMATION_SAMPLE_VARS };
  const message = renderAutomationTemplate(rule.templateBody, vars);
  const prefix = opts?.test ? "[TEST] " : "";

  return {
    channel: rule.channel,
    trigger: rule.trigger,
    ticketNumber: vars.ticketNumber,
    companyName: vars.companyName,
    customerName: vars.customerName,
    customerEmail: opts?.customerEmail?.trim() || "test@example.com",
    customerPhone: opts?.customerPhone?.trim() || "+919999999999",
    subject: renderAutomationSubject(rule.templateSubject, vars),
    status: vars.status as TicketStatus,
    message: `${prefix}${message}`,
    ticketUrl: vars.ticketUrl,
    test: opts?.test ?? false,
  };
}

/** Send a sample notification for a rule (logged like production sends). */
export async function testAutomationRule(
  ruleId: string,
  overrides?: {
    customerEmail?: string;
    customerPhone?: string;
    /** Current dialog values, including CC that has not been saved yet. */
    draft?: Partial<
      Pick<AutomationRule, "name" | "channel" | "trigger" | "templateSubject" | "templateBody" | "emailCc" | "attachments">
    >;
  },
): Promise<AutomationLog | null> {
  const store = useAutomationStore.getState();
  const stored = store.rules.find((r) => r.id === ruleId);
  if (!stored) return null;
  const rule: AutomationRule = { ...stored, ...overrides?.draft, id: stored.id };

  const endpoint = store.endpoints.find((e) => e.channel === rule.channel);
  if (!endpoint) return null;

  const payload = buildPayloadFromRule(rule, { ...overrides, test: true });
  return sendAutomationRequest(endpoint, payload, {
    templateId: rule.id,
    templateName: rule.name,
    emailCc: renderAutomationTemplate(rule.emailCc ?? "", AUTOMATION_SAMPLE_VARS),
  });
}

/** Send test using the first rule for a channel, or a minimal default template. */
export async function testAutomationChannel(
  channel: AutomationEndpoint["channel"],
  overrides?: { customerEmail?: string; customerPhone?: string },
): Promise<AutomationLog | null> {
  const store = useAutomationStore.getState();
  const rule =
    store.rules.find((r) => r.channel === channel) ??
    ({
      id: "test-fallback",
      name: `Test ${channel}`,
      trigger: "ticket-created" as const,
      channel,
      isActive: true,
      templateSubject: "Test notification — {{ticketNumber}}",
      templateBody: "Hi {{customerName}}, this is a test from Buildesk automation ({{companyName}}).",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } satisfies AutomationRule);

  const endpoint = store.endpoints.find((e) => e.channel === channel);
  if (!endpoint) return null;

  const payload = buildPayloadFromRule(rule, { ...overrides, test: true });
  return sendAutomationRequest(endpoint, payload, {
    templateId: rule.id,
    templateName: rule.name,
    emailCc: renderAutomationTemplate(rule.emailCc ?? "", AUTOMATION_SAMPLE_VARS),
  });
}

export function notifyAutomationResult(log: AutomationLog, label: string) {
  const channelLabel = log.channel === "email" ? "Email" : "WhatsApp";
  if (log.status === "success") {
    toast.success(`${label} — ${channelLabel} sent`, {
      description: log.responseSummary ?? "Webhook accepted the test payload",
      duration: 4500,
    });
  } else {
    toast.warning(`${label} — ${channelLabel} failed`, {
      description: log.errorMessage ?? "See Automation logs to retry",
      duration: 5500,
    });
  }
}
