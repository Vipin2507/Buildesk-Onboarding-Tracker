import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bolt, FileText, LayoutDashboard, Mail, MessageCircle, Settings2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  DEFAULT_N8N_WEBHOOK_BASE,
  DEFAULT_WAHA_API_KEY,
  DEFAULT_WAHA_API_URL,
  DEFAULT_WAHA_SESSION,
  N8N_EMAIL_SEGMENT,
  N8N_HEALTH_SEGMENT,
} from "@/data/automationDefaults";
import { cn } from "@/lib/utils";
import { Route } from "@/routes/admin.automation";
import {
  adminSaveTechDeskAutomation,
  adminSaveTechDeskWebhooks,
  adminTechDeskAutomation,
  adminTechDeskChannelStatus,
  adminTechDeskHealthCheck,
  adminTestTechDeskChannel,
} from "@/server/api/command-center";

type AutomationDraft = {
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

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "rules", label: "Rules", icon: FileText },
  { id: "webhooks", label: "Webhooks", icon: Settings2 },
] as const;

const PLACEHOLDERS = [
  "{{assigneeName}}",
  "{{ticketId}}",
  "{{title}}",
  "{{source}}",
  "{{client}}",
  "{{priority}}",
  "{{status}}",
  "{{ticketUrl}}",
];

export function AdminAutomationPage() {
  const client = useQueryClient();
  const navigate = useNavigate({ from: "/admin/automation" });
  const { tab } = Route.useSearch();
  const automationQuery = useQuery({
    queryKey: ["admin-tech-desk-automation"],
    queryFn: () => adminTechDeskAutomation(),
  });
  const statusQuery = useQuery({
    queryKey: ["admin-tech-desk-channel-status"],
    queryFn: () => adminTechDeskChannelStatus(),
  });
  const saved = automationQuery.data?.success ? automationQuery.data.data : null;
  const status = statusQuery.data?.success ? statusQuery.data.data : null;
  const [draft, setDraft] = useState<AutomationDraft | null>(null);
  const [extraEmails, setExtraEmails] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [health, setHealth] = useState<{
    email: { ok: boolean; message: string };
    whatsapp: { ok: boolean; message: string };
  } | null>(null);
  const current = draft ?? saved;

  useEffect(() => {
    if (saved && !draft) setDraft(saved);
  }, [saved, draft]);

  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["admin-tech-desk-automation"] }),
      client.invalidateQueries({ queryKey: ["admin-tech-desk-channel-status"] }),
    ]);
  }

  async function saveRules() {
    if (!current) return;
    setSaving(true);
    const result = await adminSaveTechDeskAutomation({
      data: {
        emailOnCreate: current.emailOnCreate,
        emailOnAssign: current.emailOnAssign,
        emailOnUpdate: current.emailOnUpdate,
        emailOnClose: current.emailOnClose,
        whatsappOnAssign: current.whatsappOnAssign,
        extraEmails:
          extraEmails == null
            ? current.extraEmails
            : extraEmails
                .split(/[,\n]/)
                .map((value) => value.trim())
                .filter(Boolean),
        assignEmailSubject: current.assignEmailSubject,
        assignEmailBody: current.assignEmailBody,
        assignWhatsappBody: current.assignWhatsappBody,
      },
    });
    setSaving(false);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success("Automation rules saved");
    setDraft(result.data);
    setExtraEmails(null);
    await refresh();
  }

  async function saveWebhooks() {
    if (!current) return;
    setSaving(true);
    const result = await adminSaveTechDeskWebhooks({
      data: {
        automationsEnabled: current.automationsEnabled,
        n8nWebhookBase: current.n8nWebhookBase,
        emailEnabled: current.emailEnabled,
        emailCc: current.emailCc,
        wahaApiUrl: current.wahaApiUrl,
        wahaApiKey: current.wahaApiKey,
        wahaSessionName: current.wahaSessionName,
        wahaEnabled: current.wahaEnabled,
        healthHttpMethod: current.healthHttpMethod,
      },
    });
    setSaving(false);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success("Webhook settings saved");
    setDraft(result.data);
    await refresh();
  }

  async function runHealthCheck() {
    setChecking(true);
    const result = await adminTechDeskHealthCheck();
    setChecking(false);
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    setHealth(result.data);
    toast.success("Health check completed");
    await refresh();
  }

  async function sendTest(channel: "email" | "whatsapp") {
    const to = channel === "email" ? testEmail.trim() : testPhone.trim();
    if (!to) {
      toast.error(channel === "email" ? "Enter a test email" : "Enter a test phone number");
      return;
    }
    const result = await adminTestTechDeskChannel({ data: { channel, to } });
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success(channel === "email" ? "Test email sent" : "Test WhatsApp sent");
  }

  return (
    <div className="space-y-4 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#009bff]/10 text-[#009bff]">
            <Bolt className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[26px] font-semibold leading-none tracking-tight">Automation</h1>
            <p className="mt-1.5 max-w-2xl text-[13px] text-slate-500">
              Tech Support email via n8n <code className="rounded bg-slate-100 px-1 dark:bg-white/10">{N8N_EMAIL_SEGMENT}</code>
              {" "}and WhatsApp via WAHA. These webhooks belong to the admin panel.
            </p>
          </div>
        </div>
        {tab === "rules" ? (
          <Button type="button" className="h-8 text-xs" disabled={!current || saving} onClick={() => void saveRules()}>
            {saving ? "Saving…" : "Save rules"}
          </Button>
        ) : null}
        {tab === "webhooks" ? (
          <Button type="button" className="h-8 text-xs" disabled={!current || saving} onClick={() => void saveWebhooks()}>
            {saving ? "Saving…" : "Save webhooks"}
          </Button>
        ) : null}
      </div>

      <div className="flex gap-0.5 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-white/10 dark:bg-white/5">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => void navigate({ search: { tab: item.id } })}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-medium",
                active
                  ? "bg-white text-slate-900 shadow-sm dark:bg-[#0E1C33] dark:text-white"
                  : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {!current ? (
        <p className="text-sm text-slate-500">Loading automation…</p>
      ) : tab === "overview" ? (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <ChannelCard
              icon={Mail}
              title="Email"
              ready={health ? health.email.ok : status?.emailReady}
              hint={health?.email.message ?? status?.emailHint ?? "Checking email channel…"}
            />
            <ChannelCard
              icon={MessageCircle}
              title="WhatsApp"
              ready={health ? health.whatsapp.ok : status?.whatsappReady}
              hint={health?.whatsapp.message ?? status?.whatsappHint ?? "Checking WhatsApp channel…"}
            />
          </div>
          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Channel check</h2>
                <p className="mt-1 text-[13px] text-slate-500">
                  Health check pings <code className="rounded bg-slate-100 px-1 dark:bg-white/10">{N8N_HEALTH_SEGMENT}</code>
                  {status?.healthWebhook ? ` · ${status.healthWebhook}` : ""}.
                </p>
              </div>
              <Button type="button" variant="outline" className="h-8 text-xs" disabled={checking} onClick={() => void runHealthCheck()}>
                {checking ? "Checking…" : "Run health check"}
              </Button>
            </div>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <label className="text-xs">
                <span className="mb-1 block text-slate-500">Send a test email</span>
                <div className="flex gap-1.5">
                  <Input value={testEmail} onChange={(event) => setTestEmail(event.target.value)} placeholder="tech@buildesk.com" />
                  <Button type="button" className="h-9 shrink-0 text-xs" onClick={() => void sendTest("email")}>
                    Send
                  </Button>
                </div>
              </label>
              <label className="text-xs">
                <span className="mb-1 block text-slate-500">Send a test WhatsApp</span>
                <div className="flex gap-1.5">
                  <Input value={testPhone} onChange={(event) => setTestPhone(event.target.value)} placeholder="9876543210" />
                  <Button type="button" className="h-9 shrink-0 text-xs" onClick={() => void sendTest("whatsapp")}>
                    Send
                  </Button>
                </div>
              </label>
            </div>
          </section>
        </div>
      ) : tab === "rules" ? (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Ticket assigned</h2>
            <p className="mt-1 text-[13px] text-slate-500">
              Runs when a ticket is created with an assignee, or when the assignee changes. Email uses
              the tech profile support email, or the login email. WhatsApp uses the phone on the tech
              profile.
            </p>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <RuleCard
                icon={Mail}
                title="Mail the assignee"
                enabled={current.emailOnAssign}
                onToggle={(emailOnAssign) => setDraft({ ...current, emailOnAssign })}
              >
                <label className="text-xs">
                  <span className="mb-1 block text-slate-500">Subject</span>
                  <Input
                    value={current.assignEmailSubject}
                    onChange={(event) => setDraft({ ...current, assignEmailSubject: event.target.value })}
                  />
                </label>
                <label className="text-xs">
                  <span className="mb-1 block text-slate-500">Message</span>
                  <textarea
                    className="min-h-[148px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
                    value={current.assignEmailBody}
                    onChange={(event) => setDraft({ ...current, assignEmailBody: event.target.value })}
                  />
                </label>
              </RuleCard>
              <RuleCard
                icon={MessageCircle}
                title="WhatsApp the assignee"
                enabled={current.whatsappOnAssign}
                onToggle={(whatsappOnAssign) => setDraft({ ...current, whatsappOnAssign })}
              >
                <label className="text-xs">
                  <span className="mb-1 block text-slate-500">Message</span>
                  <textarea
                    className="min-h-[196px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
                    value={current.assignWhatsappBody}
                    onChange={(event) => setDraft({ ...current, assignWhatsappBody: event.target.value })}
                  />
                </label>
              </RuleCard>
            </div>
            <p className="mt-3 text-[11px] text-slate-500">Placeholders: {PLACEHOLDERS.join(" ")}</p>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Other ticket emails</h2>
            <p className="mt-1 text-[13px] text-slate-500">
              Create, update, and close notices still go by email to the tech team or the current
              assignee.
            </p>
            <div className="mt-3 grid gap-2">
              {(
                [
                  ["emailOnCreate", "Email the tech team when a support ticket is created"],
                  ["emailOnUpdate", "Email the assignee when a ticket is updated"],
                  ["emailOnClose", "Email the assignee when a ticket is resolved or closed"],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={current[key]}
                    onChange={(event) => setDraft({ ...current, [key]: event.target.checked })}
                  />
                  {label}
                </label>
              ))}
              <label className="text-xs">
                <span className="mb-1 block text-slate-500">Extra notification emails</span>
                <Input
                  value={extraEmails ?? current.extraEmails.join(", ")}
                  onChange={(event) => setExtraEmails(event.target.value)}
                  placeholder="tech@buildesk.com, oncall@buildesk.com"
                />
              </label>
            </div>
          </section>

          <p className="text-[12px] text-slate-500">
            Tech profiles, phones, and support emails are managed in{" "}
            <Link to="/admin/settings" className="font-medium text-[#009bff] hover:underline">
              Admin settings
            </Link>
            .
          </p>
        </>
      ) : (
        <div className="space-y-3">
          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <label className="flex items-center justify-between gap-3 text-sm">
              <div>
                <div className="font-semibold">Automations enabled</div>
                <div className="text-[12px] text-slate-500">Master switch for admin email and WhatsApp sends.</div>
              </div>
              <Switch
                checked={current.automationsEnabled}
                onCheckedChange={(value) => setDraft({ ...current, automationsEnabled: value === true })}
                size="sm"
              />
            </label>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Email (n8n)</h2>
            <p className="mt-1 text-[12px] text-slate-500">
              Webhook base. The app appends <code className="rounded bg-slate-100 px-1 dark:bg-white/10">{N8N_EMAIL_SEGMENT}</code>.
            </p>
            <label className="mt-3 block text-xs">
              <span className="mb-1 block text-slate-500">n8n webhook base</span>
              <Input
                value={current.n8nWebhookBase}
                onChange={(event) => setDraft({ ...current, n8nWebhookBase: event.target.value })}
                className="font-mono text-xs"
                placeholder={DEFAULT_N8N_WEBHOOK_BASE}
              />
            </label>
            <p className="mt-2 break-all font-mono text-[11px] text-slate-500">
              {(current.n8nWebhookBase || DEFAULT_N8N_WEBHOOK_BASE).replace(/\/+$/, "")}/{N8N_EMAIL_SEGMENT}
            </p>
            <label className="mt-3 block text-xs">
              <span className="mb-1 block text-slate-500">Global email CC (optional)</span>
              <Input
                value={current.emailCc}
                onChange={(event) => setDraft({ ...current, emailCc: event.target.value })}
                placeholder="manager@company.com"
              />
            </label>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <Switch
                checked={current.emailEnabled}
                onCheckedChange={(value) => setDraft({ ...current, emailEnabled: value === true })}
                size="sm"
              />
              Email channel enabled
            </label>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">WhatsApp (WAHA)</h2>
            <p className="mt-1 text-[12px] text-slate-500">
              Text messages via <code className="rounded bg-slate-100 px-1 dark:bg-white/10">POST /api/sendText</code>.
            </p>
            <div className="mt-3 grid gap-3">
              <label className="text-xs">
                <span className="mb-1 block text-slate-500">WAHA API URL</span>
                <Input
                  value={current.wahaApiUrl}
                  onChange={(event) => setDraft({ ...current, wahaApiUrl: event.target.value })}
                  className="font-mono text-xs"
                  placeholder={DEFAULT_WAHA_API_URL}
                />
              </label>
              <label className="text-xs">
                <span className="mb-1 block text-slate-500">API key</span>
                <div className="flex gap-1.5">
                  <Input
                    type={showApiKey ? "text" : "password"}
                    value={current.wahaApiKey}
                    onChange={(event) => setDraft({ ...current, wahaApiKey: event.target.value })}
                    className="font-mono text-xs"
                    placeholder={DEFAULT_WAHA_API_KEY}
                  />
                  <Button type="button" variant="outline" className="h-9 px-2 text-xs" onClick={() => setShowApiKey((value) => !value)}>
                    {showApiKey ? "Hide" : "Show"}
                  </Button>
                </div>
              </label>
              <label className="text-xs">
                <span className="mb-1 block text-slate-500">Session name</span>
                <Input
                  value={current.wahaSessionName}
                  onChange={(event) => setDraft({ ...current, wahaSessionName: event.target.value })}
                  className="font-mono text-xs"
                  placeholder={DEFAULT_WAHA_SESSION}
                />
              </label>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm">
              <Switch
                checked={current.wahaEnabled}
                onCheckedChange={(value) => setDraft({ ...current, wahaEnabled: value === true })}
                size="sm"
              />
              WAHA enabled
            </label>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Health check (n8n)</h2>
            <p className="mt-1 text-[12px] text-slate-500">
              Pings <code className="rounded bg-slate-100 px-1 dark:bg-white/10">{N8N_HEALTH_SEGMENT}</code> under the n8n webhook base.
            </p>
            <select
              className="mt-3 h-9 w-full rounded-md border border-input bg-transparent px-2 text-xs"
              value={current.healthHttpMethod}
              onChange={(event) =>
                setDraft({ ...current, healthHttpMethod: event.target.value === "GET" ? "GET" : "POST" })
              }
            >
              <option value="POST">POST</option>
              <option value="GET">GET</option>
            </select>
          </section>
        </div>
      )}
    </div>
  );
}

function ChannelCard({
  icon: Icon,
  title,
  ready,
  hint,
}: {
  icon: typeof Mail;
  title: string;
  ready?: boolean;
  hint: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 dark:border-white/10 dark:bg-[#0E1C33]">
      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500 dark:bg-white/10">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold">{title}</span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-medium",
              ready ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700",
            )}
          >
            {ready == null ? "Checking" : ready ? "Ready" : "Needs setup"}
          </span>
        </div>
        <p className="mt-0.5 text-[12px] text-slate-500">{hint}</p>
      </div>
    </div>
  );
}

function RuleCard({
  icon: Icon,
  title,
  enabled,
  onToggle,
  children,
}: {
  icon: typeof Mail;
  title: string;
  enabled: boolean;
  onToggle: (value: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-3 dark:border-white/10">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Icon className="h-4 w-4 text-[#009bff]" />
          <span className="text-sm font-semibold">{title}</span>
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-500">
          <input type="checkbox" checked={enabled} onChange={(event) => onToggle(event.target.checked)} />
          {enabled ? "On" : "Off"}
        </label>
      </div>
      <div className="grid gap-2">{children}</div>
    </div>
  );
}
