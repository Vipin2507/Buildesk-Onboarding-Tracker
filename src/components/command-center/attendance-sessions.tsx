import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  Clock3,
  Download,
  LogIn,
  RefreshCw,
  Settings2,
  Users,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { downloadCsv } from "@/components/command-center/filters";
import {
  adminAttendance,
  adminAttendanceDay,
  adminSaveAttendancePolicy,
  adminTerminateSession,
} from "@/server/api/command-center";

type RangeId = "today" | "yesterday" | "week" | "7d" | "month" | "30d" | "custom";
type ReportKind = "attendance" | "sessions" | "late" | "incomplete";

const PAGE_SIZE = 25;
const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function bounds(range: RangeId, customFrom: string, customTo: string) {
  const now = new Date();
  const startOf = (date: Date) => {
    const copy = new Date(date);
    copy.setHours(0, 0, 0, 0);
    return copy;
  };
  if (range === "yesterday") {
    const start = startOf(now);
    start.setDate(start.getDate() - 1);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    end.setMilliseconds(-1);
    return { from: start.toISOString(), to: end.toISOString() };
  }
  if (range === "week") {
    const start = startOf(now);
    const day = start.getDay();
    start.setDate(start.getDate() + (day === 0 ? -6 : 1 - day));
    return { from: start.toISOString(), to: now.toISOString() };
  }
  if (range === "7d" || range === "30d") {
    const start = startOf(now);
    start.setDate(start.getDate() - (range === "7d" ? 6 : 29));
    return { from: start.toISOString(), to: now.toISOString() };
  }
  if (range === "month") {
    const start = startOf(now);
    start.setDate(1);
    return { from: start.toISOString(), to: now.toISOString() };
  }
  if (range === "custom" && customFrom && customTo) {
    const start = new Date(`${customFrom}T00:00:00`);
    const end = new Date(`${customTo}T23:59:59.999`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      return { from: start.toISOString(), to: end.toISOString() };
    }
  }
  return { from: startOf(now).toISOString(), to: now.toISOString() };
}

function zoneTime(value: string | null | undefined, timeZone: string, withDate = false) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return date.toLocaleString("en-IN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    ...(withDate ? { day: "2-digit", month: "short" } : {}),
  });
}

function durationLabel(ms: number, ongoing = false) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours}h ${rest}m${ongoing ? " · ongoing" : ""}`;
}

function minutesLabel(minutes: number | null) {
  if (minutes == null) return "—";
  const hour = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hour).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "•";
}

function appTone(app: string) {
  if (app === "erp") return "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/15 dark:text-cyan-100";
  if (app === "crm") return "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-100";
  if (app === "admin") return "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-100";
  return "bg-slate-100 text-slate-600 dark:bg-white/10";
}

function statusTone(status: string) {
  if (status === "present" || status === "active" || status === "ended") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-100";
  if (status === "late" || status === "idle" || status === "half") return "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-100";
  if (status === "absent" || status === "abnormal" || status === "terminated") return "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-100";
  if (status === "incomplete" || status === "stale") return "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-200";
  return "bg-slate-100 text-slate-600 dark:bg-white/10";
}

export function AttendancePage() {
  const search = useSearch({ from: "/admin/attendance" });
  const navigate = useNavigate({ from: "/admin/attendance" });
  const client = useQueryClient();
  const tab = search.tab ?? "attendance";
  const range = (search.range ?? "today") as RangeId;
  const app = search.app ?? "all";
  const page = search.page ?? 0;
  const [draftQ, setDraftQ] = useState(search.q ?? "");
  const [policyOpen, setPolicyOpen] = useState(false);
  const [selected, setSelected] = useState<{ employeeId: string; date: string } | null>(null);
  const [ending, setEnding] = useState<{ id: string; name: string; application: string; loginAt: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [report, setReport] = useState<ReportKind>("attendance");

  useEffect(() => setDraftQ(search.q ?? ""), [search.q]);
  useEffect(() => {
    const handle = window.setTimeout(() => {
      if ((search.q ?? "") === draftQ.trim()) return;
      void navigate({ search: { ...search, q: draftQ.trim() || undefined, page: undefined }, replace: true });
    }, 300);
    return () => window.clearTimeout(handle);
  }, [draftQ, navigate, search]);

  const query = useQuery({
    queryKey: ["admin-attendance", search],
    queryFn: () => {
      const window = bounds(range, search.from ?? "", search.to ?? "");
      return adminAttendance({
        data: {
          ...window,
          app,
          q: search.q,
          department: search.department,
          designation: search.designation,
          device: search.device,
          attendanceStatus: search.status,
          sessionStatus: search.sessionStatus,
          presence: search.presence,
          duration: search.duration,
          grain: search.grain,
          sort: search.sort,
          dir: search.dir,
          page,
          pageSize: PAGE_SIZE,
        },
      });
    },
    refetchInterval: 15_000,
    placeholderData: (previous) => previous,
  });

  const board = query.data?.success ? query.data.data : null;
  const timeZone = board?.policy.timezone ?? "Asia/Kolkata";
  const loadError = query.data && !query.data.success ? query.data.error : query.isError ? "Unable to load attendance." : null;
  const disconnected = Boolean(loadError) && !board;
  const connection = query.isLoading
    ? { label: "Connecting", dot: "bg-amber-500", pulse: true }
    : disconnected
      ? { label: "Disconnected", dot: "bg-rose-500", pulse: false }
      : loadError
        ? { label: "Reconnecting", dot: "bg-amber-500", pulse: true }
        : { label: "Live", dot: "bg-emerald-500", pulse: true };

  function toggleSort(sort: "name" | "login" | "duration" | "status" | "sessions") {
    const current = search.sort ?? "login";
    setSearch(
      {
        sort: sort === "login" ? undefined : sort,
        dir: current === sort && search.dir !== "asc" ? "asc" : "desc",
      },
      false,
    );
  }

  function setSearch(patch: Partial<typeof search>, resetPage = true) {
    void navigate({
      search: { ...search, ...patch, page: resetPage || typeof patch.page !== "number" ? undefined : patch.page },
      replace: true,
    });
  }

  async function runExport(format: "csv" | "xlsx") {
    setExporting(true);
    try {
      const window = bounds(range, search.from ?? "", search.to ?? "");
      const result = await adminAttendance({
        data: {
          ...window,
          app,
          q: search.q,
          department: search.department,
          designation: search.designation,
          device: search.device,
          attendanceStatus: report === "late" ? "late" : report === "attendance" ? search.status : "all",
          sessionStatus: report === "incomplete" ? "problem" : report === "sessions" ? search.sessionStatus : "all",
          presence: report === "attendance" ? search.presence : "all",
          duration: report === "attendance" ? search.duration : "all",
          sort: search.sort,
          dir: search.dir,
          export: true,
          page: 0,
        },
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      const source = report === "sessions" || report === "incomplete" ? result.data.sessions.rows : result.data.attendance.rows;
      const rows = source.map((row) =>
        "sessionCount" in row
          ? {
              employee: row.name,
              email: row.email,
              employeeId: row.employeeId,
              department: row.department ?? "",
              designation: row.jobTitle ?? "",
              date: row.date,
              firstLogin: row.firstLogin ?? "",
              lastLogout: row.lastLogout ?? "",
              workingDuration: durationLabel(row.durationMs, row.ongoing),
              sessions: row.sessionCount,
              status: row.status,
              applications: row.applications.join(", "),
            }
          : {
              employee: row.name,
              email: row.email,
              employeeId: row.employeeId,
              sessionId: row.id,
              login: row.loginAt,
              logout: row.logoutAt ?? "",
              duration: durationLabel(row.durationMs, row.ongoing),
              application: row.application,
              device: row.device ?? "",
              browser: row.browser ?? "",
              status: row.status,
            },
      );
      if (!rows.length) {
        toast.error("Nothing to export for these filters.");
        return;
      }
      if (result.data.truncated) toast.message("Export includes the first 5,000 matching rows.");
      if (format === "csv") downloadCsv(`${report}-attendance.csv`, rows);
      else {
        const XLSX = await import("xlsx");
        const sheet = XLSX.utils.json_to_sheet(rows);
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, sheet, "Attendance");
        XLSX.writeFile(book, `${report}-attendance.xlsx`);
      }
    } finally {
      setExporting(false);
    }
  }

  const totals = board?.totals;
  const attendancePages = Math.max(1, Math.ceil((board?.attendance.total ?? 0) / PAGE_SIZE));
  const sessionPages = Math.max(1, Math.ceil((board?.sessions.total ?? 0) / PAGE_SIZE));
  const pages = tab === "sessions" ? sessionPages : attendancePages;
  const chips = [
    app !== "all" ? { label: app.toUpperCase(), clear: () => setSearch({ app: undefined }) } : null,
    search.department ? { label: search.department, clear: () => setSearch({ department: undefined }) } : null,
    search.designation ? { label: search.designation, clear: () => setSearch({ designation: undefined }) } : null,
    search.status && search.status !== "all" ? { label: search.status, clear: () => setSearch({ status: undefined }) } : null,
    search.sessionStatus && search.sessionStatus !== "all" ? { label: search.sessionStatus, clear: () => setSearch({ sessionStatus: undefined }) } : null,
    search.presence && search.presence !== "all" ? { label: search.presence, clear: () => setSearch({ presence: undefined }) } : null,
    search.device ? { label: search.device, clear: () => setSearch({ device: undefined }) } : null,
    search.duration && search.duration !== "all" ? { label: search.duration, clear: () => setSearch({ duration: undefined }) } : null,
    search.q ? { label: `“${search.q}”`, clear: () => setSearch({ q: undefined }) } : null,
    range !== "today" ? { label: range, clear: () => setSearch({ range: undefined, from: undefined, to: undefined }) } : null,
  ].filter((chip): chip is { label: string; clear: () => void } => Boolean(chip));

  const distribution = board
    ? [
        { name: "Present", value: board.distribution.present, color: "#059669" },
        { name: "Late", value: board.distribution.late, color: "#d97706" },
        ...(board.distribution.absent == null ? [] : [{ name: "Absent", value: board.distribution.absent, color: "#e11d48" }]),
        ...(board.distribution.half == null ? [] : [{ name: "Half day", value: board.distribution.half, color: "#7c3aed" }]),
        { name: "Incomplete", value: board.distribution.incomplete, color: "#64748b" },
      ].filter((item) => item.value > 0)
    : [];
  const distributionTotal = distribution.reduce((sum, item) => sum + item.value, 0);

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-none tracking-tight">Attendance & Sessions</h1>
          <p className="mt-1 max-w-2xl text-[13px] text-slate-500">
            Track employee attendance, working hours, login patterns and active sessions across ERP and CRM.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium dark:border-white/10 dark:bg-[#0E1C33]">
            <span className={`h-1.5 w-1.5 rounded-full ${connection.dot} ${connection.pulse ? "animate-pulse" : ""}`} />
            {connection.label}
          </span>
          <Select value={range} onChange={(value) => setSearch({ range: value === "today" ? undefined : (value as RangeId) })} options={[["today", "Today"], ["yesterday", "Yesterday"], ["week", "This week"], ["7d", "Last 7 days"], ["month", "This month"], ["30d", "Last 30 days"], ["custom", "Custom range"]]} />
          {range === "custom" ? (
            <>
              <input type="date" value={search.from ?? ""} onChange={(event) => setSearch({ range: "custom", from: event.target.value })} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#0E1C33]" />
              <input type="date" value={search.to ?? ""} onChange={(event) => setSearch({ range: "custom", to: event.target.value })} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#0E1C33]" />
            </>
          ) : null}
          <Select value={app} onChange={(value) => setSearch({ app: value === "all" ? undefined : (value as "erp" | "crm") })} options={[["all", "All"], ["erp", "ERP"], ["crm", "CRM"]]} />
          <button type="button" onClick={() => void query.refetch()} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
            <RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button type="button" onClick={() => setPolicyOpen(true)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
            <Settings2 className="h-3.5 w-3.5" />
            Policy
          </button>
        </div>
      </header>

      {loadError ? (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-100">
          <span>{disconnected ? "Unable to load attendance." : "The last refresh failed. Showing the previous result."}</span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => void query.refetch()}>Retry</button>
        </div>
      ) : null}
      {board && !board.policy.configured ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-100">
          <span>Late arrivals, half days, and absences stay unclassified until an attendance policy is saved. Logins and heartbeats are already counted.</span>
          <button type="button" className="font-semibold underline" onClick={() => setPolicyOpen(true)}>Set policy</button>
        </div>
      ) : null}

      {totals ? (
        <section className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
          <Tile icon={Users} label="Employees" value={String(totals.employees)} hint="Active accounts in this application" onClick={() => setSearch({ status: undefined, presence: undefined, sessionStatus: undefined })} />
          <Tile icon={LogIn} label="Present today" value={String(totals.presentToday)} hint="Distinct employees with a login today" onClick={() => setSearch({ range: undefined, from: undefined, to: undefined, tab: "attendance", status: "attended" })} />
          <Tile icon={Wifi} label="Online" value={String(totals.online)} hint={`Heartbeat within ${board?.thresholds.onlineMinutes ?? 3} minutes`} onClick={() => setSearch({ tab: "attendance", presence: "online" })} />
          <Tile icon={WifiOff} label="Offline" value={String(totals.offline)} hint="No current valid heartbeat" onClick={() => setSearch({ tab: "attendance", presence: "offline" })} />
          <Tile icon={Clock3} label="Late logins" value={totals.late == null ? "—" : String(totals.late)} hint={totals.late == null ? "Needs a saved attendance policy" : "First login after the grace period"} onClick={() => (totals.late == null ? setPolicyOpen(true) : setSearch({ tab: "attendance", status: "late" }))} />
          <Tile icon={Clock3} label="Avg hours" value={totals.averageHours == null ? "—" : String(totals.averageHours)} hint="Mean merged session time. Not productive work." onClick={() => document.getElementById("attendance-hours")?.scrollIntoView({ block: "nearest" })} />
          <Tile icon={Wifi} label="Open sessions" value={String(totals.activeSessions)} hint="Active or idle heartbeats right now" onClick={() => setSearch({ tab: "sessions", sessionStatus: "open" })} />
          <Tile icon={AlertTriangle} label="Incomplete" value={String(totals.incompleteSessions)} hint="Stale or abnormal sessions in this range" onClick={() => setSearch({ tab: "sessions", sessionStatus: "problem" })} />
        </section>
      ) : query.isLoading ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">{Array.from({ length: 8 }).map((_, index) => <div key={index} className="h-16 animate-pulse rounded-xl bg-slate-100 dark:bg-white/5" />)}</div>
      ) : null}

      <section className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.62fr)_minmax(240px,1fr)]">
        <article className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Attendance trends</h2>
            <div className="flex gap-1">
              {(["day", "week", "month"] as const).map((grain) => (
                <button key={grain} type="button" onClick={() => setSearch({ grain: grain === "day" ? undefined : grain }, false)} className={`rounded-md px-2 py-1 text-[11px] capitalize ${(search.grain ?? "day") === grain ? "bg-primary text-primary-foreground" : "text-slate-500"}`}>{grain}</button>
              ))}
            </div>
          </div>
          {board && board.trends.length ? (
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={board.trends} barSize={10}>
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} width={28} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="present" stackId="a" fill="#059669" name="Attended" />
                  <Bar dataKey="late" stackId="a" fill="#d97706" name="Late" />
                  {board.policy.configured ? <Bar dataKey="absent" stackId="a" fill="#e11d48" name="Absent" /> : null}
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-slate-500">{query.isLoading ? "Loading attendance…" : "No attendance in this range."}</p>
          )}
          <p className="mt-1 text-[11px] text-slate-500">Average first login {minutesLabel(totals?.averageLoginMinutes ?? null)} · times use {timeZone}</p>
        </article>
        <article className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
          <h2 className="text-sm font-semibold">Distribution</h2>
          {distributionTotal > 0 ? (
            <div className="mt-2 flex items-center gap-3">
              <div className="h-36 w-36 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={distribution} dataKey="value" nameKey="name" innerRadius={38} outerRadius={58} paddingAngle={2}>
                      {distribution.map((item) => <Cell key={item.name} fill={item.color} />)}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-1 text-[11px]">
                {distribution.map((item) => (
                  <li key={item.name} className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: item.color }} />{item.name}</span>
                    <span className="tabular-nums">{item.value} · {Math.round((item.value / distributionTotal) * 100)}%</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="py-8 text-center text-xs text-slate-500">No classified attendance in this range.</p>
          )}
          <p className="mt-2 text-[11px] text-slate-500">Leave is not collected, so it is not shown.</p>
        </article>
      </section>

      <section id="attendance-hours" className="grid gap-3 lg:grid-cols-3">
        <MiniChart title="Login time" data={(board?.loginHours ?? []).filter((item) => item.count > 0)} x="hour" y="count" empty="No logins in this range." />
        <MiniChart title="Working hours" data={board ? [{ band: "<4h", count: board.workingHours.lt4 }, { band: "4–6h", count: board.workingHours.h4 }, { band: "6–8h", count: board.workingHours.h6 }, { band: ">8h", count: board.workingHours.gt8 }] : []} x="band" y="count" empty="No completed durations yet." />
        <MiniChart title="Sessions by application" data={board ? [{ app: "ERP", count: board.byApp.erp }, { app: "CRM", count: board.byApp.crm }, { app: "Admin", count: board.byApp.admin }] : []} x="app" y="count" empty="No sessions in this range." note="Logged-in time is not treated as productive work." />
      </section>

      <section className="rounded-xl border border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0E1C33]">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2 dark:border-white/10">
          <div className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-white/10">
            {([["attendance", "Daily attendance"], ["sessions", "Session history"]] as const).map(([value, label]) => (
              <button key={value} type="button" onClick={() => setSearch({ tab: value === "attendance" ? undefined : value })} className={`rounded-md px-2.5 py-1 text-xs font-medium ${tab === value ? "bg-white shadow-sm dark:bg-[#0E1C33]" : "text-slate-500"}`}>{label}</button>
            ))}
          </div>
          <input value={draftQ} onChange={(event) => setDraftQ(event.target.value)} placeholder="Search name, email, employee or session id" className="h-8 min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#07111F]" />
          <Select value={search.department ?? "all"} onChange={(value) => setSearch({ department: value === "all" ? undefined : value })} options={[["all", "All departments"], ...(board?.departments ?? []).map((item) => [item, item] as [string, string])]} />
          <Select value={search.designation ?? "all"} onChange={(value) => setSearch({ designation: value === "all" ? undefined : value })} options={[["all", "All designations"], ...(board?.designations ?? []).map((item) => [item, item] as [string, string])]} />
          {tab === "attendance" ? (
            <Select value={search.status ?? "all"} onChange={(value) => setSearch({ status: value === "all" ? undefined : (value as NonNullable<typeof search.status>) })} options={[["all", "Any attendance"], ["attended", "Attended"], ["present", "Present"], ["late", "Late"], ["half", "Half day"], ["incomplete", "Incomplete"], ["absent", "Absent"]]} />
          ) : (
            <Select value={search.sessionStatus ?? "all"} onChange={(value) => setSearch({ sessionStatus: value === "all" ? undefined : (value as NonNullable<typeof search.sessionStatus>) })} options={[["all", "Any session"], ["open", "Open"], ["active", "Active"], ["idle", "Idle"], ["stale", "Stale"], ["ended", "Ended"], ["terminated", "Terminated"], ["abnormal", "Abnormal"], ["problem", "Incomplete"]]} />
          )}
          <Select value={search.device ?? "all"} onChange={(value) => setSearch({ device: value === "all" ? undefined : value })} options={[["all", "Any device"], ...(board?.devices ?? []).map((item) => [item, item] as [string, string])]} />
          {tab === "attendance" ? (
            <Select value={search.duration ?? "all"} onChange={(value) => setSearch({ duration: value === "all" ? undefined : (value as NonNullable<typeof search.duration>) })} options={[["all", "Any duration"], ["lt4", "Under 4 hours"], ["h4", "4–6 hours"], ["h6", "6–8 hours"], ["gt8", "Over 8 hours"]]} />
          ) : null}
          <Select value={report} onChange={(value) => setReport(value as ReportKind)} options={[["attendance", "Attendance report"], ["sessions", "Session history"], ["late", "Late logins"], ["incomplete", "Incomplete sessions"]]} />
          <button type="button" disabled={exporting} onClick={() => void runExport("csv")} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2 text-xs disabled:opacity-60 dark:border-white/10"><Download className="h-3.5 w-3.5" />{exporting ? "Exporting" : "CSV"}</button>
          <button type="button" disabled={exporting} onClick={() => void runExport("xlsx")} className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2 text-xs text-primary-foreground disabled:opacity-60">Excel</button>
          {chips.length ? <button type="button" className="text-xs text-slate-500" onClick={() => { setDraftQ(""); void navigate({ search: {}, replace: true }); }}>Clear all</button> : null}
        </div>
        {chips.length ? (
          <div className="flex flex-wrap gap-1.5 px-3 py-2">
            {chips.map((chip) => (
              <button key={chip.label} type="button" onClick={chip.clear} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-white/10">{chip.label}<X className="h-3 w-3" /></button>
            ))}
          </div>
        ) : null}

        {query.isLoading && !board ? (
          <div className="space-y-2 p-3">{Array.from({ length: 6 }).map((_, index) => <div key={index} className="h-8 animate-pulse rounded bg-slate-100 dark:bg-white/5" />)}</div>
        ) : !board ? (
          <p className="px-3 py-8 text-center text-sm text-slate-500">Unable to load attendance. <button type="button" className="font-semibold text-primary" onClick={() => void query.refetch()}>Retry</button></p>
        ) : tab === "attendance" ? (
          board.attendance.rows.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-left text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-[#0B1730]">
                  <tr>
                    <SortHead label="Employee" field="name" sort={search.sort} dir={search.dir} onSort={toggleSort} />
                    <th className="px-2 py-2 font-medium">Department</th>
                    <th className="px-2 py-2 font-medium">Designation</th>
                    <SortHead label="First login" field="login" sort={search.sort} dir={search.dir} onSort={toggleSort} />
                    <th className="px-2 py-2 font-medium">Last logout</th>
                    <SortHead label="Duration" field="duration" sort={search.sort} dir={search.dir} onSort={toggleSort} />
                    <SortHead label="Sessions" field="sessions" sort={search.sort} dir={search.dir} onSort={toggleSort} />
                    <SortHead label="Status" field="status" sort={search.sort} dir={search.dir} onSort={toggleSort} />
                    <th className="px-2 py-2 font-medium">App</th>
                  </tr>
                </thead>
                <tbody>
                  {board.attendance.rows.map((row) => (
                    <tr key={row.key} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-white/5 dark:hover:bg-white/[0.03]" onClick={() => setSelected({ employeeId: row.employeeId, date: row.date })}>
                      <td className="px-2 py-2">
                        <span className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold dark:bg-white/10">{initials(row.name)}</span>
                          <span>
                            <Link to="/admin/employees/$userId" params={{ userId: row.employeeId }} className="font-medium text-primary" onClick={(event) => event.stopPropagation()}>{row.name}</Link>
                            <span className="block text-[10px] text-slate-400">{row.date}</span>
                          </span>
                        </span>
                      </td>
                      <td className="px-2 py-2">{row.department || "—"}</td>
                      <td className="px-2 py-2">{row.jobTitle || "—"}</td>
                      <td className="px-2 py-2 tabular-nums">{zoneTime(row.firstLogin, timeZone)}</td>
                      <td className="px-2 py-2 tabular-nums">{row.ongoing ? "Still signed in" : zoneTime(row.lastLogout, timeZone)}</td>
                      <td className="px-2 py-2 tabular-nums">{row.status === "absent" ? "—" : durationLabel(row.durationMs, row.ongoing)}</td>
                      <td className="px-2 py-2 tabular-nums">{row.sessionCount}</td>
                      <td className="px-2 py-2"><Badge value={row.status} /></td>
                      <td className="px-2 py-2"><span className="flex flex-wrap gap-1">{row.applications.length ? row.applications.map((item) => <span key={item} className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${appTone(item)}`}>{item}</span>) : "—"}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="px-3 py-8 text-center text-sm text-slate-500">{board.totals.employees === 0 ? "No employees are available for this application." : "No attendance records match these filters."}</p>
          )
        ) : board.sessions.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs">
              <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500 dark:bg-[#0B1730]">
                <tr>
                  <th className="px-2 py-2 font-medium">Employee</th>
                  <th className="px-2 py-2 font-medium">Login</th>
                  <th className="px-2 py-2 font-medium">Logout</th>
                  <th className="px-2 py-2 font-medium">Duration</th>
                  <th className="px-2 py-2 font-medium">App</th>
                  <th className="px-2 py-2 font-medium">Device</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium"> </th>
                </tr>
              </thead>
              <tbody>
                {board.sessions.rows.map((row) => (
                  <tr key={row.id} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-white/5 dark:hover:bg-white/[0.03]" onClick={() => setSelected({ employeeId: row.employeeId, date: row.date })}>
                    <td className="px-2 py-2 font-medium">{row.name}</td>
                    <td className="px-2 py-2 tabular-nums">{zoneTime(row.loginAt, timeZone, true)}</td>
                    <td className="px-2 py-2 tabular-nums">{row.ongoing ? "Open" : zoneTime(row.logoutAt, timeZone, true)}</td>
                    <td className="px-2 py-2 tabular-nums">{durationLabel(row.durationMs, row.ongoing)}</td>
                    <td className="px-2 py-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${appTone(row.application)}`}>{row.application}</span></td>
                    <td className="px-2 py-2">{[row.browser, row.os, row.device].filter(Boolean).join(" · ") || "Not available"}</td>
                    <td className="px-2 py-2"><Badge value={row.status} title={row.status === "stale" ? "The session is still open, but the heartbeat is older than the online window." : row.status === "idle" ? "Heartbeat is current. The last recorded activity is older than the idle window." : undefined} /></td>
                    <td className="px-2 py-2 text-right">
                      {row.logoutAt ? "—" : (
                        <button type="button" className="rounded-md border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-700 dark:border-rose-500/30 dark:text-rose-200" onClick={(event) => { event.stopPropagation(); setEnding({ id: row.id, name: row.name, application: row.application, loginAt: row.loginAt }); }}>End session</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="px-3 py-8 text-center text-sm text-slate-500">No sessions match these filters.</p>
        )}
        <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500 dark:border-white/10">
          <span>{tab === "sessions" ? board?.sessions.total ?? 0 : board?.attendance.total ?? 0} records · page {page + 1} / {pages}</span>
          <div className="flex gap-2">
            <button type="button" disabled={page === 0} onClick={() => setSearch({ page: page <= 1 ? undefined : page - 1 }, false)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40 dark:border-white/10">Previous</button>
            <button type="button" disabled={page + 1 >= pages} onClick={() => setSearch({ page: page + 1 }, false)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40 dark:border-white/10">Next</button>
          </div>
        </div>
      </section>

      {selected ? (
        <DayDrawer
          employeeId={selected.employeeId}
          date={selected.date}
          timeZone={timeZone}
          onClose={() => setSelected(null)}
          onDate={(date) => setSelected({ employeeId: selected.employeeId, date })}
          onEnd={(target) => setEnding(target)}
        />
      ) : null}
      {ending ? (
        <ConfirmEnd
          target={ending}
          timeZone={timeZone}
          onCancel={() => setEnding(null)}
          onDone={() => {
            setEnding(null);
            void client.invalidateQueries({ queryKey: ["admin-attendance"] });
            void client.invalidateQueries({ queryKey: ["admin-attendance-day"] });
          }}
        />
      ) : null}
      {policyOpen && board ? (
        <PolicyDialog
          policy={board.policy}
          onClose={() => setPolicyOpen(false)}
          onSaved={() => {
            setPolicyOpen(false);
            void client.invalidateQueries({ queryKey: ["admin-attendance"] });
          }}
        />
      ) : null}
    </div>
  );
}

function DayDrawer({
  employeeId,
  date,
  timeZone,
  onClose,
  onDate,
  onEnd,
}: {
  employeeId: string;
  date: string;
  timeZone: string;
  onClose: () => void;
  onDate: (date: string) => void;
  onEnd: (target: { id: string; name: string; application: string; loginAt: string }) => void;
}) {
  const query = useQuery({
    queryKey: ["admin-attendance-day", employeeId, date],
    queryFn: () => adminAttendanceDay({ data: { employeeId, date } }),
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const detail = query.data?.success ? query.data.data : null;
  const zone = detail?.timezone ?? timeZone;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/30" onClick={onClose}>
      <aside className="h-full w-full max-w-md overflow-y-auto border-l border-slate-200 bg-[#F4F7FC] p-4 shadow-xl dark:border-white/10 dark:bg-[#07111F]" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex justify-end">
          <button type="button" aria-label="Close attendance" onClick={onClose} className="rounded-lg border border-slate-200 bg-white p-1.5 dark:border-white/10 dark:bg-[#0E1C33]"><X className="h-4 w-4" /></button>
        </div>
        {query.isLoading ? <div className="space-y-2">{Array.from({ length: 5 }).map((_, index) => <div key={index} className="h-12 animate-pulse rounded-lg bg-white dark:bg-white/5" />)}</div> : null}
        {query.data && !query.data.success ? <p className="text-sm text-rose-700">{query.data.error} <button type="button" className="underline" onClick={() => void query.refetch()}>Retry</button></p> : null}
        {detail ? (
          <div className="space-y-3 text-sm">
            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
              <div className="flex items-center gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold dark:bg-white/10">{initials(detail.employee.name)}</span>
                <div>
                  <Link to="/admin/employees/$userId" params={{ userId: detail.employee.id }} className="font-semibold text-primary">{detail.employee.name}</Link>
                  <p className="text-[11px] text-slate-500">{detail.employee.email}</p>
                </div>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">{detail.employee.jobTitle || "Designation not available"} · {detail.employee.department || "Department not available"}</p>
              <p className="text-[11px] text-slate-400">{detail.employee.id} · {detail.employee.productScope.toUpperCase()} · {detail.employee.role}</p>
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
              <h3 className="text-sm font-semibold">{detail.date}</h3>
              <Field label="First login" value={zoneTime(detail.summary.firstLogin, zone, true)} />
              <Field label="Last logout" value={detail.summary.ongoing ? "Still signed in" : zoneTime(detail.summary.lastLogout, zone, true)} />
              <Field label="Working duration" value={detail.summary.status === "none" || detail.summary.status === "absent" ? "—" : durationLabel(detail.summary.durationMs, detail.summary.ongoing)} />
              <Field label="Sessions" value={String(detail.sessions.length)} />
              <Field label="Status" value={detail.summary.status === "none" ? "No session" : detail.summary.status} />
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
              <h3 className="text-sm font-semibold">Week</h3>
              <div className="mt-2 grid grid-cols-7 gap-1">
                {detail.week.map((day) => (
                  <button key={day.date} type="button" onClick={() => onDate(day.date)} className={`rounded-md px-1 py-1 text-center text-[10px] ${day.date === detail.date ? "ring-1 ring-primary" : ""} ${day.status === "present" || day.status === "late" ? "" : ""} ${weekTone(day.status)}`}>
                    <span className="block">{day.date.slice(8)}</span>
                    <span className="block capitalize">{day.status === "none" ? "—" : day.status}</span>
                  </button>
                ))}
              </div>
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
              <h3 className="text-sm font-semibold">Timeline</h3>
              {detail.timeline.length ? (
                <ol className="relative mt-2 space-y-2 border-l border-slate-200 pl-3 dark:border-white/10">
                  {detail.timeline.map((item) => (
                    <li key={item.id} className="text-xs">
                      <span className="absolute -left-1 mt-1 h-2 w-2 rounded-full bg-primary" />
                      <span className="block font-medium">{item.label}</span>
                      <span className="text-[11px] text-slate-500">{zoneTime(item.at, zone, true)} · {item.application}{item.module ? ` · ${item.module}` : ""}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="mt-2 text-xs text-slate-500">No events recorded for this day.</p>
              )}
            </section>
            <section className="space-y-2">
              {detail.sessions.map((session) => (
                <article key={session.id} className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">{session.application.toUpperCase()}</h3>
                    <Badge value={session.status} />
                  </div>
                  <Field label="Session ID" value={session.id} />
                  <Field label="Login" value={zoneTime(session.loginAt, zone, true)} />
                  <Field label="Logout" value={session.ongoing ? "Open" : zoneTime(session.logoutAt, zone, true)} />
                  <Field label="Last heartbeat" value={zoneTime(session.lastHeartbeatAt, zone, true)} />
                  <Field label="Duration" value={durationLabel(session.durationMs, session.ongoing)} />
                  <Field label="Device" value={[session.device, session.browser, session.os].filter(Boolean).join(" · ") || "Not available"} />
                  <Field label="IP address" value={session.ipAddress || "Not available"} />
                  <Field label="Location" value={detail.location || "Not available"} />
                  {!session.logoutAt ? (
                    <button type="button" className="mt-2 rounded-md border border-rose-200 px-2 py-1 text-[11px] font-medium text-rose-700 dark:border-rose-500/30" onClick={() => onEnd({ id: session.id, name: detail.employee.name, application: session.application, loginAt: session.loginAt })}>End session</button>
                  ) : null}
                </article>
              ))}
              {detail.sessions.length === 0 ? <p className="text-xs text-slate-500">No session was recorded on this date.</p> : null}
            </section>
          </div>
        ) : null}
      </aside>
    </div>
  );
}

function ConfirmEnd({
  target,
  timeZone,
  onCancel,
  onDone,
}: {
  target: { id: string; name: string; application: string; loginAt: string };
  timeZone: string;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onClick={onCancel}>
      <div role="dialog" aria-modal="true" aria-labelledby="end-session-title" className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#0E1C33]" onClick={(event) => event.stopPropagation()}>
        <h2 id="end-session-title" className="text-base font-semibold">End this session?</h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{target.name} will be logged out of {target.application.toUpperCase()}. Only this session is revoked. Their other devices stay signed in.</p>
        <p className="mt-2 text-xs text-slate-500">Login {zoneTime(target.loginAt, timeZone, true)} · {target.id}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-white/10">Cancel</button>
          <button
            type="button"
            disabled={busy}
            className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-60"
            onClick={() => {
              setBusy(true);
              void adminTerminateSession({ data: { sessionId: target.id } }).then((result) => {
                setBusy(false);
                if (!result.success) toast.error(result.error);
                else {
                  toast.success("Session ended");
                  onDone();
                }
              });
            }}
          >
            {busy ? "Ending…" : "End session"}
          </button>
        </div>
      </div>
    </div>
  );
}

function PolicyDialog({
  policy,
  onClose,
  onSaved,
}: {
  policy: {
    timezone: string;
    expectedLogin: string;
    graceMinutes: number;
    halfDayMinutes: number;
    fullDayMinutes: number;
    standardMinutes: number;
    workDays: number[];
  };
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(policy);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4" onClick={onClose}>
      <form
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-white/10 dark:bg-[#0E1C33]"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          void adminSaveAttendancePolicy({ data: form }).then((result) => {
            setBusy(false);
            if (!result.success) toast.error(result.error);
            else {
              toast.success("Attendance policy saved");
              onSaved();
            }
          });
        }}
      >
        <h2 className="text-base font-semibold">Attendance policy</h2>
        <p className="mt-1 text-xs text-slate-500">These rules classify late arrivals, half days, and days with no login. They do not change how sessions are recorded.</p>
        <label className="mt-3 block text-xs">Time zone
          <select value={form.timezone} onChange={(event) => setForm({ ...form, timezone: event.target.value })} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-white/10 dark:bg-[#07111F]">
            {["Asia/Kolkata", "Asia/Dubai", "Europe/London", "America/New_York", "UTC"].map((zone) => <option key={zone}>{zone}</option>)}
          </select>
        </label>
        <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
          <label>Expected login
            <input type="time" value={form.expectedLogin} onChange={(event) => setForm({ ...form, expectedLogin: event.target.value })} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-white/10 dark:bg-[#07111F]" />
          </label>
          <label>Grace minutes
            <input type="number" min={0} max={180} value={form.graceMinutes} onChange={(event) => setForm({ ...form, graceMinutes: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-white/10 dark:bg-[#07111F]" />
          </label>
          <label>Half-day minutes
            <input type="number" min={60} value={form.halfDayMinutes} onChange={(event) => setForm({ ...form, halfDayMinutes: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-white/10 dark:bg-[#07111F]" />
          </label>
          <label>Full-day minutes
            <input type="number" min={60} value={form.fullDayMinutes} onChange={(event) => setForm({ ...form, fullDayMinutes: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-white/10 dark:bg-[#07111F]" />
          </label>
          <label className="col-span-2">Standard day minutes
            <input type="number" min={60} value={form.standardMinutes} onChange={(event) => setForm({ ...form, standardMinutes: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-slate-200 bg-white px-2 dark:border-white/10 dark:bg-[#07111F]" />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          {WEEK.map((label, index) => {
            const on = form.workDays.includes(index);
            return (
              <button key={label} type="button" onClick={() => setForm({ ...form, workDays: on ? form.workDays.filter((day) => day !== index) : [...form.workDays, index] })} className={`rounded-md px-2 py-1 text-[11px] ${on ? "bg-primary text-primary-foreground" : "bg-slate-100 dark:bg-white/10"}`}>{label}</button>
            );
          })}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-white/10">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60">{busy ? "Saving…" : "Save policy"}</button>
        </div>
      </form>
    </div>
  );
}

function Tile({ icon: Icon, label, value, hint, onClick }: { icon: typeof Users; label: string; value: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" title={hint} onClick={onClick} className="rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-left transition hover:border-primary/40 dark:border-white/10 dark:bg-[#0E1C33]">
      <span className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}<Icon className="h-3.5 w-3.5" /></span>
      <span className="mt-1 block text-xl font-semibold leading-none tabular-nums">{value}</span>
      <span className="mt-1 block truncate text-[10px] text-slate-400">{hint}</span>
    </button>
  );
}

function MiniChart({ title, data, x, y, empty, note }: { title: string; data: object[]; x: string; y: string; empty: string; note?: string }) {
  const has = data.some((item) => Number((item as Record<string, number>)[y] ?? 0) > 0);
  return (
    <article className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
      <h2 className="text-sm font-semibold">{title}</h2>
      {has ? (
        <div className="mt-2 h-28">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <XAxis dataKey={x} tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} width={24} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Bar dataKey={y} fill="#009bff" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="py-6 text-center text-xs text-slate-500">{empty}</p>
      )}
      {note ? <p className="mt-1 text-[11px] text-slate-500">{note}</p> : null}
    </article>
  );
}

function Badge({ value, title }: { value: string; title?: string }) {
  return <span title={title} className={`rounded px-1.5 py-0.5 text-[10px] font-semibold capitalize ${statusTone(value)}`}>{value}</span>;
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-1.5 flex justify-between gap-3">
      <span className="text-slate-400">{label}</span>
      <span className="max-w-[16rem] truncate text-right font-medium">{value}</span>
    </div>
  );
}

function SortHead({ label, field, sort, dir, onSort }: { label: string; field: "name" | "login" | "duration" | "status" | "sessions"; sort?: string; dir?: string; onSort: (field: "name" | "login" | "duration" | "status" | "sessions") => void }) {
  const active = (sort ?? "login") === field;
  return (
    <th className="px-2 py-2 font-medium">
      <button type="button" className="inline-flex items-center gap-1" onClick={() => onSort(field)}>
        {label}
        {active ? <span>{dir === "asc" ? "↑" : "↓"}</span> : null}
      </button>
    </th>
  );
}

function Select({ value, onChange, options }: { value: string; onChange: (value: string) => void; options: [string, string][] }) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
      {options.map(([option, label]) => <option key={option} value={option}>{label}</option>)}
    </select>
  );
}

function weekTone(status: string) {
  if (status === "present") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15";
  if (status === "late" || status === "half") return "bg-amber-100 text-amber-900 dark:bg-amber-500/15";
  if (status === "absent") return "bg-rose-100 text-rose-800 dark:bg-rose-500/15";
  if (status === "incomplete") return "bg-slate-200 text-slate-700 dark:bg-white/10";
  return "bg-slate-100 text-slate-400 dark:bg-white/5";
}
