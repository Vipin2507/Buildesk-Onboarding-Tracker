import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Compass,
  Download,
  Lock,
  LogIn,
  LogOut,
  Pause,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  Wifi,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { downloadCsv } from "@/components/command-center/filters";
import { adminLiveActivity, adminMonitoringEvent } from "@/server/api/command-center";

type AppPick = "all" | "erp" | "crm" | "admin";
type Category = "all" | "auth" | "navigation" | "security" | "login";
type Outcome = "all" | "success" | "failed" | "warning";
type RangeId = "15m" | "1h" | "today" | "yesterday" | "7d" | "30d" | "custom";

const PAGE_SIZE = 40;

function bounds(range: RangeId, customFrom: string, customTo: string) {
  const now = new Date();
  const iso = (date: Date) => date.toISOString();
  if (range === "15m") return { from: iso(new Date(now.getTime() - 15 * 60_000)), to: iso(now) };
  if (range === "1h") return { from: iso(new Date(now.getTime() - 60 * 60_000)), to: iso(now) };
  if (range === "today") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return { from: iso(start), to: iso(now) };
  }
  if (range === "yesterday") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 1);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    end.setMilliseconds(-1);
    return { from: iso(start), to: iso(end) };
  }
  if (range === "30d") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - 29);
    return { from: iso(start), to: iso(now) };
  }
  if (range === "custom" && customFrom && customTo) {
    const start = new Date(`${customFrom}T00:00:00`);
    const end = new Date(`${customTo}T23:59:59.999`);
    if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
      return { from: iso(start), to: iso(end) };
    }
  }
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  return { from: iso(start), to: iso(now) };
}

function when(value: string | null | undefined) {
  if (!value) return "Not available";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return date.toLocaleString();
}

function clock(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function dayBucket(value: string) {
  const date = new Date(value);
  const now = new Date();
  if (now.getTime() - date.getTime() < 2 * 60_000) return "Just now";
  const key = (item: Date) => `${item.getFullYear()}-${item.getMonth()}-${item.getDate()}`;
  if (key(date) === key(now)) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (key(date) === key(yesterday)) return "Yesterday";
  if (now.getTime() - date.getTime() < 7 * 24 * 60 * 60 * 1000) return "Earlier this week";
  return "Older";
}

function appLabel(app: string) {
  if (app === "erp") return "ERP";
  if (app === "crm") return "CRM";
  if (app === "admin") return "Admin";
  if (app === "auth") return "Sign-in";
  return app || "App";
}

function describe(event: { employeeName: string | null; action: string; application: string; module: string }) {
  const who = event.employeeName?.trim() || "An employee";
  if (event.action === "Logged in") return `${who} logged in to ${appLabel(event.application)}`;
  if (event.action === "Logged out") return `${who} logged out of ${appLabel(event.application)}`;
  if (event.action === "Failed login") return `Failed sign-in for ${event.employeeName || "an unknown account"}`;
  if (event.action.startsWith("Session terminated")) return `${who}'s session was ended by an admin`;
  if (event.action.startsWith("Opened ")) {
    const page = event.module && event.module !== "home" ? event.module : "home";
    return `${who} opened ${page} in ${appLabel(event.application)}`;
  }
  return event.employeeName ? `${who}: ${event.action}` : event.action;
}

function outcomeOf(action: string): "success" | "failed" | "warning" {
  if (action === "Failed login") return "failed";
  if (action.toLowerCase().includes("terminated")) return "warning";
  return "success";
}

function delta(current: number, previous: number) {
  if (previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "•";
}

export function ActivityPage() {
  const search = useSearch({ from: "/admin/activity" });
  const navigate = useNavigate({ from: "/admin/activity" });
  const app = (search.app ?? "all") as AppPick;
  const category = (search.category ?? "all") as Category;
  const employeeId = search.employee ?? "";
  const moduleName = search.module ?? "";
  const outcome = (search.outcome ?? "all") as Outcome;
  const range = (search.range ?? "today") as RangeId;
  const customFrom = search.from ?? "";
  const customTo = search.to ?? "";
  const page = Number(search.page ?? 0) || 0;
  const [draftQ, setDraftQ] = useState(search.q ?? "");
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [fresh, setFresh] = useState<string[]>([]);
  const seenAt = useRef<string | null>(null);

  useEffect(() => {
    setDraftQ(search.q ?? "");
  }, [search.q]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      if ((search.q ?? "") === draftQ.trim()) return;
      void navigate({
        search: { ...search, q: draftQ.trim() || undefined, page: undefined },
        replace: true,
      });
    }, 300);
    return () => window.clearTimeout(handle);
  }, [draftQ, navigate, search]);

  const query = useQuery({
    queryKey: ["live-activity", app, category, employeeId, moduleName, outcome, range, customFrom, customTo, search.q ?? "", page],
    queryFn: () => {
      const window = bounds(range, customFrom, customTo);
      return adminLiveActivity({
        data: {
          ...window,
          app,
          category,
          employeeId: employeeId || undefined,
          module: moduleName || undefined,
          outcome,
          q: search.q || undefined,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        },
      });
    },
    refetchInterval: paused ? false : 15_000,
    placeholderData: (previous) => previous,
  });

  const head = useQuery({
    queryKey: ["live-activity-head", app, category, employeeId, moduleName, outcome, range, customFrom, customTo, search.q ?? ""],
    enabled: page > 0,
    queryFn: () => {
      const window = bounds(range, customFrom, customTo);
      return adminLiveActivity({
        data: {
          ...window,
          app,
          category,
          employeeId: employeeId || undefined,
          module: moduleName || undefined,
          outcome,
          q: search.q || undefined,
          limit: 1,
          offset: 0,
        },
      });
    },
    refetchInterval: paused || page === 0 ? false : 15_000,
  });

  const board = query.data?.success ? query.data.data : null;
  const rows = board?.rows ?? [];
  const loadError =
    query.data && !query.data.success
      ? query.data.error
      : query.isError
        ? "Unable to load activity."
        : null;
  const disconnected = Boolean(loadError) && !board;

  useEffect(() => {
    if (!rows.length || page !== 0) return;
    const newest = rows[0]?.createdAt;
    if (!newest) return;
    if (seenAt.current && newest > seenAt.current) {
      const ids = rows.filter((row) => row.createdAt > seenAt.current!).map((row) => row.id);
      setFresh(ids);
      const timer = window.setTimeout(() => setFresh([]), 4000);
      seenAt.current = newest;
      return () => window.clearTimeout(timer);
    }
    seenAt.current = newest;
  }, [rows, page]);

  const newestHead = head.data?.success ? head.data.data.rows[0]?.id : null;
  const currentTop = rows[0]?.id;
  const pendingNew = page > 0 && newestHead && newestHead !== currentTop;

  function setSearch(patch: Record<string, string | number | undefined>, resetPage = true) {
    void navigate({
      search: {
        ...search,
        ...patch,
        page: resetPage || typeof patch.page !== "number" ? undefined : patch.page,
      },
      replace: true,
    });
  }

  function clearAll() {
    setDraftQ("");
    void navigate({ search: {}, replace: true });
  }

  const chips: { label: string; clear: () => void }[] = [];
  if (app !== "all") chips.push({ label: appLabel(app), clear: () => setSearch({ app: undefined }) });
  if (category !== "all") chips.push({ label: category, clear: () => setSearch({ category: undefined }) });
  if (employeeId) {
    const person = board?.directory.find((item) => item.id === employeeId);
    chips.push({ label: person?.name ?? "Employee", clear: () => setSearch({ employee: undefined }) });
  }
  if (moduleName) chips.push({ label: moduleName, clear: () => setSearch({ module: undefined }) });
  if (outcome !== "all") chips.push({ label: outcome, clear: () => setSearch({ outcome: undefined }) });
  if (search.q) chips.push({ label: `“${search.q}”`, clear: () => setSearch({ q: undefined }) });
  if (range !== "today") chips.push({ label: range, clear: () => setSearch({ range: undefined, from: undefined, to: undefined }) });

  async function exportCsv() {
    if (!board) return;
    setExporting(true);
    try {
      const window = bounds(range, customFrom, customTo);
      const result = await adminLiveActivity({
        data: {
          ...window,
          app,
          category,
          employeeId: employeeId || undefined,
          module: moduleName || undefined,
          outcome,
          q: search.q || undefined,
          limit: 1000,
          offset: 0,
        },
      });
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      if (!result.data.rows.length) {
        toast.error("Nothing to export for these filters.");
        return;
      }
      downloadCsv(
        "live-activity.csv",
        result.data.rows.map((event) => ({
          eventId: event.id,
          employee: event.employeeName ?? "",
          employeeId: event.employeeId ?? "",
          application: event.application,
          category: event.eventType,
          action: event.action,
          module: event.module,
          entityType: event.resourceType ?? "",
          entityId: event.resourceId ?? "",
          timestamp: event.createdAt,
          status: outcomeOf(event.action),
          sessionId: event.sessionId ?? "",
          ipAddress: event.ipAddress ?? "",
        })),
      );
      if (result.data.total > result.data.rows.length) {
        toast.message(`Exported the latest ${result.data.rows.length} of ${result.data.total} events.`);
      }
    } finally {
      setExporting(false);
    }
  }

  const pages = Math.max(1, Math.ceil((board?.total ?? 0) / PAGE_SIZE));
  const grouped = useMemo(() => {
    const order = ["Just now", "Today", "Yesterday", "Earlier this week", "Older"];
    const map = new Map<string, typeof rows>();
    for (const row of rows) {
      const key = dayBucket(row.createdAt);
      map.set(key, [...(map.get(key) ?? []), row]);
    }
    return order.filter((key) => map.has(key)).map((key) => ({ key, rows: map.get(key)! }));
  }, [rows]);

  const connection = paused
    ? { label: "Paused", dot: "bg-amber-500", pulse: false }
    : query.isLoading
      ? { label: "Connecting", dot: "bg-amber-500", pulse: true }
      : disconnected
        ? { label: "Disconnected", dot: "bg-rose-500", pulse: false }
        : loadError
          ? { label: "Reconnecting", dot: "bg-amber-500", pulse: true }
          : { label: "Live", dot: "bg-emerald-500", pulse: true };

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold leading-none tracking-tight">Live Activity</h1>
          <p className="mt-1 max-w-xl text-[13px] text-slate-500">
            Monitor every recorded interaction across Buildesk ERP and CRM in real time.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium dark:border-white/10 dark:bg-[#0E1C33]">
            <span className={`h-1.5 w-1.5 rounded-full ${connection.dot} ${connection.pulse ? "animate-pulse" : ""}`} />
            {connection.label}
          </span>
          <span className="text-[11px] text-slate-500" title="Times use this browser’s timezone.">
            Updated {board ? when(board.syncedAt) : "Not available"}
          </span>
          <span className="text-[11px] font-medium tabular-nums text-slate-600 dark:text-slate-300">
            {board?.total ?? 0} events
          </span>
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium dark:border-white/10 dark:bg-[#0E1C33]"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {paused ? "Resume" : "Pause"}
          </button>
          <button
            type="button"
            onClick={() => {
              void query.refetch();
              if (page > 0) void head.refetch();
            }}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium dark:border-white/10 dark:bg-[#0E1C33]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${query.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exporting}
            className="inline-flex h-8 items-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
            {exporting ? "Exporting" : "Export"}
          </button>
        </div>
      </header>

      {loadError ? (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-100">
          <span>{disconnected ? "Unable to load activity." : "The last refresh failed. Showing the previous result."}</span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      ) : null}

      {board ? (
        <section className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          <Metric label="Total events" value={board.counts.total} previous={board.counts.previousTotal} active={category === "all" && outcome === "all"} onClick={() => setSearch({ category: undefined, outcome: undefined })} icon={Compass} tone="blue" />
          <Metric label="Logins" value={board.counts.logins} previous={board.counts.previousLogins} active={category === "login"} onClick={() => setSearch({ category: "login" })} icon={LogIn} tone="green" />
          <Metric label="Navigation" value={board.counts.navigation} previous={board.counts.previousNavigation} active={category === "navigation"} onClick={() => setSearch({ category: "navigation" })} icon={Compass} tone="blue" />
          <Metric label="Security" value={board.counts.security} previous={board.counts.previousSecurity} active={category === "security"} onClick={() => setSearch({ category: "security" })} icon={ShieldAlert} tone="red" />
          <Metric label="Active users" value={board.counts.activeUsers} previous={null} active={false} onClick={() => document.getElementById("live-active-people")?.scrollIntoView({ block: "nearest" })} icon={Wifi} tone="cyan" hint="People with a valid heartbeat. Not an event filter." />
        </section>
      ) : query.isLoading ? (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <div key={index} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={draftQ}
          onChange={(event) => setDraftQ(event.target.value)}
          placeholder="Search name, action, module, event or session id"
          className="h-8 min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-white/10 dark:bg-[#0E1C33]"
        />
        <Select value={app} onChange={(value) => setSearch({ app: value === "all" ? undefined : value })} options={[["all", "All applications"], ["erp", "ERP"], ["crm", "CRM"], ["admin", "Admin"]]} />
        <Select value={category} onChange={(value) => setSearch({ category: value === "all" ? undefined : value })} options={[["all", "All events"], ["auth", "Authentication"], ["login", "Logins"], ["navigation", "Navigation"], ["security", "Security"]]} />
        <Select value={employeeId || "all"} onChange={(value) => setSearch({ employee: value === "all" ? undefined : value })} options={[["all", "All employees"], ...(board?.directory ?? []).map((person) => [person.id, person.name] as [string, string])]} />
        <Select value={moduleName || "all"} onChange={(value) => setSearch({ module: value === "all" ? undefined : value })} options={[["all", "All modules"], ...(board?.modules ?? []).map((item) => [item, item] as [string, string])]} />
        <Select value={outcome} onChange={(value) => setSearch({ outcome: value === "all" ? undefined : value })} options={[["all", "Any result"], ["success", "Success"], ["failed", "Failed"], ["warning", "Warning"]]} />
        <Select value={range} onChange={(value) => setSearch({ range: value === "today" ? undefined : value })} options={[["15m", "Last 15 minutes"], ["1h", "Last hour"], ["today", "Today"], ["yesterday", "Yesterday"], ["7d", "Last 7 days"], ["30d", "Last 30 days"], ["custom", "Custom range"]]} />
        {range === "custom" ? (
          <>
            <input type="date" value={customFrom} onChange={(event) => setSearch({ range: "custom", from: event.target.value })} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#0E1C33]" />
            <input type="date" value={customTo} onChange={(event) => setSearch({ range: "custom", to: event.target.value })} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#0E1C33]" />
          </>
        ) : null}
        {chips.length ? (
          <button type="button" onClick={clearAll} className="text-xs font-medium text-slate-500">
            Clear all
          </button>
        ) : null}
      </div>
      {chips.length ? (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((chip) => (
            <button key={chip.label} type="button" onClick={chip.clear} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] dark:bg-white/10">
              {chip.label}
              <X className="h-3 w-3" />
            </button>
          ))}
        </div>
      ) : null}

      {pendingNew ? (
        <button
          type="button"
          className="rounded-full bg-primary px-3 py-1 text-xs font-medium text-primary-foreground"
          onClick={() => setSearch({ page: undefined }, true)}
        >
          New events
        </button>
      ) : null}

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.62fr)_minmax(260px,1fr)]">
        <section className="overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:border-white/10 dark:bg-[#0E1C33]">
          {query.isLoading && !board ? (
            <div className="space-y-2 p-3">
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-white/5" />
              ))}
            </div>
          ) : !board ? (
            <div className="px-4 py-10 text-center text-sm text-slate-500">
              <p>Unable to load activity.</p>
              <button type="button" className="mt-2 text-xs font-semibold text-primary" onClick={() => void query.refetch()}>
                Retry
              </button>
            </div>
          ) : rows.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-slate-500">
              {board.recorded === 0 ? "No events have been recorded yet." : "No activity found for these filters."}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {grouped.map((group) => (
                <div key={group.key}>
                  <div className="bg-slate-50 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-white/[0.03]">
                    {group.key}
                  </div>
                  <ul className="relative">
                    <span className="pointer-events-none absolute bottom-3 left-[27px] top-3 w-px bg-slate-200 dark:bg-white/10" />
                    {group.rows.map((event) => (
                      <li key={event.id}>
                        <button
                          type="button"
                          onClick={() => setSelected(event.id)}
                          className={`relative flex w-full cursor-pointer items-start gap-3 px-3 py-2.5 text-left transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary dark:hover:bg-white/[0.04] ${fresh.includes(event.id) ? "bg-blue-50/80 dark:bg-blue-500/10" : ""}`}
                        >
                          <EventMark action={event.action} type={event.eventType} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold dark:bg-white/10">
                                {initials(event.employeeName || "?")}
                              </span>
                              <span className="truncate text-[13px] font-medium">{describe(event)}</span>
                            </span>
                            <span className="mt-1 flex flex-wrap items-center gap-1.5 pl-8">
                              <AppBadge app={event.application} />
                              {event.module ? (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 dark:bg-white/10 dark:text-slate-300">
                                  {event.module}
                                </span>
                              ) : null}
                              {event.resourceType ? (
                                <span className="text-[10px] text-slate-400">
                                  {event.resourceType}
                                  {event.resourceId ? ` ${event.resourceId}` : ""}
                                </span>
                              ) : null}
                            </span>
                          </span>
                          <span className="shrink-0 text-right">
                            <span className="block text-[11px] tabular-nums text-slate-500">{clock(event.createdAt)}</span>
                            <OutcomeBadge outcome={outcomeOf(event.action)} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between border-t border-slate-100 px-3 py-2 text-[11px] text-slate-500 dark:border-white/10">
            <span>
              {board ? `${board.total} in this period` : "—"} · page {page + 1} / {pages}
            </span>
            <div className="flex gap-2">
              <button type="button" disabled={page === 0} onClick={() => setSearch({ page: page <= 1 ? undefined : page - 1 }, false)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40 dark:border-white/10">
                Newer
              </button>
              <button type="button" disabled={page + 1 >= pages} onClick={() => setSearch({ page: page + 1 }, false)} className="rounded border border-slate-200 px-2 py-1 disabled:opacity-40 dark:border-white/10">
                Older
              </button>
            </div>
          </div>
        </section>

        <aside className="space-y-3">
          <section id="live-active-people" className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Currently active</h2>
            {board?.active.length ? (
              <ul className="mt-2 space-y-2">
                {board.active.map((person) => (
                  <li key={person.id}>
                    <Link to="/admin/employees/$userId" params={{ userId: person.id }} className="flex items-center gap-2 text-xs hover:text-primary">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold dark:bg-white/10">
                        {initials(person.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{person.name}</span>
                        <span className="block truncate text-[11px] text-slate-500">
                          {person.status} · {person.module || "No module"} · {person.lastHeartbeatAt ? clock(person.lastHeartbeatAt) : "Not available"}
                        </span>
                      </span>
                      <AppBadge app={person.application ?? "erp"} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-500">Nobody has a valid heartbeat right now.</p>
            )}
          </section>
          <section className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Recent security events</h2>
            {board?.security.length ? (
              <ul className="mt-2 space-y-1.5">
                {board.security.map((event) => (
                  <li key={event.id} className="text-xs">
                    <div className="font-medium">{event.eventType}</div>
                    <div className="text-[11px] text-slate-500">
                      {event.employeeName || "Unknown account"} · {event.severity} · {when(event.createdAt)}
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-slate-500">No security events in this period.</p>
            )}
          </section>
          <section className="rounded-xl border border-slate-200/80 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
            <h2 className="text-sm font-semibold">Application activity</h2>
            {board ? <AppBars byApp={board.byApp} /> : <p className="mt-2 text-xs text-slate-500">Not available</p>}
          </section>
        </aside>
      </div>

      {selected ? (
        <EventDrawer id={selected} onClose={() => setSelected(null)} onOpen={setSelected} />
      ) : null}
    </div>
  );
}

function EventDrawer({
  id,
  onClose,
  onOpen,
}: {
  id: string;
  onClose: () => void;
  onOpen: (id: string) => void;
}) {
  const query = useQuery({
    queryKey: ["live-event", id],
    queryFn: () => adminMonitoringEvent({ data: { id } }),
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const detail = query.data?.success ? query.data.data : null;
  const event = detail?.event;
  const session = detail?.session;
  const duration =
    session && session.loginAt
      ? Math.max(0, new Date(session.logoutAt || session.lastHeartbeatAt).getTime() - new Date(session.loginAt).getTime())
      : null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/30" onClick={onClose}>
      <div className="h-full w-full max-w-md overflow-y-auto border-l border-slate-200 bg-[#F4F7FC] p-4 shadow-xl dark:border-white/10 dark:bg-[#07111F]" onClick={(click) => click.stopPropagation()}>
        <div className="mb-3 flex justify-end">
          <button type="button" aria-label="Close event" onClick={onClose} className="rounded-lg border border-slate-200 bg-white p-1.5 dark:border-white/10 dark:bg-[#0E1C33]">
            <X className="h-4 w-4" />
          </button>
        </div>
        {query.isLoading ? <p className="text-sm text-slate-500">Loading event…</p> : null}
        {query.data && !query.data.success ? (
          <p className="text-sm text-rose-700">
            {query.data.error}{" "}
            <button type="button" className="underline" onClick={() => void query.refetch()}>
              Retry
            </button>
          </p>
        ) : null}
        {event ? (
          <div className="space-y-3 text-sm">
            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
              <h2 className="text-base font-semibold">{describe(event)}</h2>
              <p className="mt-1 text-[11px] text-slate-500">{when(event.createdAt)}</p>
              {detail?.employee ? (
                <Link to="/admin/employees/$userId" params={{ userId: detail.employee.id }} className="mt-2 block text-xs font-semibold text-primary">
                  {detail.employee.name} · {detail.employee.email}
                </Link>
              ) : (
                <p className="mt-2 text-xs text-slate-500">{event.employeeName || "Employee not available"}</p>
              )}
              <p className="text-[11px] text-slate-400">
                {detail?.employee?.id || "Employee ID not available"} · {detail?.employee?.jobTitle || "Designation not available"} · {detail?.employee?.department || "Department not available"}
              </p>
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
              <h3 className="text-sm font-semibold">Event</h3>
              <Field label="Event ID" value={event.id} />
              <Field label="Category" value={event.eventType} />
              <Field label="Application" value={appLabel(event.application)} />
              <Field label="Module" value={event.module || "Not available"} />
              <Field label="Entity" value={event.resourceType || "Not available"} />
              <Field label="Record ID" value={event.resourceId || "Not available"} />
              <Field label="Result" value={outcomeOf(event.action)} />
              <Field label="Recorded at" value={when(event.createdAt)} />
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
              <h3 className="text-sm font-semibold">Session</h3>
              <Field label="Session ID" value={event.sessionId || "Not available"} />
              <Field label="Login" value={when(session?.loginAt)} />
              <Field label="Last activity" value={when(session?.lastActiveAt)} />
              <Field label="Duration" value={duration != null ? `${Math.round(duration / 60000)}m` : "Not available"} />
              <Field label="Device" value={session?.device || "Not available"} />
              <Field label="Browser" value={[session?.browser, session?.os].filter(Boolean).join(" · ") || "Not available"} />
              <Field label="IP address" value={session?.ipAddress || event.ipAddress || "Not available"} />
              <Field label="Location" value={detail?.location || "Not available"} />
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
              <h3 className="text-sm font-semibold">Technical</h3>
              <Field label="API endpoint" value="Not available" />
              <Field label="HTTP method" value="Not available" />
              <Field label="Request ID" value="Not available" />
              <Field label="User agent" value={event.userAgent || "Not available"} />
              <Field label="Metadata" value={event.metadataJson || "Not available"} />
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0E1C33]">
              <h3 className="text-sm font-semibold">Related activity</h3>
              <ul className="mt-2 space-y-1.5">
                {detail?.related.map((item) => (
                  <li key={item.id}>
                    <button type="button" className="text-left text-xs hover:text-primary" onClick={() => onOpen(item.id)}>
                      {describe(item)} · {clock(item.createdAt)}
                    </button>
                  </li>
                ))}
                {detail && detail.related.length === 0 ? <li className="text-xs text-slate-500">No related events.</li> : null}
              </ul>
            </section>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="mt-1.5 flex justify-between gap-3">
      <span className="text-slate-400">{label}</span>
      <span className="max-w-[16rem] truncate text-right font-medium">{value}</span>
    </div>
  );
}

function Metric({
  label,
  value,
  previous,
  active,
  onClick,
  icon: Icon,
  tone,
  hint,
}: {
  label: string;
  value: number;
  previous: number | null;
  active: boolean;
  onClick: () => void;
  icon: typeof Compass;
  tone: "blue" | "green" | "red" | "cyan";
  hint?: string;
}) {
  const change = previous == null ? null : delta(value, previous);
  const accent =
    tone === "green"
      ? "border-emerald-200 bg-emerald-50/80 dark:border-emerald-500/20 dark:bg-emerald-500/10"
      : tone === "red"
        ? "border-rose-200 bg-rose-50/80 dark:border-rose-500/20 dark:bg-rose-500/10"
        : tone === "cyan"
          ? "border-cyan-200 bg-cyan-50/80 dark:border-cyan-500/20 dark:bg-cyan-500/10"
          : "border-blue-200 bg-blue-50/70 dark:border-blue-500/20 dark:bg-blue-500/10";
  return (
    <button type="button" title={hint} onClick={onClick} className={`rounded-xl border px-2.5 py-2 text-left ${accent} ${active ? "ring-1 ring-primary" : ""}`}>
      <span className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-500">
        {label}
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="mt-1 block text-xl font-semibold leading-none tabular-nums">{value}</span>
      {change != null ? (
        <span className="mt-1 block text-[10px] text-slate-500">
          {change > 0 ? "+" : ""}
          {change}% vs previous period
        </span>
      ) : null}
    </button>
  );
}

function EventMark({ action, type }: { action: string; type: string }) {
  const failed = action === "Failed login";
  const logout = action === "Logged out";
  const ended = action.toLowerCase().includes("terminated");
  const Icon = failed ? Lock : ended ? AlertTriangle : logout ? LogOut : type === "security" ? ShieldAlert : type === "navigation" ? Compass : type === "auth" ? LogIn : Shield;
  const tone = failed || type === "security"
    ? "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-200"
    : ended
      ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-100"
      : type === "navigation"
        ? "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-100"
        : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-100";
  return (
    <span className={`relative z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${tone}`}>
      <Icon className="h-3.5 w-3.5" />
    </span>
  );
}

function AppBadge({ app }: { app: string }) {
  const tone =
    app === "crm"
      ? "bg-blue-100 text-blue-800 dark:bg-blue-500/20 dark:text-blue-100"
      : app === "erp"
        ? "bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-100"
        : app === "admin"
          ? "bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-100"
          : "bg-slate-100 text-slate-600 dark:bg-white/10";
  return <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${tone}`}>{appLabel(app)}</span>;
}

function OutcomeBadge({ outcome }: { outcome: "success" | "failed" | "warning" }) {
  const tone =
    outcome === "failed"
      ? "text-rose-600"
      : outcome === "warning"
        ? "text-amber-600"
        : "text-emerald-600";
  return <span className={`text-[10px] font-medium capitalize ${tone}`}>{outcome}</span>;
}

function AppBars({ byApp }: { byApp: { erp: number; crm: number; admin: number } }) {
  const max = Math.max(byApp.erp, byApp.crm, byApp.admin, 1);
  const rows = [
    ["ERP", byApp.erp, "bg-cyan-500"],
    ["CRM", byApp.crm, "bg-blue-500"],
    ["Admin", byApp.admin, "bg-violet-500"],
  ] as const;
  return (
    <ul className="mt-2 space-y-1.5">
      {rows.map(([label, value, color]) => (
        <li key={label} className="text-[11px]">
          <div className="mb-0.5 flex justify-between">
            <span>{label}</span>
            <span className="tabular-nums">{value}</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-100 dark:bg-white/10">
            <div className={`h-1.5 rounded-full ${color}`} style={{ width: `${(value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Select({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return (
    <select value={value} onChange={(event) => onChange(event.target.value)} className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-white/10 dark:bg-[#0E1C33]">
      {options.map(([optionValue, label]) => (
        <option key={optionValue} value={optionValue}>
          {label}
        </option>
      ))}
    </select>
  );
}
