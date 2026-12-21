import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  adminDeleteTechDeskUser,
  adminSaveTechDeskAutomation,
  adminSaveTechDeskUser,
  adminTechDeskAutomation,
  adminTechDeskUsers,
} from "@/server/api/command-center";
import type { User } from "@/types";

type Draft = {
  id?: string;
  name: string;
  email: string;
  workEmail: string;
  phone: string;
  active: boolean;
  password: string;
};

const EMPTY: Draft = {
  name: "",
  email: "",
  workEmail: "",
  phone: "",
  active: true,
  password: "",
};

export function TechTeamPanel() {
  const client = useQueryClient();
  const usersQuery = useQuery({ queryKey: ["admin-tech-desk-users"], queryFn: () => adminTechDeskUsers() });
  const automationQuery = useQuery({
    queryKey: ["admin-tech-desk-automation"],
    queryFn: () => adminTechDeskAutomation(),
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const rows = usersQuery.data?.success ? usersQuery.data.data : [];
  const automation = automationQuery.data?.success ? automationQuery.data.data : null;
  const [extraEmails, setExtraEmails] = useState<string | null>(null);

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

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] text-slate-500">
          Create a tech profile with a direct login. They sign in at the normal login page and open Tech Support only.
        </p>
        <Button size="sm" className="h-8 shrink-0 text-xs" onClick={() => setDraft({ ...EMPTY })}>
          Add tech profile
        </Button>
      </div>

      {draft ? (
        <form
          className="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-2 dark:border-white/10 dark:bg-[#0E1C33]"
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
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={draft.active}
              onChange={(event) => setDraft({ ...draft, active: event.target.checked })}
            />
            Active login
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
        <p className="text-sm text-slate-500">Loading tech team…</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0E1C33]">
          <table className="w-full min-w-[40rem] text-left text-[13px]">
            <thead className="border-b border-slate-100 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                {["Name", "Phone", "Login email", "Support email", "Status", ""].map((label) => (
                  <th key={label} className="px-3 py-2 font-medium">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                    No tech profiles yet.
                  </td>
                </tr>
              ) : (
                rows.map((user) => (
                  <tr key={user.id} className="border-t border-slate-100 dark:border-white/10">
                    <td className="px-3 py-2 font-medium">{user.name}</td>
                    <td className="px-3 py-2">{user.phone || "—"}</td>
                    <td className="px-3 py-2">{user.email}</td>
                    <td className="px-3 py-2">{user.workEmail || user.email}</td>
                    <td className="px-3 py-2">{user.active ? "Active" : "Inactive"}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        className="mr-2 text-xs text-blue-600"
                        onClick={() =>
                          setDraft({
                            id: user.id,
                            name: user.name,
                            email: user.email,
                            workEmail: user.workEmail ?? "",
                            phone: user.phone ?? "",
                            active: user.active,
                            password: "",
                          })
                        }
                      >
                        Edit
                      </button>
                      <button type="button" className="text-xs text-rose-600" onClick={() => void remove(user)}>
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
              <label key={key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={automation[key]}
                  onChange={(event) => void saveAutomation({ [key]: event.target.checked })}
                />
                {label}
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
      <Input type={type} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
