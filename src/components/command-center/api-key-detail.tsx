import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  adminAnalystApiKey,
  adminDeleteAnalystApiKey,
  adminRotateAnalystApiKey,
  adminUpdateAnalystApiKey,
} from "@/server/api/command-center";
import type { AnalystApiScope } from "@/lib/analyst-api";

const ENDPOINTS = [
  { path: "/api/v1/payments", label: "Both products allowed by this key" },
  { path: "/api/v1/payments/crm", label: "CRM payments tab rows and summary" },
  { path: "/api/v1/payments/crm/{accountId}", label: "One CRM account, installments, and payments" },
  { path: "/api/v1/payments/erp", label: "ERP payments tab rows and summary" },
  { path: "/api/v1/payments/erp/companies/{companyId}", label: "One ERP company ledger" },
  { path: "/api/v1/payments/erp/projects/{projectId}", label: "One ERP project ledger" },
];

export function ApiKeyDetailPage({ keyId }: { keyId: string }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-analyst-api-key", keyId],
    queryFn: () => adminAnalystApiKey({ data: { id: keyId } }),
  });
  const data = query.data?.success ? query.data.data : null;
  const [secret, setSecret] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [analystName, setAnalystName] = useState("");
  const [analystEmail, setAnalystEmail] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [scopes, setScopes] = useState<AnalystApiScope[]>([]);

  useEffect(() => {
    if (!data) return;
    setName(data.key.name);
    setAnalystName(data.key.analystName);
    setAnalystEmail(data.key.analystEmail);
    setExpiresAt(data.key.expiresAt?.slice(0, 10) ?? "");
    setScopes(data.key.scopes);
  }, [data]);

  async function refresh() {
    await client.invalidateQueries({ queryKey: ["admin-analyst-api-key", keyId] });
    await client.invalidateQueries({ queryKey: ["admin-analyst-api-keys"] });
  }

  if (query.isLoading) return <p className="text-sm text-slate-500">Loading API key…</p>;
  if (!data) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-500">This API key was not found.</p>
        <Link to="/admin/settings" className="text-sm text-[#009bff]">
          Back to settings
        </Link>
      </div>
    );
  }

  const key = data.key;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const sample = `curl -H "Authorization: Bearer YOUR_API_KEY" ${origin}/api/v1/payments/crm`;

  return (
    <div className="space-y-3 pb-4">
      <Link to="/admin/settings" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-3.5 w-3.5" />
        Admin settings
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-semibold leading-none tracking-tight">{key.name}</h1>
          <p className="mt-1.5 text-[13px] text-slate-500">
            {key.analystName} · {key.analystEmail} · {key.keyPrefix}…
          </p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${key.active ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"}`}>
          {key.active ? "Active" : "Revoked"}
        </span>
      </div>

      {secret ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div className="text-sm font-semibold">New key — copy it now</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="rounded-md bg-white px-2 py-1 text-xs">{secret}</code>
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
          </div>
        </div>
      ) : null}

      <div className="grid gap-3 lg:grid-cols-[1.2fr_0.8fr]">
        <form
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]"
          onSubmit={(event) => {
            event.preventDefault();
            void adminUpdateAnalystApiKey({
              data: {
                id: key.id,
                name,
                analystName,
                analystEmail,
                scopes,
                expiresAt: expiresAt || null,
              },
            }).then(async (result) => {
              if (!result.success) toast.error(result.error);
              else {
                toast.success("API key updated");
                await refresh();
              }
            });
          }}
        >
          <h2 className="text-sm font-semibold">Key details</h2>
          <label className="block text-xs">
            <span className="mb-1 block text-slate-500">Key name</span>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block text-slate-500">Analyst name</span>
            <Input value={analystName} onChange={(event) => setAnalystName(event.target.value)} />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block text-slate-500">Analyst email</span>
            <Input value={analystEmail} onChange={(event) => setAnalystEmail(event.target.value)} />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block text-slate-500">Expires on</span>
            <Input type="date" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
          </label>
          <div className="flex flex-wrap gap-3 text-sm">
            {(
              [
                ["crm_payments", "CRM payments"],
                ["erp_payments", "ERP payments"],
              ] as const
            ).map(([id, label]) => (
              <label key={id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={scopes.includes(id)}
                  onChange={(event) =>
                    setScopes(event.target.checked ? [...scopes, id] : scopes.filter((scope) => scope !== id))
                  }
                />
                {label}
              </label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" className="h-8 text-xs">
              Save changes
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => {
                void adminUpdateAnalystApiKey({ data: { id: key.id, active: !key.active } }).then(async (result) => {
                  if (!result.success) toast.error(result.error);
                  else {
                    toast.success(key.active ? "API key revoked" : "API key restored");
                    await refresh();
                  }
                });
              }}
            >
              {key.active ? "Revoke" : "Restore"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => {
                if (!window.confirm("Rotate this key? The current secret will stop working.")) return;
                void adminRotateAnalystApiKey({ data: { id: key.id } }).then(async (result) => {
                  if (!result.success) toast.error(result.error);
                  else {
                    setSecret(result.data.secret);
                    toast.success("API key rotated");
                    await refresh();
                  }
                });
              }}
            >
              Rotate key
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs text-rose-600"
              onClick={() => {
                if (!window.confirm("Delete this API key? The analyst will lose access.")) return;
                void adminDeleteAnalystApiKey({ data: { id: key.id } }).then(async (result) => {
                  if (!result.success) toast.error(result.error);
                  else {
                    toast.success("API key deleted");
                    await client.invalidateQueries({ queryKey: ["admin-analyst-api-keys"] });
                    void navigate({ to: "/admin/settings" });
                  }
                });
              }}
            >
              Delete
            </Button>
          </div>
        </form>

        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">How to call it</h2>
            <p className="mt-1 text-[13px] text-slate-500">Read only. Limit is 60 requests per minute.</p>
            <code className="mt-2 block overflow-x-auto rounded-lg bg-slate-50 p-2 text-[11px] dark:bg-slate-950">{sample}</code>
            <Button
              size="sm"
              variant="outline"
              className="mt-2 h-8 gap-1 text-xs"
              onClick={() => {
                void navigator.clipboard.writeText(sample);
                toast.success("Example copied");
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              Copy example
            </Button>
            <ul className="mt-3 space-y-2">
              {ENDPOINTS.map((endpoint) => (
                <li key={endpoint.path}>
                  <div className="font-mono text-[11px]">{endpoint.path}</div>
                  <div className="text-[11px] text-slate-500">{endpoint.label}</div>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Recent requests</h2>
            {data.usage.length === 0 ? (
              <p className="mt-2 text-[13px] text-slate-500">No requests yet.</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {data.usage.map((row) => (
                  <li key={row.id} className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="truncate font-mono">{row.path}</span>
                    <span className="shrink-0 text-slate-500">
                      {row.status} · {new Date(row.createdAt).toLocaleString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
