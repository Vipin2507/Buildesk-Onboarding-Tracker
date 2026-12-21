import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, KeyRound, LifeBuoy, Settings2, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ApiManagementPanel } from "@/components/command-center/api-management-panel";
import { TechTeamPanel } from "@/components/command-center/tech-team-panel";
import { UserAdminPanel } from "@/components/command-center/user-admin-panel";
import { adminSaveSettings, adminSettings } from "@/server/api/command-center";
import { useAuthStore } from "@/stores";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "monitor", label: "Monitoring", hint: "Session timing", icon: Activity },
  { id: "users", label: "Users", hint: "App logins", icon: Users },
  { id: "tech", label: "Tech team", hint: "Support desk", icon: LifeBuoy },
  { id: "api", label: "API management", hint: "Analyst keys", icon: KeyRound },
] as const;

type TabId = (typeof TABS)[number]["id"];

const MONITOR_FIELDS = [
  { key: "heartbeatSeconds", label: "Heartbeat seconds", hint: "How often a signed-in browser reports that it is still open." },
  { key: "onlineMinutes", label: "Online window (minutes)", hint: "A person stays online while a heartbeat arrives inside this window." },
  { key: "idleMinutes", label: "Idle after (minutes)", hint: "Minutes without a page view before the session is marked idle." },
  { key: "failedLoginThreshold", label: "Failed login alert", hint: "Failed sign-ins before Command Center raises a high alert." },
  { key: "retentionDays", label: "Retention note (days)", hint: "Stored as a note for how long monitoring history should be kept." },
] as const;

export function SettingsPage() {
  const owner = useAuthStore((s) => Boolean(s.user?.platformOwner));
  const [tab, setTab] = useState<TabId>("monitor");
  const query = useQuery({ queryKey: ["admin-settings"], queryFn: () => adminSettings() });
  const client = useQueryClient();
  const config = query.data?.success ? query.data.data : null;
  const [form, setForm] = useState<null | typeof config>(null);
  const current = form ?? config;

  return (
    <div className="space-y-4 pb-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#009bff]/10 text-[#009bff]">
            <Settings2 className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-[26px] font-semibold leading-none tracking-tight">Admin settings</h1>
            <p className="mt-1.5 max-w-2xl text-[13px] text-slate-500">
              Monitoring, logins, the tech desk, and read-only payment API keys for analysis. Assignment
              mail and WhatsApp rules are on the Automation page.
            </p>
          </div>
        </div>
      </div>

      {owner ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {TABS.map((item) => {
            const Icon = item.icon;
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  "flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors",
                  selected
                    ? "border-[#009bff]/40 bg-white shadow-sm ring-1 ring-[#009bff]/20 dark:bg-[#0E1C33]"
                    : "border-slate-200 bg-white/70 hover:border-[#009bff]/30 dark:border-white/10 dark:bg-[#0E1C33]/70",
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-lg",
                    selected ? "bg-[#009bff] text-white" : "bg-slate-100 text-slate-500 dark:bg-white/10",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span>
                  <span className="block text-sm font-semibold">{item.label}</span>
                  <span className="block text-[11px] text-slate-500">{item.hint}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {owner && tab === "users" ? <UserAdminPanel /> : null}
      {owner && tab === "tech" ? <TechTeamPanel /> : null}
      {owner && tab === "api" ? <ApiManagementPanel /> : null}

      {!owner || tab === "monitor" ? (
        current ? (
          <form
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]"
            onSubmit={(event) => {
              event.preventDefault();
              void adminSaveSettings({ data: current }).then((result) => {
                if (!result.success) toast.error(result.error);
                else {
                  toast.success("Settings saved");
                  void client.invalidateQueries({ queryKey: ["admin-settings"] });
                  setForm(null);
                }
              });
            }}
          >
            <div className="mb-4">
              <h2 className="text-sm font-semibold">Monitoring</h2>
              <p className="mt-0.5 text-[13px] text-slate-500">These values apply to signed-in users across ERP and CRM.</p>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {MONITOR_FIELDS.map((field) => (
                <label key={field.key} className="rounded-lg border border-slate-100 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/5">
                  <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">{field.label}</span>
                  <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{field.hint}</span>
                  <input
                    type="number"
                    value={current[field.key]}
                    onChange={(event) => setForm({ ...current, [field.key]: Number(event.target.value) })}
                    className="mt-2 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
              ))}
            </div>
            <button type="submit" className="mt-4 h-9 rounded-lg bg-[#009bff] px-4 text-sm font-medium text-white">
              Save monitoring
            </button>
          </form>
        ) : (
          <p className="text-sm text-slate-500">Loading settings…</p>
        )
      ) : null}
    </div>
  );
}
