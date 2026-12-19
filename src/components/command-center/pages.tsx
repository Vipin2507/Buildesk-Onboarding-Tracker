import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckCircle2, Circle } from "lucide-react";
import { toast } from "sonner";

import { OverviewBoard } from "@/components/command-center/overview-board";
import { TechTeamPanel } from "@/components/command-center/tech-team-panel";
import { UserAdminPanel } from "@/components/command-center/user-admin-panel";
import { downloadCsv, useAdminFilters } from "@/components/command-center/filters";
import { EmployeesPage, EmployeeProfilePage } from "@/components/command-center/employee-intelligence";
import { useAuthStore } from "@/stores";
import {
  adminAudit,
  adminCrm,
  adminErp,
  adminEvents,
  adminHealth,
  adminReviewSecurity,
  adminSaveSettings,
  adminSecurity,
  adminSessions,
  adminSettings,
  adminWork,
} from "@/server/api/command-center";

export { EmployeesPage, EmployeeProfilePage };
export { ActivityPage } from "@/components/command-center/live-activity";
export { AttendancePage } from "@/components/command-center/attendance-sessions";

function useRange() {
  const filters = useAdminFilters();
  return { from: filters.from, to: filters.to, app: filters.app };
}

function unwrap<T>(
  result: { success: boolean; data?: T; error?: string } | undefined,
  fallback: T,
): T {
  if (!result) return fallback;
  if (!result.success) return fallback;
  return result.data as T;
}

export function OverviewPage() {
  return <OverviewBoard />;
}

function HealthRow({ label, value, ok }: { label: string; value: string; ok: boolean }) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="inline-flex items-center gap-2">
        {ok ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
        ) : (
          <Circle className="h-3.5 w-3.5 text-slate-400" />
        )}
        {label}
      </span>
      <span className="font-medium tabular-nums">{value}</span>
    </li>
  );
}

export function WorkPage() {
  const range = useRange();
  const query = useQuery({
    queryKey: ["admin-work", range],
    queryFn: () => adminWork({ data: range }),
  });
  const data = query.data?.success ? query.data.data : null;
  return (
    <Section title="Work and productivity" note={data?.note ?? "Loading task records…"}>
      {data ? (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Assigned" value={data.assigned} />
          <Stat label="Completed in range" value={data.completedInRange} />
          <Stat label="Pending" value={data.pending} />
          <Stat label="Overdue" value={data.overdue} />
          <Stat label="ERP tasks" value={data.byScope.erp} />
          <Stat label="CRM tasks" value={data.byScope.crm} />
        </div>
      ) : null}
    </Section>
  );
}

export function ErpPage() {
  const range = useRange();
  const query = useQuery({
    queryKey: ["admin-erp", range],
    queryFn: () => adminErp({ data: range }),
  });
  const data = query.data?.success ? query.data.data : null;
  return (
    <Section title="ERP monitoring" note={data?.note ?? ""}>
      {data ? (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <Stat label="Companies" value={data.companies} />
            <Stat label="Created in range" value={data.companiesCreated} />
            <Stat label="Payments recorded" value={data.paymentsRecorded} />
            <Stat label="Tickets" value={data.tickets} />
            <Stat label="Tickets resolved" value={data.ticketsResolved} />
            <Stat label="Tasks completed" value={data.tasksCompleted} />
          </div>
          <h3 className="mb-2 text-sm font-semibold">ERP activity log</h3>
          <Table
            columns={["When", "Who", "What"]}
            rows={data.activityLog.map((row) => [
              new Date(row.createdAt).toLocaleString(),
              row.who,
              row.what,
            ])}
          />
        </>
      ) : (
        <p className="text-sm text-slate-500">Loading ERP records…</p>
      )}
    </Section>
  );
}

export function CrmPage() {
  const range = useRange();
  const query = useQuery({
    queryKey: ["admin-crm", range],
    queryFn: () => adminCrm({ data: range }),
  });
  const data = query.data?.success ? query.data.data : null;
  return (
    <Section title="CRM monitoring" note={data?.note ?? ""}>
      {data ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Accounts" value={data.accounts} />
          <Stat label="Created in range" value={data.accountsCreated} />
          <Stat label="Tasks pending" value={data.tasksPending} />
          <Stat label="Tasks completed" value={data.tasksCompleted} />
          <Stat label="Payments recorded" value={data.paymentsRecorded} />
        </div>
      ) : (
        <p className="text-sm text-slate-500">Loading CRM records…</p>
      )}
    </Section>
  );
}

export function SecurityPage() {
  const range = useRange();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["admin-security", range],
    queryFn: () => adminSecurity({ data: range }),
  });
  const rows = query.data?.success ? query.data.data : [];
  return (
    <Section
      title="Security center"
      note="Failed logins, a new browser, and a second open session are the rules in place. Alerts are never used to block someone automatically."
    >
      <Table
        columns={["When", "Type", "Severity", "Who", "Status", ""]}
        rows={rows.map((row) => [
          new Date(row.createdAt).toLocaleString(),
          row.eventType,
          row.severity,
          row.employeeName || "Unknown account",
          row.investigationStatus,
          row.investigationStatus === "resolved" ? (
            "—"
          ) : (
            <button
              key={row.id}
              type="button"
              className="text-blue-600"
              onClick={() => {
                void adminReviewSecurity({ data: { id: row.id, status: "resolved" } }).then(() => {
                  toast.success("Marked reviewed");
                  void client.invalidateQueries({ queryKey: ["admin-security"] });
                });
              }}
            >
              Mark resolved
            </button>
          ),
        ])}
      />
    </Section>
  );
}

export function ReportsPage() {
  const range = useRange();
  const sessions = useQuery({
    queryKey: ["admin-sessions", range, ""],
    queryFn: () => adminSessions({ data: { ...range, q: "" } }),
  });
  const events = useQuery({
    queryKey: ["admin-events-report", range],
    queryFn: () => adminEvents({ data: { ...range, limit: 200 } }),
  });
  return (
    <Section
      title="Reports"
      note="Exports use the rows already loaded for this date range. PDF is not generated."
    >
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white"
          onClick={() =>
            sessions.data?.success &&
            downloadCsv(
              "login-report.csv",
              sessions.data.data.map((row) => ({
                name: row.name,
                login: row.session.loginAt,
                logout: row.session.logoutAt ?? "",
                application: row.session.application,
                status: row.session.status,
              })),
            )
          }
        >
          Login report CSV
        </button>
        <button
          type="button"
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white"
          onClick={() =>
            events.data?.success &&
            downloadCsv(
              "activity-report.csv",
              events.data.data.rows.map((row) => ({
                when: row.createdAt,
                who: row.employeeName,
                action: row.action,
                application: row.application,
                module: row.module,
              })),
            )
          }
        >
          Activity report CSV
        </button>
      </div>
    </Section>
  );
}

export function HealthPage() {
  const query = useQuery({
    queryKey: ["admin-health"],
    queryFn: () => adminHealth(),
    refetchInterval: 20_000,
  });
  const data = query.data?.success ? query.data.data : null;
  return (
    <Section title="System health" note={data?.note ?? "Checking the database…"}>
      {data ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Database" value={data.database.ok ? "Up" : "Down"} />
          <Stat label="Query latency" value={`${data.database.latencyMs} ms`} />
          <Stat
            label="Process uptime"
            value={`${Math.round(data.processUptimeSeconds / 60)} min`}
          />
          <Stat label="Process memory" value={`${data.processMemoryMb} MB`} />
          <Stat label="CPU" value="Unavailable" />
          <Stat label="Background jobs" value="Unavailable" />
        </div>
      ) : null}
    </Section>
  );
}

export function AuditPage() {
  const range = useRange();
  const query = useQuery({
    queryKey: ["admin-audit", range],
    queryFn: () => adminAudit({ data: range }),
  });
  const rows = unwrap(query.data, []);
  return (
    <Section
      title="Audit log"
      note="These rows are written when an admin changes settings, ends a session, or resolves a security event. There is no edit or delete action."
    >
      <Table
        columns={["When", "Admin", "Action", "Resource"]}
        rows={rows.map((row) => [
          new Date(row.createdAt).toLocaleString(),
          row.adminName,
          row.action,
          `${row.resourceType} ${row.resourceId ?? ""}`,
        ])}
      />
    </Section>
  );
}

export function SettingsPage() {
  const owner = useAuthStore((s) => Boolean(s.user?.platformOwner));
  const [tab, setTab] = useState<"monitor" | "users" | "tech">("monitor");
  const query = useQuery({ queryKey: ["admin-settings"], queryFn: () => adminSettings() });
  const client = useQueryClient();
  const config = query.data?.success ? query.data.data : null;
  const [form, setForm] = useState<null | typeof config>(null);
  const current = form ?? config;
  return (
    <Section
      title="Admin settings"
      note="Only the platform owner can open Command Center. Tech team logins open Tech Support only."
    >
      {owner ? (
        <div className="flex w-fit rounded-full border bg-white p-0.5 dark:bg-[#0E1C33]">
          {(
            [
              { id: "monitor", label: "Monitoring" },
              { id: "users", label: "Users" },
              { id: "tech", label: "Tech team" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`h-7 rounded-full px-3 text-xs font-medium ${
                tab === item.id ? "bg-[#009bff] text-white" : "text-slate-500"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
      {owner && tab === "users" ? <UserAdminPanel /> : null}
      {owner && tab === "tech" ? <TechTeamPanel /> : null}
      {!owner || tab === "monitor" ? (
      current ? (
        <form
          className="grid max-w-lg gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0E1C33]"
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
          <Field
            label="Heartbeat seconds"
            value={current.heartbeatSeconds}
            onChange={(value) => setForm({ ...current, heartbeatSeconds: value })}
          />
          <Field
            label="Online window (minutes)"
            value={current.onlineMinutes}
            onChange={(value) => setForm({ ...current, onlineMinutes: value })}
          />
          <Field
            label="Idle after (minutes without a page view)"
            value={current.idleMinutes}
            onChange={(value) => setForm({ ...current, idleMinutes: value })}
          />
          <Field
            label="Failed logins before a high alert"
            value={current.failedLoginThreshold}
            onChange={(value) => setForm({ ...current, failedLoginThreshold: value })}
          />
          <Field
            label="Retention note (days, stored only)"
            value={current.retentionDays}
            onChange={(value) => setForm({ ...current, retentionDays: value })}
          />
          <button
            type="submit"
            className="w-fit rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white"
          >
            Save
          </button>
        </form>
      ) : (
        <p className="text-sm text-slate-500">Loading settings…</p>
      )
      ) : null}
    </Section>
  );
}

function Field({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="text-sm">
      <span className="mb-1 block text-slate-500">{label}</span>
      <input
        type="number"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="w-full rounded-lg border border-slate-200 px-3 py-1.5 dark:border-slate-700 dark:bg-slate-950"
      />
    </label>
  );
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-[26px] font-semibold leading-none tracking-tight">{title}</h1>
        {note ? <p className="mt-1 max-w-3xl text-[13px] text-slate-500">{note}</p> : null}
      </div>
      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-white/10 dark:bg-[#0E1C33]">
      <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-xl font-semibold leading-none tabular-nums">{value}</div>
    </div>
  );
}

function Table({ columns, rows }: { columns: string[]; rows: React.ReactNode[][] }) {
  if (!rows.length) return <p className="rounded-lg border border-dashed border-slate-200 px-3 py-8 text-center text-[13px] text-slate-500">Nothing in this range.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0E1C33]">
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
            {columns.map((column) => (
              <th key={column} className="px-2 py-2 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr
              key={index}
              className="border-b border-slate-100 hover:bg-slate-50 dark:border-white/5 dark:hover:bg-white/5"
            >
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-2 py-2 align-top">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
