import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { LifeBuoy, Plus, Search, Shield, UserRound } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { personInitials } from "@/components/crm/tickets/crm-tickets-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import {
  adminDeleteTechDeskUser,
  adminSaveTechDeskAutomation,
  adminSaveTechDeskUser,
  adminTechDeskAutomation,
  adminTechDeskUsers,
} from "@/server/api/command-center";
import type { User } from "@/types";

type TechRole = "executive" | "admin";

type Draft = {
  id?: string;
  name: string;
  email: string;
  workEmail: string;
  phone: string;
  active: boolean;
  techAdmin: boolean;
  password: string;
};

const EMPTY: Draft = {
  name: "",
  email: "",
  workEmail: "",
  phone: "",
  active: true,
  techAdmin: false,
  password: "",
};

const ROLE_OPTIONS: { id: TechRole; label: string; hint: string }[] = [
  { id: "executive", label: "Tech executive", hint: "Sees tickets assigned to them" },
  { id: "admin", label: "Tech admin", hint: "Sees every Support Desk ticket" },
];

export function TechTeamPanel() {
  const client = useQueryClient();
  const usersQuery = useQuery({ queryKey: ["admin-tech-desk-users"], queryFn: () => adminTechDeskUsers() });
  const automationQuery = useQuery({
    queryKey: ["admin-tech-desk-automation"],
    queryFn: () => adminTechDeskAutomation(),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState("");
  const rows = usersQuery.data?.success ? usersQuery.data.data : [];
  const automation = automationQuery.data?.success ? automationQuery.data.data : null;
  const [extraEmails, setExtraEmails] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      total: rows.length,
      admins: rows.filter((user) => user.techAdmin).length,
      executives: rows.filter((user) => !user.techAdmin).length,
      active: rows.filter((user) => user.active).length,
    }),
    [rows],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((user) =>
      [user.name, user.email, user.workEmail, user.phone, user.techAdmin ? "tech admin" : "tech executive"]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
  }, [query, rows]);

  async function save() {
    if (!draft) return;
    const result = await adminSaveTechDeskUser({
      data: {
        id: draft.id,
        name: draft.name,
        email: draft.email,
        workEmail: draft.workEmail,
        phone: draft.phone || undefined,
        active: draft.active,
        techAdmin: draft.techAdmin,
        password: draft.password || undefined,
      },
    });
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success(draft.id ? "Tech profile updated" : "Tech login created");
    setDraft(null);
    await client.invalidateQueries({ queryKey: ["admin-tech-desk-users"] });
  }

  async function remove(user: User) {
    if (!window.confirm(`Delete ${user.name}? Their Tech Support login will stop working.`)) return;
    const result = await adminDeleteTechDeskUser({ data: { id: user.id } });
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success("Tech profile deleted");
    await client.invalidateQueries({ queryKey: ["admin-tech-desk-users"] });
  }

  async function saveAutomation(patch: Partial<NonNullable<typeof automation>>) {
    if (!automation) return;
    const next = {
      ...automation,
      ...patch,
      extraEmails:
        extraEmails == null
          ? automation.extraEmails
          : extraEmails
              .split(/[,\n]/)
              .map((value) => value.trim())
              .filter(Boolean),
    };
    const result = await adminSaveTechDeskAutomation({ data: next });
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    toast.success("Ticket automation saved");
    setExtraEmails(null);
    await client.invalidateQueries({ queryKey: ["admin-tech-desk-automation"] });
  }

  function openEdit(user: User) {
    setDraft({
      id: user.id,
      name: user.name,
      email: user.email,
      workEmail: user.workEmail ?? "",
      phone: user.phone ?? "",
      active: user.active,
      techAdmin: Boolean(user.techAdmin),
      password: "",
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={LifeBuoy} label="Profiles" value={counts.total} hint="Tech Support logins" />
        <StatCard icon={Shield} label="Tech admins" value={counts.admins} hint="See every ticket" />
        <StatCard icon={UserRound} label="Executives" value={counts.executives} hint="See assigned tickets" />
        <StatCard icon={LifeBuoy} label="Active" value={counts.active} hint="Can sign in now" />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0E1C33]">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-white/10">
          <div>
            <h2 className="text-sm font-semibold">Tech team</h2>
            <p className="mt-0.5 max-w-2xl text-[13px] text-slate-500">
              Create a direct login. Executives open Tech Support and see assigned tickets. Tech admins
              see the full Support Desk.
            </p>
          </div>
          <Button size="sm" className="h-8 shrink-0 gap-1 text-xs" onClick={() => setDraft({ ...EMPTY })}>
            <Plus className="h-3.5 w-3.5" />
            Add tech profile
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-3">
          <label className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, email, phone, or role"
              className="h-9 pl-8 text-sm"
            />
          </label>
          <span className="text-xs text-slate-500">
            {visible.length} of {rows.length}
          </span>
        </div>

        {draft ? (
          <form
            className="mx-4 mb-3 grid gap-3 rounded-xl border border-[#009bff]/20 bg-[#009bff]/[0.04] p-3 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <Field label="Name" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} />
            <Field label="Phone number" value={draft.phone} onChange={(phone) => setDraft({ ...draft, phone })} />
            <Field label="Login email" value={draft.email} onChange={(email) => setDraft({ ...draft, email })} />
            <Field
              label="Support email"
              value={draft.workEmail}
              onChange={(workEmail) => setDraft({ ...draft, workEmail })}
            />
            <Field
              label={draft.id ? "New password (optional)" : "Password"}
              value={draft.password}
              type="password"
              onChange={(password) => setDraft({ ...draft, password })}
            />
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-xs text-slate-500">Role</span>
              <div className="grid gap-2 sm:grid-cols-2">
                {ROLE_OPTIONS.map((option) => {
                  const selected = draft.techAdmin === (option.id === "admin");
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setDraft({ ...draft, techAdmin: option.id === "admin" })}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-left transition-colors",
                        selected
                          ? "border-[#009bff]/40 bg-white shadow-sm ring-1 ring-[#009bff]/20 dark:bg-[#0E1C33]"
                          : "border-slate-200 bg-white/80 hover:border-[#009bff]/30 dark:border-white/10 dark:bg-white/5",
                      )}
                    >
                      <span className="block text-sm font-semibold">{option.label}</span>
                      <span className="mt-0.5 block text-[11px] text-slate-500">{option.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm sm:col-span-2 dark:border-white/10 dark:bg-[#0E1C33]">
              <span>
                <span className="block font-medium">Active login</span>
                <span className="block text-[11px] text-slate-500">Inactive profiles cannot sign in.</span>
              </span>
              <Switch
                checked={draft.active}
                onCheckedChange={(active) => setDraft({ ...draft, active })}
                size="sm"
              />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <Button type="submit" size="sm" className="h-8 text-xs">
                Save profile
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setDraft(null)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : null}

        {usersQuery.isLoading ? (
          <p className="px-4 pb-4 text-sm text-slate-500">Loading tech team…</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-left text-[13px]">
              <thead className="border-y border-slate-100 bg-slate-50/80 text-[11px] uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-white/5">
                <tr>
                  {["Name", "Role", "Phone", "Login email", "Support email", "Status", ""].map((label) => (
                    <th key={label || "actions"} className="px-4 py-2 font-medium">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                      {rows.length === 0 ? "No tech profiles yet." : "No profiles match this search."}
                    </td>
                  </tr>
                ) : (
                  visible.map((user) => (
                    <tr key={user.id} className="border-t border-slate-100 dark:border-white/10">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#009bff]/10 text-[11px] font-semibold text-[#0077c2]">
                            {personInitials(user.name)}
                          </span>
                          <span className="font-medium">{user.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            user.techAdmin
                              ? "bg-[#009bff]/10 text-[#0077c2]"
                              : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
                          )}
                        >
                          {user.techAdmin ? "Tech admin" : "Tech executive"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 tabular-nums text-slate-600 dark:text-slate-300">{user.phone || "—"}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{user.email}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{user.workEmail || user.email}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold",
                            user.active
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
                              : "bg-slate-100 text-slate-500 dark:bg-white/10",
                          )}
                        >
                          {user.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          className="mr-3 text-xs font-medium text-[#009bff]"
                          onClick={() => openEdit(user)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="text-xs font-medium text-rose-600"
                          onClick={() => void remove(user)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
        <h2 className="text-sm font-semibold">Ticket email automation</h2>
        <p className="mt-1 text-[13px] text-slate-500">
          Emails go to each active tech profile’s support email, or the login email when support email is blank.
          Assignment mail and WhatsApp rules live on the{" "}
          <Link to="/admin/automation" className="font-medium text-[#009bff] hover:underline">
            Automation
          </Link>{" "}
          page.
        </p>
        {automation ? (
          <div className="mt-3 grid gap-2">
            {(
              [
                ["emailOnCreate", "Email the tech team when a support ticket is created"],
                ["emailOnAssign", "Email the assignee when a ticket is assigned"],
                ["emailOnUpdate", "Email the assignee when a ticket is updated"],
                ["emailOnClose", "Email the assignee when a ticket is resolved or closed"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-sm dark:border-white/10 dark:bg-white/5"
              >
                <span>{label}</span>
                <Switch
                  checked={automation[key]}
                  onCheckedChange={(checked) => void saveAutomation({ [key]: checked })}
                  size="sm"
                />
              </label>
            ))}
            <label className="text-xs">
              <span className="mb-1 block text-slate-500">Extra notification emails</span>
              <Input
                value={extraEmails ?? automation.extraEmails.join(", ")}
                onChange={(event) => setExtraEmails(event.target.value)}
                placeholder="tech@buildesk.com, oncall@buildesk.com"
              />
            </label>
            <Button
              type="button"
              size="sm"
              className="h-8 w-fit text-xs"
              onClick={() => void saveAutomation({})}
            >
              Save extra emails
            </Button>
          </div>
        ) : (
          <p className="mt-3 text-sm text-slate-500">Loading automation…</p>
        )}
      </div>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: typeof LifeBuoy;
  label: string;
  value: number;
  hint: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-3 dark:border-white/10 dark:bg-[#0E1C33]">
      <div className="flex items-center gap-2 text-slate-500">
        <Icon className="h-3.5 w-3.5" />
        <span className="text-[11px] font-medium uppercase tracking-wide">{label}</span>
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</div>
      <div className="text-[11px] text-slate-500">{hint}</div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <label className="text-xs">
      <span className="mb-1 block text-slate-500">{label}</span>
      <Input type={type} value={value} onChange={(event) => onChange(event.target.value)} className="h-9 text-sm" />
    </label>
  );
}
