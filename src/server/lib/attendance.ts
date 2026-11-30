import { and, eq, gte, lte, sql } from "drizzle-orm";

import { ApiError, newId, nowIso } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { adminAuditLogs, appConfig, monitoringEvents, users, workSessions } from "@/server/db/schema";
import { ensureMonitoringSchema, getMonitorConfig, requestMeta } from "@/server/lib/command-center";
import type { User } from "@/types";

const POLICY_KEY = "attendance-policy";

export type AttendancePolicy = {
  configured: boolean;
  timezone: string;
  expectedLogin: string;
  graceMinutes: number;
  halfDayMinutes: number;
  fullDayMinutes: number;
  standardMinutes: number;
  workDays: number[];
};

export const ATTENDANCE_POLICY_DEFAULTS: AttendancePolicy = {
  configured: false,
  timezone: "Asia/Kolkata",
  expectedLogin: "09:30",
  graceMinutes: 15,
  halfDayMinutes: 240,
  fullDayMinutes: 480,
  standardMinutes: 540,
  workDays: [1, 2, 3, 4, 5],
};

type AttendanceStatus = "present" | "late" | "absent" | "half" | "incomplete";
type SessionStatus = "active" | "idle" | "stale" | "ended" | "terminated" | "abnormal";
type Grain = "day" | "week" | "month";

type SessionRow = typeof workSessions.$inferSelect & {
  name: string;
  email: string;
  department: string | null;
  jobTitle: string | null;
  productScope: string;
};

function clamp(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function validTimeZone(value: string) {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return value;
  } catch {
    return ATTENDANCE_POLICY_DEFAULTS.timezone;
  }
}

export function getAttendancePolicy(): AttendancePolicy {
  ensureMonitoringSchema();
  const row = getDb().select().from(appConfig).where(eq(appConfig.key, POLICY_KEY)).get();
  if (!row) return ATTENDANCE_POLICY_DEFAULTS;
  try {
    const parsed = JSON.parse(row.valueJson) as Partial<AttendancePolicy>;
    const workDays = Array.isArray(parsed.workDays)
      ? [...new Set(parsed.workDays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))]
      : ATTENDANCE_POLICY_DEFAULTS.workDays;
    const expected = /^\d{2}:\d{2}$/.test(parsed.expectedLogin ?? "")
      ? parsed.expectedLogin!
      : ATTENDANCE_POLICY_DEFAULTS.expectedLogin;
    return {
      configured: parsed.configured === true,
      timezone: validTimeZone(parsed.timezone || ATTENDANCE_POLICY_DEFAULTS.timezone),
      expectedLogin: expected,
      graceMinutes: clamp(Number(parsed.graceMinutes), 0, 180, ATTENDANCE_POLICY_DEFAULTS.graceMinutes),
      halfDayMinutes: clamp(Number(parsed.halfDayMinutes), 60, 600, ATTENDANCE_POLICY_DEFAULTS.halfDayMinutes),
      fullDayMinutes: clamp(Number(parsed.fullDayMinutes), 60, 720, ATTENDANCE_POLICY_DEFAULTS.fullDayMinutes),
      standardMinutes: clamp(Number(parsed.standardMinutes), 60, 720, ATTENDANCE_POLICY_DEFAULTS.standardMinutes),
      workDays: workDays.length ? workDays : ATTENDANCE_POLICY_DEFAULTS.workDays,
    };
  } catch {
    return ATTENDANCE_POLICY_DEFAULTS;
  }
}

export function saveAttendancePolicy(admin: User, input: Omit<AttendancePolicy, "configured">) {
  const policy: AttendancePolicy = {
    ...getAttendancePolicy(),
    ...input,
    configured: true,
    timezone: validTimeZone(input.timezone),
    expectedLogin: /^\d{2}:\d{2}$/.test(input.expectedLogin)
      ? input.expectedLogin
      : ATTENDANCE_POLICY_DEFAULTS.expectedLogin,
    graceMinutes: clamp(input.graceMinutes, 0, 180, ATTENDANCE_POLICY_DEFAULTS.graceMinutes),
    halfDayMinutes: clamp(input.halfDayMinutes, 60, 600, ATTENDANCE_POLICY_DEFAULTS.halfDayMinutes),
    fullDayMinutes: clamp(input.fullDayMinutes, 60, 720, ATTENDANCE_POLICY_DEFAULTS.fullDayMinutes),
    standardMinutes: clamp(input.standardMinutes, 60, 720, ATTENDANCE_POLICY_DEFAULTS.standardMinutes),
    workDays: [...new Set(input.workDays.filter((day) => day >= 0 && day <= 6))].sort(),
  };
  if (policy.halfDayMinutes > policy.fullDayMinutes) {
    throw new ApiError(400, "The half-day threshold must be at or below the full-day threshold.");
  }
  if (!policy.workDays.length) throw new ApiError(400, "Choose at least one working day.");
  const db = getDb();
  const now = nowIso();
  const existing = db.select().from(appConfig).where(eq(appConfig.key, POLICY_KEY)).get();
  if (existing) {
    db.update(appConfig)
      .set({ valueJson: JSON.stringify(policy), updatedAt: now })
      .where(eq(appConfig.key, POLICY_KEY))
      .run();
  } else {
    db.insert(appConfig).values({ key: POLICY_KEY, valueJson: JSON.stringify(policy), updatedAt: now }).run();
  }
  const meta = requestMeta();
  db.insert(adminAuditLogs)
    .values({
      id: newId(),
      adminId: admin.id,
      adminName: admin.name,
      action: "Updated the attendance policy",
      resourceType: "settings",
      resourceId: POLICY_KEY,
      metadataJson: JSON.stringify({ timezone: policy.timezone, expectedLogin: policy.expectedLogin }),
      ipAddress: meta.ip,
      createdAt: now,
    })
    .run();
  return policy;
}

function zonedParts(iso: string, timeZone: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const bag: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(date)) {
    bag[part.type] = part.value;
  }
  const hour = bag.hour === "24" ? 0 : Number(bag.hour);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(bag.weekday);
  return {
    date: `${bag.year}-${bag.month}-${bag.day}`,
    minutes: hour * 60 + Number(bag.minute),
    weekday,
  };
}

function addDays(ymd: string, days: number) {
  const [year, month, day] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function weekdayOf(ymd: string) {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function eachDate(fromIso: string, toIso: string, timeZone: string) {
  const start = zonedParts(fromIso, timeZone)?.date;
  const end = zonedParts(toIso, timeZone)?.date;
  if (!start || !end || start > end) return [];
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end && dates.length < 400) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

function minutesOf(hhmm: string) {
  const [hour, minute] = hhmm.split(":").map(Number);
  return hour * 60 + minute;
}

function mergedMs(intervals: { start: number; end: number }[]) {
  const sorted = intervals.filter((item) => item.end > item.start).sort((a, b) => a.start - b.start);
  let total = 0;
  let current: { start: number; end: number } | null = null;
  for (const item of sorted) {
    if (!current) {
      current = { ...item };
      continue;
    }
    if (item.start <= current.end) current.end = Math.max(current.end, item.end);
    else {
      total += current.end - current.start;
      current = { ...item };
    }
  }
  if (current) total += current.end - current.start;
  return total;
}

function sessionStatusOf(
  row: { loginAt: string; logoutAt: string | null; lastHeartbeatAt: string; lastActiveAt: string; status: string },
  onlineAfter: string,
  idleAfter: string,
): SessionStatus {
  if (row.status === "terminated") return "terminated";
  if (row.logoutAt) {
    const duration = new Date(row.logoutAt).getTime() - new Date(row.loginAt).getTime();
    if (!Number.isFinite(duration) || duration < 0 || duration > 18 * 60 * 60 * 1000) return "abnormal";
    return "ended";
  }
  if (row.lastHeartbeatAt < onlineAfter) return "stale";
  if (row.lastActiveAt < idleAfter) return "idle";
  return "active";
}

function intervalEnd(row: SessionRow, status: SessionStatus, now: number) {
  if (row.logoutAt) return new Date(row.logoutAt).getTime();
  if (status === "active" || status === "idle") return now;
  return new Date(row.lastHeartbeatAt).getTime();
}

export function attendanceCenter(input: {
  from: string;
  to: string;
  app?: "all" | "erp" | "crm";
  q?: string;
  department?: string;
  designation?: string;
  device?: string;
  attendanceStatus?: "all" | "attended" | AttendanceStatus;
  sessionStatus?: "all" | "open" | "problem" | SessionStatus;
  presence?: "all" | "online" | "offline";
  duration?: "all" | "lt4" | "h4" | "h6" | "gt8";
  grain?: Grain;
  sort?: "name" | "login" | "duration" | "status" | "sessions";
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
  export?: boolean;
}) {
  ensureMonitoringSchema();
  const policy = getAttendancePolicy();
  const monitor = getMonitorConfig();
  const now = Date.now();
  const nowIsoValue = new Date(now).toISOString();
  const onlineAfter = new Date(now - monitor.onlineMinutes * 60_000).toISOString();
  const idleAfter = new Date(now - monitor.idleMinutes * 60_000).toISOString();
  const today = zonedParts(nowIsoValue, policy.timezone);
  const db = getDb();
  const app = input.app && input.app !== "all" ? input.app : "all";
  const people = db.select().from(users).where(eq(users.active, true)).all();
  const raw = db
    .select({
      session: workSessions,
      name: users.name,
      email: users.email,
      department: users.department,
      jobTitle: users.jobTitle,
      productScope: users.productScope,
    })
    .from(workSessions)
    .innerJoin(users, eq(users.id, workSessions.employeeId))
    .where(
      and(eq(users.active, true), gte(workSessions.loginAt, input.from), lte(workSessions.loginAt, input.to)),
    )
    .all()
    .map((row) => ({ ...row.session, name: row.name, email: row.email, department: row.department, jobTitle: row.jobTitle, productScope: row.productScope }));

  const openRows = db
    .select({
      session: workSessions,
      name: users.name,
      email: users.email,
      department: users.department,
      jobTitle: users.jobTitle,
      productScope: users.productScope,
    })
    .from(workSessions)
    .innerJoin(users, eq(users.id, workSessions.employeeId))
    .where(and(eq(users.active, true), sql`${workSessions.logoutAt} IS NULL`))
    .all()
    .map((row) => ({ ...row.session, name: row.name, email: row.email, department: row.department, jobTitle: row.jobTitle, productScope: row.productScope }));

  const presence = new Map<string, "active" | "idle" | "offline">();
  for (const person of people) presence.set(person.id, "offline");
  for (const row of openRows) {
    const status = sessionStatusOf(row, onlineAfter, idleAfter);
    if (app !== "all" && row.application !== app) continue;
    if (status === "active") presence.set(row.employeeId, "active");
    else if (status === "idle" && presence.get(row.employeeId) !== "active") presence.set(row.employeeId, "idle");
  }

  const q = input.q?.trim().toLowerCase() ?? "";
  const textMatch = (person: { id: string; name: string; email: string; department: string | null; jobTitle: string | null }) => {
    if (input.department && (person.department || "") !== input.department) return false;
    if (input.designation && (person.jobTitle || "") !== input.designation) return false;
    if (!q) return true;
    return (
      person.name.toLowerCase().includes(q) ||
      person.email.toLowerCase().includes(q) ||
      person.id.toLowerCase().includes(q)
    );
  };
  const personMatches = (person: { id: string; name: string; email: string; department: string | null; jobTitle: string | null; productScope: string }) =>
    (app === "all" || person.productScope === app) && textMatch(person);

  const scopedPeople = people.filter((person) => personMatches(person));
  const trackedDates = new Set<string>();
  const grouped = new Map<string, SessionRow[]>();
  const sessions: Array<SessionRow & { computedStatus: SessionStatus; durationMs: number; ongoing: boolean; date: string }> = [];

  for (const row of raw) {
    if (app !== "all" && row.application !== app) continue;
    const parts = zonedParts(row.loginAt, policy.timezone);
    if (!parts) continue;
    trackedDates.add(parts.date);
    const status = sessionStatusOf(row, onlineAfter, idleAfter);
    const end = intervalEnd(row, status, now);
    const durationMs = Math.max(0, end - new Date(row.loginAt).getTime());
    const ongoing = !row.logoutAt && (status === "active" || status === "idle");
    const item = { ...row, computedStatus: status, durationMs, ongoing, date: parts.date };
    if (input.device && item.device !== input.device) continue;
    if (!textMatch(row) && !row.id.toLowerCase().includes(q)) continue;
    sessions.push(item);
    const key = `${row.employeeId}|${parts.date}`;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }

  type DayRow = {
    key: string;
    employeeId: string;
    name: string;
    email: string;
    department: string | null;
    jobTitle: string | null;
    productScope: string;
    date: string;
    firstLogin: string | null;
    lastLogout: string | null;
    ongoing: boolean;
    durationMs: number;
    sessionCount: number;
    applications: string[];
    status: AttendanceStatus;
    presence: "active" | "idle" | "offline";
  };

  const days: DayRow[] = [];
  for (const [key, rows] of grouped) {
    const [employeeId, date] = key.split("|");
    const sample = sessions.find((item) => item.employeeId === employeeId && item.date === date);
    if (!sample) continue;
    const classified = classifyDay(rows, policy, onlineAfter, idleAfter, now);
    days.push({
      key,
      employeeId,
      name: sample.name,
      email: sample.email,
      department: sample.department,
      jobTitle: sample.jobTitle,
      productScope: sample.productScope,
      date,
      firstLogin: classified.firstLogin,
      lastLogout: classified.lastLogout,
      ongoing: classified.ongoing,
      durationMs: classified.durationMs,
      sessionCount: rows.length,
      applications: [...new Set(rows.map((row) => row.application))],
      status: classified.status,
      presence: presence.get(employeeId) ?? "offline",
    });
  }

  if (policy.configured && !input.device) {
    const dates = eachDate(input.from, input.to, policy.timezone);
    const nowMinutes = today?.minutes ?? 0;
    const cutoff = minutesOf(policy.expectedLogin) + policy.graceMinutes;
    for (const date of dates) {
      if (!trackedDates.has(date)) continue;
      if (!policy.workDays.includes(weekdayOf(date))) continue;
      const closed = !today || date < today.date || (date === today.date && nowMinutes > cutoff);
      if (!closed) continue;
      for (const person of scopedPeople) {
        if (grouped.has(`${person.id}|${date}`)) continue;
        if (q && !personMatches(person)) continue;
        days.push({
          key: `${person.id}|${date}`,
          employeeId: person.id,
          name: person.name,
          email: person.email,
          department: person.department,
          jobTitle: person.jobTitle,
          productScope: person.productScope,
          date,
          firstLogin: null,
          lastLogout: null,
          ongoing: false,
          durationMs: 0,
          sessionCount: 0,
          applications: [],
          status: "absent",
          presence: presence.get(person.id) ?? "offline",
        });
      }
    }
  }

  const hoursOf = (ms: number) => ms / 3_600_000;
  const durationMatch = (ms: number) => {
    const hours = hoursOf(ms);
    if (input.duration === "lt4") return hours < 4;
    if (input.duration === "h4") return hours >= 4 && hours < 6;
    if (input.duration === "h6") return hours >= 6 && hours <= 8;
    if (input.duration === "gt8") return hours > 8;
    return true;
  };
  const statusMatch = (status: AttendanceStatus) => {
    const filter = input.attendanceStatus ?? "all";
    if (filter === "all") return true;
    if (filter === "attended") return status !== "absent";
    return status === filter;
  };
  const presenceMatch = (value: "active" | "idle" | "offline") => {
    if (!input.presence || input.presence === "all") return true;
    if (input.presence === "online") return value === "active" || value === "idle";
    return value === "offline";
  };

  const filteredDays = days.filter(
    (row) => statusMatch(row.status) && presenceMatch(row.presence) && durationMatch(row.durationMs),
  );
  const filteredSessions = sessions.filter((row) => {
    const filter = input.sessionStatus ?? "all";
    if (filter === "all") return true;
    if (filter === "open") return row.computedStatus === "active" || row.computedStatus === "idle";
    if (filter === "problem") return row.computedStatus === "stale" || row.computedStatus === "abnormal";
    return row.computedStatus === filter;
  });

  const dir = input.dir === "asc" ? 1 : -1;
  const sort = input.sort ?? "login";
  filteredDays.sort((a, b) => {
    const value =
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "duration"
          ? a.durationMs - b.durationMs
          : sort === "sessions"
            ? a.sessionCount - b.sessionCount
            : sort === "status"
              ? a.status.localeCompare(b.status)
              : (a.firstLogin ?? a.date).localeCompare(b.firstLogin ?? b.date);
    return value * dir || b.date.localeCompare(a.date);
  });
  filteredSessions.sort((a, b) => {
    const value =
      sort === "name"
        ? a.name.localeCompare(b.name)
        : sort === "duration"
          ? a.durationMs - b.durationMs
          : sort === "status"
            ? a.computedStatus.localeCompare(b.computedStatus)
            : a.loginAt.localeCompare(b.loginAt);
    return value * dir;
  });

  const pageSize = input.export ? 5000 : Math.min(100, Math.max(10, input.pageSize ?? 25));
  const page = input.export ? 0 : Math.max(0, input.page ?? 0);
  const attended = days.filter((row) => row.status !== "absent");
  const loginMinutes = attended
    .map((row) => (row.firstLogin ? zonedParts(row.firstLogin, policy.timezone)?.minutes : null))
    .filter((value): value is number => value != null);
  const averageMinutes = loginMinutes.length
    ? Math.round(loginMinutes.reduce((sum, value) => sum + value, 0) / loginMinutes.length)
    : null;
  const averageMs = attended.length
    ? attended.reduce((sum, row) => sum + row.durationMs, 0) / attended.length
    : null;

  const grain = input.grain ?? "day";
  const trendMap = new Map<string, { present: number; late: number; absent: number; loginSum: number; loginCount: number }>();
  for (const row of days) {
    const key = grain === "month" ? row.date.slice(0, 7) : grain === "week" ? weekStart(row.date) : row.date;
    const bucket = trendMap.get(key) ?? { present: 0, late: 0, absent: 0, loginSum: 0, loginCount: 0 };
    if (row.status === "absent") bucket.absent += 1;
    else if (row.status === "late") bucket.late += 1;
    else bucket.present += 1;
    const minutes = row.firstLogin ? zonedParts(row.firstLogin, policy.timezone)?.minutes : null;
    if (minutes != null) {
      bucket.loginSum += minutes;
      bucket.loginCount += 1;
    }
    trendMap.set(key, bucket);
  }

  const hourBins = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  for (const minutes of loginMinutes) hourBins[Math.min(23, Math.floor(minutes / 60))]!.count += 1;
  const hourBands = { lt4: 0, h4: 0, h6: 0, gt8: 0 };
  for (const row of attended) {
    const hours = hoursOf(row.durationMs);
    if (hours < 4) hourBands.lt4 += 1;
    else if (hours < 6) hourBands.h4 += 1;
    else if (hours <= 8) hourBands.h6 += 1;
    else hourBands.gt8 += 1;
  }
  const byApp = { erp: 0, crm: 0, admin: 0 };
  for (const row of sessions) {
    if (row.application === "erp" || row.application === "crm" || row.application === "admin") byApp[row.application] += 1;
  }

  const online = scopedPeople.filter((person) => (presence.get(person.id) ?? "offline") !== "offline").length;

  return {
    syncedAt: nowIsoValue,
    policy,
    thresholds: { onlineMinutes: monitor.onlineMinutes, idleMinutes: monitor.idleMinutes },
    totals: {
      employees: scopedPeople.length,
      presentToday: new Set(days.filter((row) => row.date === today?.date && row.status !== "absent").map((row) => row.employeeId)).size,
      online,
      offline: Math.max(0, scopedPeople.length - online),
      late: policy.configured ? days.filter((row) => row.status === "late").length : null,
      averageHours: averageMs == null ? null : Math.round((averageMs / 3_600_000) * 10) / 10,
      activeSessions: openRows.filter((row) => {
        if (app !== "all" && row.application !== app) return false;
        const status = sessionStatusOf(row, onlineAfter, idleAfter);
        return status === "active" || status === "idle";
      }).length,
      incompleteSessions: sessions.filter((row) => row.computedStatus === "stale" || row.computedStatus === "abnormal").length,
      averageLoginMinutes: averageMinutes,
    },
    distribution: {
      present: days.filter((row) => row.status === "present").length,
      late: days.filter((row) => row.status === "late").length,
      absent: policy.configured ? days.filter((row) => row.status === "absent").length : null,
      half: policy.configured ? days.filter((row) => row.status === "half").length : null,
      incomplete: days.filter((row) => row.status === "incomplete").length,
    },
    trends: [...trendMap.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, bucket]) => ({
        label,
        present: bucket.present,
        late: bucket.late,
        absent: policy.configured ? bucket.absent : null,
        averageLoginMinutes: bucket.loginCount ? Math.round(bucket.loginSum / bucket.loginCount) : null,
      })),
    loginHours: hourBins,
    workingHours: hourBands,
    byApp,
    departments: [...new Set(people.map((person) => person.department).filter((value): value is string => Boolean(value)))].sort(),
    designations: [...new Set(people.map((person) => person.jobTitle).filter((value): value is string => Boolean(value)))].sort(),
    devices: [...new Set(raw.map((row) => row.device).filter((value): value is string => Boolean(value)))].sort(),
    attendance: {
      total: filteredDays.length,
      rows: filteredDays.slice(page * pageSize, page * pageSize + pageSize),
    },
    sessions: {
      total: filteredSessions.length,
      rows: filteredSessions.slice(page * pageSize, page * pageSize + pageSize).map((row) => ({
        id: row.id,
        employeeId: row.employeeId,
        name: row.name,
        email: row.email,
        department: row.department,
        jobTitle: row.jobTitle,
        loginAt: row.loginAt,
        logoutAt: row.logoutAt,
        lastHeartbeatAt: row.lastHeartbeatAt,
        lastActiveAt: row.lastActiveAt,
        durationMs: row.durationMs,
        ongoing: row.ongoing,
        application: row.application,
        device: row.device,
        browser: row.browser,
        os: row.os,
        ipAddress: row.ipAddress,
        status: row.computedStatus,
        module: row.module,
        date: row.date,
      })),
    },
    truncated: input.export === true && (filteredDays.length > 5000 || filteredSessions.length > 5000),
  };
}

function weekStart(ymd: string) {
  const [year, month, day] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() + (weekday === 0 ? -6 : 1 - weekday));
  return date.toISOString().slice(0, 10);
}

function classifyDay(
  rows: SessionRow[],
  policy: AttendancePolicy,
  onlineAfter: string,
  idleAfter: string,
  now: number,
) {
  const statuses = rows.map((row) => sessionStatusOf(row, onlineAfter, idleAfter));
  const intervals = rows.map((row, index) => ({
    start: new Date(row.loginAt).getTime(),
    end: intervalEnd(row, statuses[index]!, now),
  }));
  const durationMs = mergedMs(intervals);
  const first = [...rows].sort((a, b) => a.loginAt.localeCompare(b.loginAt))[0];
  const closed = rows.filter((row) => row.logoutAt).sort((a, b) => (a.logoutAt! < b.logoutAt! ? 1 : -1));
  const ongoing = statuses.some((status) => status === "active" || status === "idle");
  const onlyBroken = statuses.every((status) => status === "stale" || status === "abnormal" || status === "terminated");
  let status: AttendanceStatus = "present";
  if (onlyBroken && !ongoing) status = "incomplete";
  else if (policy.configured && !ongoing && durationMs < policy.halfDayMinutes * 60_000) status = "half";
  else if (policy.configured && first) {
    const minutes = zonedParts(first.loginAt, policy.timezone)?.minutes ?? 0;
    if (minutes > minutesOf(policy.expectedLogin) + policy.graceMinutes) status = "late";
  }
  return {
    status,
    durationMs,
    ongoing,
    firstLogin: first?.loginAt ?? null,
    lastLogout: ongoing ? null : (closed[0]?.logoutAt ?? null),
  };
}

export function attendanceDay(employeeId: string, date: string) {
  ensureMonitoringSchema();
  const policy = getAttendancePolicy();
  const monitor = getMonitorConfig();
  const now = Date.now();
  const onlineAfter = new Date(now - monitor.onlineMinutes * 60_000).toISOString();
  const idleAfter = new Date(now - monitor.idleMinutes * 60_000).toISOString();
  const db = getDb();
  const person = db.select().from(users).where(eq(users.id, employeeId)).get();
  if (!person) throw new ApiError(404, "Employee not found");
  const from = new Date(new Date(`${date}T12:00:00Z`).getTime() - 10 * 86_400_000).toISOString();
  const to = new Date(new Date(`${date}T12:00:00Z`).getTime() + 10 * 86_400_000).toISOString();
  const rows = db
    .select()
    .from(workSessions)
    .where(and(eq(workSessions.employeeId, employeeId), gte(workSessions.loginAt, from), lte(workSessions.loginAt, to)))
    .all()
    .map((row) => ({ ...row, name: person.name, email: person.email, department: person.department, jobTitle: person.jobTitle, productScope: person.productScope }));
  const onDate = rows.filter((row) => zonedParts(row.loginAt, policy.timezone)?.date === date);
  const classified = onDate.length
    ? classifyDay(onDate, policy, onlineAfter, idleAfter, now)
    : { status: policy.configured ? ("absent" as const) : ("present" as const), durationMs: 0, ongoing: false, firstLogin: null, lastLogout: null };
  const events = db
    .select()
    .from(monitoringEvents)
    .where(and(eq(monitoringEvents.employeeId, employeeId), gte(monitoringEvents.createdAt, from), lte(monitoringEvents.createdAt, to)))
    .all()
    .filter((event) => zonedParts(event.createdAt, policy.timezone)?.date === date)
    .map((event) => ({ id: event.id, at: event.createdAt, label: event.action, application: event.application, module: event.module, sessionId: event.sessionId }));
  const seen = new Set(events.map((event) => `${event.sessionId}|${event.label}`));
  for (const row of onDate) {
    if (!seen.has(`${row.id}|Logged in`)) {
      events.push({ id: `${row.id}-login`, at: row.loginAt, label: "Logged in", application: row.application, module: row.module, sessionId: row.id });
    }
    if (row.logoutAt && !events.some((event) => event.sessionId === row.id && /logged out|terminated/i.test(event.label))) {
      events.push({
        id: `${row.id}-logout`,
        at: row.logoutAt,
        label: row.status === "terminated" ? "Session terminated by an admin" : "Logged out",
        application: row.application,
        module: row.module,
        sessionId: row.id,
      });
    }
    events.push({
      id: `${row.id}-heartbeat`,
      at: row.lastHeartbeatAt,
      label: "Last heartbeat recorded",
      application: row.application,
      module: row.module,
      sessionId: row.id,
    });
  }
  events.sort((a, b) => a.at.localeCompare(b.at));
  const start = weekStart(date);
  const week = Array.from({ length: 7 }, (_, index) => {
    const day = addDays(start, index);
    const matching = rows.filter((row) => zonedParts(row.loginAt, policy.timezone)?.date === day);
    if (!matching.length) {
      return { date: day, status: policy.configured && policy.workDays.includes(weekdayOf(day)) ? "absent" : "none" };
    }
    return { date: day, status: classifyDay(matching, policy, onlineAfter, idleAfter, now).status };
  });
  return {
    employee: {
      id: person.id,
      name: person.name,
      email: person.email,
      department: person.department,
      jobTitle: person.jobTitle,
      productScope: person.productScope,
      role: person.role,
    },
    date,
    policyConfigured: policy.configured,
    timezone: policy.timezone,
    summary: classified.status === "present" && !onDate.length ? { ...classified, status: "none" as const } : classified,
    sessions: onDate.map((row) => {
      const status = sessionStatusOf(row, onlineAfter, idleAfter);
      return {
        id: row.id,
        application: row.application,
        module: row.module,
        loginAt: row.loginAt,
        logoutAt: row.logoutAt,
        lastHeartbeatAt: row.lastHeartbeatAt,
        lastActiveAt: row.lastActiveAt,
        durationMs: Math.max(0, intervalEnd(row, status, now) - new Date(row.loginAt).getTime()),
        ongoing: !row.logoutAt && (status === "active" || status === "idle"),
        status,
        device: row.device,
        browser: row.browser,
        os: row.os,
        ipAddress: row.ipAddress,
      };
    }),
    timeline: events,
    week,
    location: null as string | null,
  };
}
