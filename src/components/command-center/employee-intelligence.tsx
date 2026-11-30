import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  Building2,
  Download,
  RefreshCw,
  Radio,
  Search,
  UserRound,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";

import { downloadCsv, useAdminFilters } from "@/components/command-center/filters";
import { adminEmployee, adminEmployeeIntelligence } from "@/server/api/command-center";

type Presence = "all" | "online" | "offline" | "active" | "idle";
type AppPick = "all" | "erp" | "crm";
type SortKey = "name" | "activity" | "login" | "session";
type Person = {
  id: string;
  name: string;
  email: string;
  role: string;
  jobTitle: string | null;
  department: string | null;
  productScope: string;
  applications: Array<"erp" | "crm">;
  status: "active" | "idle" | "offline";
  loginAt: string | null;
  lastLoginAt: string | null;
  lastLogoutAt: string | null;
  lastHeartbeatAt: string | null;
  lastActiveAt: string | null;
  currentSessionMs: number | null;
  module: string | null;
};

const PAGE_SIZE = 12;

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "•";
}

function when(value: string | null | undefined) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return date.toLocaleString();
}

function duration(ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return "Not recorded";
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

export function EmployeesPage() {
  const shell = useAdminFilters();
  const [q, setQ] = useState("");
  const [presence, setPresence] = useState<Presence>("all");
  const [app, setApp] = useState<AppPick>("all");
  const [department, setDepartment] = useState("all");
  const [designation, setDesignation] = useState("all");
  const [role, setRole] = useState("all");
  const [sort, setSort] = useState<SortKey>("activity");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<"profile" | "activity" | "sessions">("profile");

  const query = useQuery({
    queryKey: ["employee-intelligence", shell.from, shell.to, shell.app],
    queryFn: () =>
      adminEmployeeIntelligence({ data: { from: shell.from, to: shell.to, app: shell.app } }),
    refetchInterval: 60_000,
  });
  const board = query.data?.success ? query.data.data : null;
  const people = board?.people ?? [];
  const loadError =
    query.data && !query.data.success
      ? query.data.error
      : query.isError
        ? "Employee intelligence could not be loaded."
        : null;

  const departments = useMemo(
    () => [...new Set(people.map((person) => person.department).filter(Boolean))].sort() as string[],
    [people],
  );
  const designations = useMemo(
    () => [...new Set(people.map((person) => person.jobTitle).filter(Boolean))].sort() as string[],
    [people],
  );
  const roles = useMemo(
    () => [...new Set(people.map((person) => person.role).filter(Boolean))].sort(),
    [people],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return people
      .filter((person) => {
        if (presence === "online") return person.status !== "offline";
        if (presence === "offline") return person.status === "offline";
        if (presence === "active") return person.status === "active";
        if (presence === "idle") return person.status === "idle";
        return true;
      })
      .filter((person) => (app === "all" ? true : person.applications.includes(app)))
      .filter((person) => (department === "all" ? true : person.department === department))
      .filter((person) => (designation === "all" ? true : person.jobTitle === designation))
      .filter((person) => (role === "all" ? true : person.role === role))
      .filter((person) => {
        if (!needle) return true;
        return (
          person.name.toLowerCase().includes(needle) ||
          person.email.toLowerCase().includes(needle) ||
          person.id.toLowerCase().includes(needle)
        );
      })
      .sort((a, b) => {
        if (sort === "name") return a.name.localeCompare(b.name);
        if (sort === "login") return (b.lastLoginAt ?? "").localeCompare(a.lastLoginAt ?? "");
        if (sort === "session") return (b.currentSessionMs ?? 0) - (a.currentSessionMs ?? 0);
        return (b.lastActiveAt ?? "").localeCompare(a.lastActiveAt ?? "");
      });
  }, [people, q, presence, app, department, designation, role, sort]);

  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pages - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const counts = {
    total: people.length,
    online: people.filter((person) => person.status !== "offline").length,
    active: people.filter((person) => person.status === "active").length,
    offline: people.filter((person) => person.status === "offline").length,
    erp: people.filter((person) => person.applications.includes("erp")).length,
    crm: people.filter((person) => person.applications.includes("crm")).length,
  };

  function resetPage() {
    setPage(0);
  }

  function clearFilters() {
    setQ("");
    setPresence("all");
    setApp("all");
    setDepartment("all");
    setDesignation("all");
    setRole("all");
    setSort("activity");
    setPage(0);
  }

  const chips: { label: string; clear: () => void }[] = [];
  if (q.trim()) chips.push({ label: `Search “${q.trim()}”`, clear: () => setQ("") });
  if (presence !== "all") {
    const presenceChip =
      presence === "online" ? "Online" : presence === "offline" ? "Offline" : presence === "active" ? "Active" : "Idle";
    chips.push({ label: presenceChip, clear: () => setPresence("all") });
  }
  if (app !== "all") chips.push({ label: app.toUpperCase(), clear: () => setApp("all") });
  if (department !== "all") chips.push({ label: department, clear: () => setDepartment("all") });
  if (designation !== "all") chips.push({ label: designation, clear: () => setDesignation("all") });
  if (role !== "all") chips.push({ label: role, clear: () => setRole("all") });

  function openPerson(id: string, next: "profile" | "activity" | "sessions") {
    setSelected(id);
    setFocus(next);
  }

  function exportRows() {
    if (!filtered.length) {
      toast.error("Nothing to export for the current filters.");
      return;
    }
    downloadCsv(
      "employee-intelligence.csv",
      filtered.map((person) => ({
        name: person.name,
        email: person.email,
        employeeId: person.id,
        department: person.department ?? "",
        designation: person.jobTitle ?? "",
        role: person.role,
        applications: person.applications.join("+"),
        presence: person.status === "offline" ? "offline" : "online",
        activity: person.status,
        lastLogin: person.lastLoginAt ?? "",
        lastActivity: person.lastActiveAt ?? "",
        currentSession: person.currentSessionMs ?? "",
      })),
    );
  }

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-none tracking-tight">Employee Intelligence</h1>
          <p className="mt-1 max-w-xl text-[13px] text-slate-500">
            A unified view of employee activity, application access and operational presence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
            Live
          </span>
          <span className="text-[11px] text-slate-500" title="Times use this browser’s timezone.">
            Synced {board ? when(board.syncedAt) : "Not recorded"}
          </span>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium hover:bg-slate-50 dark:border-white/10 dark:bg-[#0E1C33] dark:hover:bg-white/5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={exportRows}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#009bff] px-2.5 text-xs font-medium text-white hover:bg-blue-600"
          >
            <Download className="h-3.5 w-3.5" />
            Export
          </button>
        </div>
      </header>

      {loadError ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-100">
          <span>{loadError}</span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      ) : null}

      <section className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Total employees" value={counts.total} icon={Users} active={presence === "all" && app === "all"} onClick={clearFilters} hint="Active login accounts in this view." tone="slate" />
        <Kpi label="Currently online" value={counts.online} icon={Wifi} active={presence === "online"} onClick={() => { setPresence("online"); resetPage(); }} hint={board ? `Heartbeat within ${board.config.onlineMinutes} minutes.` : "Valid recent session."} tone="green" />
        <Kpi label="Active now" value={counts.active} icon={Radio} active={presence === "active"} onClick={() => { setPresence("active"); resetPage(); }} hint={board ? `Online, with a page view in the last ${board.config.idleMinutes} minutes.` : "Recent page view."} tone="cyan" />
        <Kpi label="Offline" value={counts.offline} icon={WifiOff} active={presence === "offline"} onClick={() => { setPresence("offline"); resetPage(); }} hint="No valid open session." tone="slate" />
        <Kpi label="ERP accounts" value={counts.erp} icon={Building2} active={app === "erp"} onClick={() => { setApp(app === "erp" ? "all" : "erp"); resetPage(); }} hint="Home app or a recorded ERP session." tone="erp" />
        <Kpi label="CRM accounts" value={counts.crm} icon={UserRound} active={app === "crm"} onClick={() => { setApp(app === "crm" ? "all" : "crm"); resetPage(); }} hint="Home app or a recorded CRM session." tone="crm" />
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0E1C33]">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-2.5 dark:border-white/10">
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={q}
              onChange={(event) => {
                setQ(event.target.value);
                resetPage();
              }}
              placeholder="Search name, email, or employee ID"
              className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2 text-xs dark:border-white/10 dark:bg-[#07111F]"
            />
          </div>
          <FilterSelect
            value={presence}
            onChange={(value) => {
              setPresence(value as Presence);
              resetPage();
            }}
            options={[
              ["all", "All presence"],
              ["online", "Online"],
              ["offline", "Offline"],
              ["active", "Active"],
              ["idle", "Idle"],
            ]}
          />
          <FilterSelect
            value={app}
            onChange={(value) => {
              setApp(value as AppPick);
              resetPage();
            }}
            options={[
              ["all", "All applications"],
              ["erp", "ERP"],
              ["crm", "CRM"],
            ]}
          />
          <FilterSelect
            value={department}
            onChange={(value) => {
              setDepartment(value);
              resetPage();
            }}
            options={[["all", "All departments"], ...departments.map((item) => [item, item] as [string, string])]}
          />
          <FilterSelect
            value={designation}
            onChange={(value) => {
              setDesignation(value);
              resetPage();
            }}
            options={[["all", "All designations"], ...designations.map((item) => [item, item] as [string, string])]}
          />
          <FilterSelect
            value={role}
            onChange={(value) => {
              setRole(value);
              resetPage();
            }}
            options={[["all", "All roles"], ...roles.map((item) => [item, item] as [string, string])]}
          />
          <FilterSelect
            value={sort}
            onChange={(value) => setSort(value as SortKey)}
            options={[
              ["activity", "Sort: last activity"],
              ["name", "Sort: name"],
              ["login", "Sort: last login"],
              ["session", "Sort: session length"],
            ]}
          />
          {chips.length ? (
            <button type="button" onClick={clearFilters} className="text-xs font-medium text-slate-500 hover:text-slate-800">
              Clear all
            </button>
          ) : null}
        </div>
        {chips.length ? (
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 px-2.5 py-2 dark:border-white/10">
            {chips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  chip.clear();
                  resetPage();
                }}
                className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-white/10 dark:text-slate-200"
              >
                {chip.label}
                <X className="h-3 w-3" />
              </button>
            ))}
          </div>
        ) : null}

        {query.isLoading && !board ? (
          <div className="space-y-2 p-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-white/5" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-[13px]">
              <thead className="text-[10px] uppercase tracking-wide text-slate-500">
                <tr>
                  {["Employee", "Organization", "Access", "Presence", "Last activity", ""].map((column) => (
                    <th key={column} className="px-3 py-2 font-medium">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((person) => (
                  <tr key={person.id} className="border-t border-slate-100 hover:bg-slate-50 dark:border-white/5 dark:hover:bg-white/[0.03]">
                    <td className="px-3 py-2">
                      <button type="button" onClick={() => openPerson(person.id, "profile")} className="flex items-center gap-2 text-left">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-100">
                          {initials(person.name)}
                        </span>
                        <span>
                          <span className="block font-medium">{person.name}</span>
                          <span className="block text-[11px] text-slate-500">{person.email}</span>
                          <span className="block font-mono text-[10px] text-slate-400" title={person.id}>
                            {person.id.slice(0, 8)}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      <div>{person.department || "Not recorded"}</div>
                      <div className="text-[11px] text-slate-400">{person.jobTitle || "Not recorded"}</div>
                      <div className="text-[11px] text-slate-400">{person.role}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        {person.applications.map((item) => (
                          <AppBadge key={item} app={item} />
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={person.status} />
                      <div className="mt-1 text-[11px] text-slate-500" title="Current open session. Offline accounts have no valid heartbeat.">
                        {person.status === "offline" ? "Session not open" : duration(person.currentSessionMs)}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-[11px] text-slate-500">
                      <div title="Latest page view, heartbeat activity, or monitoring event.">{when(person.lastActiveAt)}</div>
                      <div className="text-slate-400">Login {when(person.lastLoginAt)}</div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex justify-end gap-2 text-[11px] font-semibold">
                        <button type="button" className="text-[#009bff]" onClick={() => openPerson(person.id, "profile")}>
                          Details
                        </button>
                        <button type="button" className="text-slate-500" onClick={() => openPerson(person.id, "activity")}>
                          Activity
                        </button>
                        <button type="button" className="text-slate-500" onClick={() => openPerson(person.id, "sessions")}>
                          Sessions
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {visible.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-10 text-center text-sm text-slate-500">
                      No employees match these filters.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500 dark:border-white/10">
          <span>
            {filtered.length} of {people.length} employees
            {shell.app !== "all" ? ` · header filter ${shell.app.toUpperCase()}` : ""}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={safePage === 0} onClick={() => setPage((value) => Math.max(0, value - 1))} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40 dark:border-white/10">
              Previous
            </button>
            <span>
              {safePage + 1} / {pages}
            </span>
            <button type="button" disabled={safePage + 1 >= pages} onClick={() => setPage((value) => value + 1)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40 dark:border-white/10">
              Next
            </button>
          </div>
        </div>
      </section>

      {board ? (
        <Analytics
          analytics={board.analytics}
          onOpen={(id) => openPerson(id, "activity")}
        />
      ) : null}

      {selected ? (
        <EmployeeDrawer
          userId={selected}
          from={shell.from}
          to={shell.to}
          focus={focus}
          onClose={() => setSelected(null)}
        />
      ) : null}
    </div>
  );
}

function Analytics({
  analytics,
  onOpen,
}: {
  analytics: {
    recordedEvents: number;
    eventChange: number | null;
    eventsByApp: { erp: number; crm: number; other: number };
    workByApp: { erp: number; crm: number };
    trend: { date: string; erp: number; crm: number }[];
    mostActive: { id: string; name: string; completedTasks: number; recordedEvents: number }[];
    longestSessions: { id: string; name: string; sessionMs: number }[];
    quiet: { id: string; name: string; lastActiveAt: string | null }[];
    note: string;
  };
  onOpen: (id: string) => void;
}) {
  const maxBar = Math.max(1, ...analytics.trend.map((day) => day.erp + day.crm));
  return (
    <section className="grid gap-2 lg:grid-cols-4">
      <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33] lg:col-span-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold">Recorded events</h2>
          <span className="text-[11px] text-slate-500" title={analytics.note}>
            {analytics.recordedEvents}
            {analytics.eventChange != null ? ` · ${analytics.eventChange > 0 ? "+" : ""}${analytics.eventChange}% vs previous period` : ""}
          </span>
        </div>
        <div className="mt-2 flex gap-3 text-[11px]">
          <span className="text-cyan-700 dark:text-cyan-300">ERP {analytics.eventsByApp.erp}</span>
          <span className="text-violet-700 dark:text-violet-300">CRM {analytics.eventsByApp.crm}</span>
          <span className="text-slate-500">Other {analytics.eventsByApp.other}</span>
        </div>
        <p className="mt-1 text-[11px] text-slate-500">
          Tasks completed: ERP {analytics.workByApp.erp} · CRM {analytics.workByApp.crm}. Page visits are not scored as work.
        </p>
        {analytics.trend.length ? (
          <div className="mt-3 flex h-16 items-end gap-1 overflow-x-auto">
            {analytics.trend.map((day) => (
              <div key={day.date} className="flex h-full w-2 min-w-2 flex-col justify-end" title={`${day.date}: ERP ${day.erp}, CRM ${day.crm}`}>
                <div className="bg-violet-500" style={{ height: `${(day.crm / maxBar) * 100}%` }} />
                <div className="bg-cyan-500" style={{ height: `${(day.erp / maxBar) * 100}%` }} />
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">No monitoring events in this period.</p>
        )}
      </div>
      <Rank title="Most completed tasks" empty="No follow-up tasks were completed in this period." rows={analytics.mostActive.map((row) => ({ id: row.id, name: row.name, detail: `${row.completedTasks} completed · ${row.recordedEvents} events` }))} onOpen={onOpen} />
      <Rank title="Longest sessions" empty="No sessions started in this period." rows={analytics.longestSessions.map((row) => ({ id: row.id, name: row.name, detail: duration(row.sessionMs) }))} onOpen={onOpen} />
      <Rank title="No recorded activity" empty="Everyone in this view has a recorded event or completed task." rows={analytics.quiet.map((row) => ({ id: row.id, name: row.name, detail: row.lastActiveAt ? when(row.lastActiveAt) : "Not recorded" }))} onOpen={onOpen} />
    </section>
  );
}

function Rank({
  title,
  empty,
  rows,
  onOpen,
}: {
  title: string;
  empty: string;
  rows: { id: string; name: string; detail: string }[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
      <h2 className="text-sm font-semibold">{title}</h2>
      {rows.length ? (
        <ul className="mt-2 space-y-1.5">
          {rows.map((row) => (
            <li key={row.id}>
              <button type="button" onClick={() => onOpen(row.id)} className="flex w-full items-center justify-between gap-2 text-left text-xs hover:text-[#009bff]">
                <span className="truncate font-medium">{row.name}</span>
                <span className="shrink-0 text-[11px] text-slate-500">{row.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-slate-500">{empty}</p>
      )}
    </div>
  );
}

function EmployeeDrawer({
  userId,
  from,
  to,
  focus,
  onClose,
}: {
  userId: string;
  from: string;
  to: string;
  focus: "profile" | "activity" | "sessions";
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/30" onClick={onClose}>
      <div
        className="h-full w-full max-w-xl overflow-y-auto border-l border-slate-200 bg-[#F4F7FC] p-4 shadow-xl dark:border-white/10 dark:bg-[#07111F]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-3 flex justify-end">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 bg-white p-1.5 dark:border-white/10 dark:bg-[#0E1C33]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <EmployeeDetail userId={userId} from={from} to={to} focus={focus} />
      </div>
    </div>
  );
}

export function EmployeeProfilePage({ userId }: { userId: string }) {
  const shell = useAdminFilters();
  return (
    <div className="space-y-3">
      <Link to="/admin/employees" className="text-xs font-semibold text-[#009bff]">
        Back to Employee Intelligence
      </Link>
      <EmployeeDetail userId={userId} from={shell.from} to={shell.to} focus="profile" />
    </div>
  );
}

function EmployeeDetail({
  userId,
  from,
  to,
  focus,
}: {
  userId: string;
  from: string;
  to: string;
  focus: "profile" | "activity" | "sessions";
}) {
  const query = useQuery({
    queryKey: ["admin-employee", userId, from, to],
    queryFn: () => adminEmployee({ data: { id: userId, from, to, app: "all" } }),
  });
  useEffect(() => {
    if (!query.data?.success) return;
    const node = document.getElementById(`employee-${focus}`);
    node?.scrollIntoView({ block: "start" });
  }, [focus, query.data]);

  if (query.isLoading) return <p className="text-sm text-slate-500">Loading employee…</p>;
  if (!query.data?.success) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
        {query.data?.error ?? "Could not load this employee."}
        <button type="button" className="ml-2 text-xs font-semibold underline" onClick={() => void query.refetch()}>
          Retry
        </button>
      </div>
    );
  }
  const detail = query.data.data;
  const user = detail.user;
  const sessions = detail.sessions;
  const events = detail.events;
  const hours = Math.round((detail.recordedSessionMs / 36e5) * 10) / 10;
  const sessionCount = sessions.length;
  const average = sessionCount ? detail.recordedSessionMs / sessionCount : null;
  const lastLogin = sessions[0]?.loginAt ?? null;
  const lastLogout = sessions.map((session) => session.logoutAt).filter(Boolean).sort().at(-1) ?? null;
  const lastEvent = events[0];
  const byApp = new Map<string, { count: number; ms: number; last: string }>();
  for (const session of sessions) {
    const key = session.application || "unknown";
    const current = byApp.get(key) ?? { count: 0, ms: 0, last: session.loginAt };
    current.count += 1;
    const start = new Date(session.loginAt).getTime();
    const end = new Date(session.logoutAt || session.lastHeartbeatAt).getTime();
    current.ms += Math.max(0, end - start);
    if (session.loginAt > current.last) current.last = session.loginAt;
    byApp.set(key, current);
  }

  return (
    <div className="space-y-3">
      <section id="employee-profile" className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold dark:bg-white/10">
            {initials(user.name)}
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-tight">{user.name}</h2>
            <p className="text-xs text-slate-500">{user.email}</p>
            <p className="mt-1 font-mono text-[10px] text-slate-400">{user.id}</p>
          </div>
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <Fact label="Department" value={user.department || "Not recorded"} />
          <Fact label="Designation" value={user.jobTitle || "Not recorded"} />
          <Fact label="Role" value={user.role || "Not recorded"} />
          <Fact label="Application" value={(user.productScope || "erp").toUpperCase()} />
          <Fact label="Assigned tasks" value={String(detail.work.assigned)} />
          <Fact label="Completed / pending / overdue" value={`${detail.work.completed} / ${detail.work.pending} / ${detail.work.overdue}`} />
        </dl>
        <p className="mt-2 text-[11px] text-slate-500">
          Companies: {detail.work.companies.length ? detail.work.companies.map((company) => company.name).join(", ") : "None as manager, CSM, or sales agent."}
        </p>
      </section>

      <section className="grid grid-cols-2 gap-2 text-xs">
        <FactCard label="Last login" value={when(lastLogin)} />
        <FactCard label="Last logout" value={when(lastLogout)} />
        <FactCard label="Sessions in range" value={String(sessionCount)} />
        <FactCard label="Recorded session time" value={sessionCount ? `${hours}h` : "Not recorded"} />
        <FactCard label="Average session" value={duration(average)} />
        <FactCard label="Last recorded activity" value={when(lastEvent?.createdAt)} />
      </section>

      <section className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
        <h3 className="text-sm font-semibold">Application usage</h3>
        <p className="mt-1 text-[11px] text-slate-500">
          Last opened: {lastEvent ? `${lastEvent.application} · ${lastEvent.action}` : "Not recorded"}
        </p>
        <ul className="mt-2 space-y-1.5">
          {[...byApp.entries()].map(([app, usage]) => (
            <li key={app} className="flex items-center justify-between text-xs">
              <AppBadge app={app} />
              <span className="text-slate-500">
                {usage.count} sessions · {duration(usage.ms)} · last {when(usage.last)}
              </span>
            </li>
          ))}
          {byApp.size === 0 ? <li className="text-xs text-slate-500">No sessions in this period.</li> : null}
        </ul>
      </section>

      <section id="employee-activity" className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
        <h3 className="text-sm font-semibold">Recent activity</h3>
        <ul className="mt-2 space-y-2">
          {events.map((event) => (
            <li key={event.id} className="border-l-2 border-slate-200 pl-2 dark:border-white/10">
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-medium">{event.action}</span>
                <AppBadge app={event.application} />
                <span className="text-slate-400">{event.eventType}</span>
              </div>
              <div className="text-[11px] text-slate-500">
                {when(event.createdAt)}
                {event.module ? ` · ${event.module}` : ""}
              </div>
            </li>
          ))}
          {events.length === 0 ? <li className="text-xs text-slate-500">No monitoring events in this period.</li> : null}
        </ul>
      </section>

      <section id="employee-sessions" className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
        <h3 className="text-sm font-semibold">Session history</h3>
        <p className="mt-1 text-[11px] text-slate-500">
          {detail.location}. IP addresses are shown as recorded. Location is not inferred from them.
        </p>
        <ul className="mt-2 space-y-2">
          {sessions.map((session) => (
            <li key={session.id} className="rounded-lg bg-slate-50 px-2 py-1.5 text-xs dark:bg-white/5">
              <div className="flex flex-wrap items-center gap-1.5">
                <AppBadge app={session.application} />
                <span className="capitalize">{session.status}</span>
                <span className="text-slate-500">{duration(new Date(session.logoutAt || session.lastHeartbeatAt).getTime() - new Date(session.loginAt).getTime())}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {when(session.loginAt)} → {session.logoutAt ? when(session.logoutAt) : "Still open"}
              </div>
              <div className="text-[11px] text-slate-400">
                IP {session.ipAddress || "Not recorded"} · {session.browser || "Unknown browser"} · {session.os || "Unknown OS"}
              </div>
            </li>
          ))}
          {sessions.length === 0 ? <li className="text-xs text-slate-500">No sessions in this period.</li> : null}
        </ul>
      </section>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-100">{value}</dd>
    </div>
  );
}

function FactCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 dark:border-white/10 dark:bg-[#0E1C33]">
      <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-0.5 font-medium">{value}</div>
    </div>
  );
}

function Kpi({
  label,
  value,
  hint,
  icon: Icon,
  active,
  onClick,
  tone,
}: {
  label: string;
  value: number;
  hint: string;
  icon: typeof Users;
  active: boolean;
  onClick: () => void;
  tone: "slate" | "green" | "cyan" | "erp" | "crm";
}) {
  const accent =
    tone === "green"
      ? "border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/20 dark:bg-emerald-500/10"
      : tone === "cyan" || tone === "erp"
        ? "border-cyan-200 bg-cyan-50/80 dark:border-cyan-500/20 dark:bg-cyan-500/10"
        : tone === "crm"
          ? "border-violet-200 bg-violet-50/80 dark:border-violet-500/20 dark:bg-violet-500/10"
          : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0E1C33]";
  return (
    <button
      type="button"
      title={hint}
      onClick={onClick}
      className={`rounded-xl border px-2.5 py-2 text-left transition hover:-translate-y-px ${accent} ${active ? "ring-1 ring-[#009bff]" : ""}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
        <Icon className="h-3.5 w-3.5 text-slate-400" />
      </div>
      <div className="mt-1 text-xl font-semibold leading-none tabular-nums">{value}</div>
    </button>
  );
}

function FilterSelect({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#07111F]"
    >
      {options.map(([optionValue, label]) => (
        <option key={optionValue} value={optionValue}>
          {label}
        </option>
      ))}
    </select>
  );
}

function AppBadge({ app }: { app: string }) {
  const tone =
    app === "crm"
      ? "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-100"
      : app === "erp"
        ? "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-100"
        : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-200";
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tone}`}>{app}</span>;
}

function StatusBadge({ status }: { status: Person["status"] }) {
  const tone =
    status === "active"
      ? "bg-emerald-500"
      : status === "idle"
        ? "bg-amber-500"
        : "bg-slate-400";
  const label = status === "offline" ? "Offline" : status === "idle" ? "Online · Idle" : "Online · Active";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span className={`h-1.5 w-1.5 rounded-full ${tone} ${status === "active" ? "animate-pulse" : ""}`} />
      {label}
    </span>
  );
}
