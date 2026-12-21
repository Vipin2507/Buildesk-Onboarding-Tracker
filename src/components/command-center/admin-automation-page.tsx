import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bolt, Mail, MessageCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  adminSaveTechDeskAutomation,
  adminTechDeskAutomation,
  adminTechDeskChannelStatus,
} from "@/server/api/command-center";
import { cn } from "@/lib/utils";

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
};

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
  const current = draft ?? saved;

  useEffect(() => {
    if (saved && !draft) setDraft(saved);
  }, [saved, draft]);

  async function save() {
    if (!current) return;
    setSaving(true);
    const result = await adminSaveTechDeskAutomation({
      data: {
        ...current,
        extraEmails:
          extraEmails == null
            ? current.extraEmails
            : extraEmails
                .split(/[,\n]/)
                .map((value) => value.trim())
                .filter(Boolean),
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
    await client.invalidateQueries({ queryKey: ["admin-tech-desk-automation"] });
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
              Tech Support rules for email and WhatsApp. Assignment messages go to the tech executive
              on the ticket.
            </p>
          </div>
        </div>
        <Button type="button" className="h-8 text-xs" disabled={!current || saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save rules"}
        </Button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <ChannelCard
          icon={Mail}
          title="Email"
          ready={status?.emailReady}
          hint={status?.emailHint ?? "Checking email channel…"}
        />
        <ChannelCard
          icon={MessageCircle}
          title="WhatsApp"
          ready={status?.whatsappReady}
          hint={status?.whatsappHint ?? "Checking WhatsApp channel…"}
        />
      </div>

      {!current ? (
        <p className="text-sm text-slate-500">Loading automation rules…</p>
      ) : (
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
            <p className="mt-3 text-[11px] text-slate-500">
              Placeholders: {PLACEHOLDERS.join(" ")}
            </p>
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
