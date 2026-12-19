import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { adminAnalystApiKeys, adminCreateAnalystApiKey } from "@/server/api/command-center";
import type { AnalystApiScope } from "@/lib/analyst-api";

const SCOPES: { id: AnalystApiScope; label: string }[] = [
  { id: "crm_payments", label: "CRM payments" },
  { id: "erp_payments", label: "ERP payments" },
];

export function ApiManagementPanel() {
  const client = useQueryClient();
  const query = useQuery({ queryKey: ["admin-analyst-api-keys"], queryFn: () => adminAnalystApiKeys() });
  const rows = query.data?.success ? query.data.data : [];
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    analystName: "",
    analystEmail: "",
    expiresAt: "",
    scopes: ["crm_payments", "erp_payments"] as AnalystApiScope[],
  });

  async function create() {
    const result = await adminCreateAnalystApiKey({
      data: {
        name: form.name,
        analystName: form.analystName,
        analystEmail: form.analystEmail,
        scopes: form.scopes,
        expiresAt: form.expiresAt || undefined,
      },
    });
    if (!result.success) {
      toast.error(result.error);
      return;
    }
    setSecret(result.data.secret);
    setOpen(false);
    setForm({
      name: "",
      analystName: "",
      analystEmail: "",
      expiresAt: "",
      scopes: ["crm_payments", "erp_payments"],
    });
    toast.success("API key created");
    await client.invalidateQueries({ queryKey: ["admin-analyst-api-keys"] });
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Payment API keys</h2>
            <p className="mt-1 max-w-2xl text-[13px] text-slate-500">
              Give a data analyst a read-only key for the CRM and ERP payments tabs. The secret is shown once.
            </p>
          </div>
          <Button size="sm" className="h-8 text-xs" onClick={() => setOpen(true)}>
            Create API key
          </Button>
        </div>
        <div className="mt-3 grid gap-2 md:grid-cols-2">
          <EndpointHint path="/api/v1/payments/crm" label="CRM payments list" />
          <EndpointHint path="/api/v1/payments/erp" label="ERP payments list" />
        </div>
      </div>

      {secret ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
          <div className="text-sm font-semibold">Copy this key now</div>
          <p className="mt-1 text-[13px] text-slate-600 dark:text-slate-300">It will not be shown again. Share it only with the analyst.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-md bg-white px-2 py-1 text-xs dark:bg-slate-950">{secret}</code>
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-xs"
              onClick={() => {
                void navigator.clipboard.writeText(secret);
                toast.success("API key copied");
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy
            </Button>
            <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setSecret(null)}>
              Hide
            </Button>
          </div>
        </div>
      ) : null}

      {open ? (
        <form
          className="grid gap-2 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 dark:border-white/10 dark:bg-[#0E1C33]"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <Field label="Key name" value={form.name} onChange={(name) => setForm({ ...form, name })} />
          <Field label="Analyst name" value={form.analystName} onChange={(analystName) => setForm({ ...form, analystName })} />
          <Field label="Analyst email" value={form.analystEmail} onChange={(analystEmail) => setForm({ ...form, analystEmail })} />
          <Field label="Expires on (optional)" type="date" value={form.expiresAt} onChange={(expiresAt) => setForm({ ...form, expiresAt })} />
          <div className="sm:col-span-2">
            <div className="mb-1 text-xs text-slate-500">Access</div>
            <div className="flex flex-wrap gap-3">
              {SCOPES.map((scope) => (
                <label key={scope.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={form.scopes.includes(scope.id)}
                    onChange={(event) =>
                      setForm({
                        ...form,
                        scopes: event.target.checked
                          ? [...form.scopes, scope.id]
                          : form.scopes.filter((item) => item !== scope.id),
                      })
                    }
                  />
                  {scope.label}
                </label>
              ))}
            </div>
          </div>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" size="sm" className="h-8 text-xs">
              Create key
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0E1C33]">
        <table className="w-full min-w-[44rem] text-left text-[13px]">
          <thead className="border-b border-slate-100 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              {["Key", "Analyst", "Access", "Status", "Last used", ""].map((label) => (
                <th key={label} className="px-3 py-2 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                  No API keys yet.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-t border-slate-100 dark:border-white/10">
                  <td className="px-3 py-2">
                    <div className="font-medium">{row.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{row.keyPrefix}…</div>
                  </td>
                  <td className="px-3 py-2">
                    <div>{row.analystName}</div>
                    <div className="text-[11px] text-slate-500">{row.analystEmail}</div>
                  </td>
                  <td className="px-3 py-2">
                    {row.scopes.map((scope) => (scope === "crm_payments" ? "CRM" : "ERP")).join(" · ")}
                  </td>
                  <td className="px-3 py-2">{row.active ? "Active" : "Revoked"}</td>
                  <td className="px-3 py-2 text-slate-500">
                    {row.lastUsedAt ? new Date(row.lastUsedAt).toLocaleString() : "Never"}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Link
                      to="/admin/settings/api/$keyId"
                      params={{ keyId: row.id }}
                      className="text-xs font-medium text-[#009bff]"
                    >
                      Manage
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EndpointHint({ path, label }: { path: string; label: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-white/5">
      <KeyRound className="h-3.5 w-3.5 text-[#009bff]" />
      <div className="min-w-0">
        <div className="text-[11px] text-slate-500">{label}</div>
        <div className="truncate font-mono text-xs">{path}</div>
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
