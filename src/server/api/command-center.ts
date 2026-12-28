import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { ApiError, requireUser, resultErr, resultOk } from "@/server/auth/session";
import {
  attendanceCenter,
  attendanceDay,
  getAttendancePolicy,
  saveAttendancePolicy,
} from "@/server/lib/attendance";
import {
  buildOverview,
  crmSummary,
  employeeDetail,
  erpSummary,
  getMonitorConfig,
  heartbeat,
  listAudit,
  listDirectoryUsers,
  employeeIntelligence,
  listEmployees,
  listEvents,
  liveActivity,
  monitoringEventDetail,
  listSecurity,
  listSessions,
  recordNavigation,
  requireAdmin,
  removeDirectoryUser,
  requirePlatformOwner,
  reviewSecurity,
  saveDirectoryUser,
  saveMonitorConfig,
  searchCommandCenter,
  systemHealth,
  terminateWorkSession,
  usageSplit,
  workSummary,
} from "@/server/lib/command-center";
import {
  checkTechDeskAutomationHealth,
  getTechDeskAutomation,
  getTechDeskChannelStatus,
  listTechDeskUsers,
  removeTechDeskUser,
  saveTechDeskAutomation,
  saveTechDeskUser,
  saveTechDeskWebhooks,
  testTechDeskChannel,
} from "@/server/lib/tech-desk";
import {
  createAnalystApiKey,
  deleteAnalystApiKey,
  getAnalystApiKey,
  listAnalystApiKeys,
  rotateAnalystApiKey,
  updateAnalystApiKey,
} from "@/server/lib/analyst-api";

const rangeInput = z.object({
  from: z.string().min(4),
  to: z.string().min(4),
  app: z.enum(["all", "erp", "crm", "admin"]).default("all"),
});

function guard<T>(fn: () => T) {
  try {
    return resultOk(fn());
  } catch (error) {
    if (error instanceof ApiError) return resultErr(error.message);
    throw error;
  }
}

export const monitoringHeartbeat = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ application: z.string(), module: z.string() }).parse(data),
  )
  .handler(async ({ data }) => {
    try {
      const user = requireUser();
      return resultOk(heartbeat(user, data.application, data.module));
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

export const monitoringNavigation = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ application: z.string(), module: z.string().min(1) }).parse(data),
  )
  .handler(async ({ data }) => {
    try {
      const user = requireUser();
      recordNavigation(user, data.application, data.module);
      return resultOk(true);
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

export const adminOverview = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) =>
    guard(() => (requireAdmin(), buildOverview(data.from, data.to, data.app))),
  );

export const adminEmployeeIntelligence = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) =>
    guard(() => (requireAdmin(), employeeIntelligence(data.from, data.to, data.app))),
  );

export const adminEmployees = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z
      .object({
        q: z.string().optional(),
        app: z.enum(["all", "erp", "crm", "admin"]).optional(),
        status: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => guard(() => (requireAdmin(), listEmployees(data))));

export const adminEmployee = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.extend({ id: z.string() }).parse(data))
  .handler(async ({ data }) =>
    guard(() => (requireAdmin(), employeeDetail(data.id, data.from, data.to))),
  );

const liveInput = rangeInput.extend({
  category: z.enum(["all", "auth", "navigation", "security", "login"]).optional(),
  employeeId: z.string().optional(),
  module: z.string().optional(),
  outcome: z.enum(["all", "success", "failed", "warning"]).optional(),
  q: z.string().optional(),
  limit: z.number().optional(),
  offset: z.number().optional(),
});

export const adminLiveActivity = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => liveInput.parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), liveActivity(data))));

export const adminMonitoringEvent = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), monitoringEventDetail(data.id))));

export const adminEvents = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    rangeInput
      .extend({
        employeeId: z.string().optional(),
        eventType: z.string().optional(),
        q: z.string().optional(),
        limit: z.number().optional(),
        offset: z.number().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => guard(() => (requireAdmin(), listEvents(data))));

const attendanceInput = z.object({
  from: z.string().min(4),
  to: z.string().min(4),
  app: z.enum(["all", "erp", "crm"]).optional(),
  q: z.string().optional(),
  department: z.string().optional(),
  designation: z.string().optional(),
  device: z.string().optional(),
  attendanceStatus: z.enum(["all", "attended", "present", "late", "absent", "half", "incomplete"]).optional(),
  sessionStatus: z.enum(["all", "open", "active", "idle", "stale", "ended", "terminated", "abnormal", "problem"]).optional(),
  presence: z.enum(["all", "online", "offline"]).optional(),
  duration: z.enum(["all", "lt4", "h4", "h6", "gt8"]).optional(),
  grain: z.enum(["day", "week", "month"]).optional(),
  sort: z.enum(["name", "login", "duration", "status", "sessions"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.number().optional(),
  pageSize: z.number().optional(),
  export: z.boolean().optional(),
});

export const adminAttendance = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => attendanceInput.parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), attendanceCenter(data))));

export const adminAttendanceDay = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) =>
    z.object({ employeeId: z.string().min(1), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(data),
  )
  .handler(async ({ data }) => guard(() => (requireAdmin(), attendanceDay(data.employeeId, data.date))));

export const adminAttendancePolicy = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => (requireAdmin(), getAttendancePolicy())),
);

export const adminSaveAttendancePolicy = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        timezone: z.string().min(1),
        expectedLogin: z.string().regex(/^\d{2}:\d{2}$/),
        graceMinutes: z.number(),
        halfDayMinutes: z.number(),
        fullDayMinutes: z.number(),
        standardMinutes: z.number(),
        workDays: z.array(z.number().int().min(0).max(6)).min(1),
      })
      .parse(data),
  )
  .handler(async ({ data }) => guard(() => saveAttendancePolicy(requireAdmin(), data)));

export const adminSessions = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.extend({ q: z.string().optional() }).parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), listSessions(data))));

export const adminTerminateSession = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ sessionId: z.string() }).parse(data))
  .handler(async ({ data }) =>
    guard(() => (terminateWorkSession(requireAdmin(), data.sessionId), true)),
  );

export const adminWork = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) =>
    guard(() => (requireAdmin(), workSummary(data.from, data.to, data.app))),
  );

export const adminErp = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), erpSummary(data.from, data.to))));

export const adminCrm = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), crmSummary(data.from, data.to))));

export const adminSecurity = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), listSecurity(data.from, data.to))));

export const adminReviewSecurity = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string(),
        status: z.enum(["open", "reviewing", "resolved"]),
        notes: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) =>
    guard(() => (reviewSecurity(requireAdmin(), data.id, data.status, data.notes), true)),
  );

export const adminAudit = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), listAudit(data.from, data.to))));

export const adminUsage = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => rangeInput.parse(data))
  .handler(async ({ data }) =>
    guard(() => (requireAdmin(), usageSplit(data.from, data.to, data.app))),
  );

export const adminHealth = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => (requireAdmin(), systemHealth())),
);

export const adminSearch = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ q: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => guard(() => (requireAdmin(), searchCommandCenter(data.q))));

export const adminSettings = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => (requireAdmin(), getMonitorConfig())),
);

export const adminSaveSettings = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        heartbeatSeconds: z.number(),
        onlineMinutes: z.number(),
        idleMinutes: z.number(),
        retentionDays: z.number(),
        failedLoginThreshold: z.number(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => guard(() => saveMonitorConfig(requireAdmin(), data)));

export const adminDirectory = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => (requirePlatformOwner(), listDirectoryUsers())),
);

const directoryUserInput = z.object({
  id: z.string().optional(),
  name: z.string().min(2),
  email: z.string().email(),
  role: z.enum(["Admin", "Manager", "Viewer"]),
  productScope: z.enum(["erp", "crm"]),
  active: z.boolean(),
  phone: z.string().optional(),
  jobTitle: z.string().optional(),
  department: z.string().optional(),
  password: z.string().optional(),
});

export const adminSaveDirectoryUser = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => directoryUserInput.parse(data))
  .handler(async ({ data }) => {
    try {
      const saved = await saveDirectoryUser({
        ...data,
        password: data.password?.trim() ? data.password : undefined,
      });
      return resultOk(saved);
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

export const adminDeleteDirectoryUser = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => guard(() => removeDirectoryUser(data.id)));

export const adminTechDeskUsers = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => listTechDeskUsers()),
);

export const adminTechDeskAutomation = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => (requirePlatformOwner(), getTechDeskAutomation())),
);

export const adminTechDeskChannelStatus = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => getTechDeskChannelStatus()),
);

export const adminSaveTechDeskWebhooks = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        automationsEnabled: z.boolean(),
        n8nWebhookBase: z.string(),
        emailEnabled: z.boolean(),
        emailCc: z.string().optional(),
        wahaApiUrl: z.string(),
        wahaApiKey: z.string(),
        wahaSessionName: z.string(),
        wahaEnabled: z.boolean(),
        healthHttpMethod: z.enum(["GET", "POST"]),
      })
      .parse(data),
  )
  .handler(async ({ data }) => guard(() => saveTechDeskWebhooks(data)));

export const adminTechDeskHealthCheck = createServerFn({ method: "POST" }).handler(async () => {
  try {
    return resultOk(await checkTechDeskAutomationHealth());
  } catch (error) {
    if (error instanceof ApiError) return resultErr(error.message);
    throw error;
  }
});

export const adminTestTechDeskChannel = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z.object({ channel: z.enum(["email", "whatsapp"]), to: z.string().min(3) }).parse(data),
  )
  .handler(async ({ data }) => {
    try {
      return resultOk(await testTechDeskChannel(data));
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

const techDeskUserInput = z.object({
  id: z.string().optional(),
  name: z.string().min(2),
  email: z.string().email(),
  workEmail: z.string().email().optional().or(z.literal("")),
  phone: z.string().optional(),
  active: z.boolean(),
  techAdmin: z.boolean().optional(),
  password: z.string().optional(),
});

export const adminSaveTechDeskUser = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => techDeskUserInput.parse(data))
  .handler(async ({ data }) => {
    try {
      const saved = await saveTechDeskUser({
        ...data,
        workEmail: data.workEmail?.trim() ? data.workEmail : undefined,
        password: data.password?.trim() ? data.password : undefined,
      });
      return resultOk(saved);
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

export const adminDeleteTechDeskUser = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => guard(() => removeTechDeskUser(data.id)));

export const adminSaveTechDeskAutomation = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        emailOnCreate: z.boolean(),
        emailOnAssign: z.boolean(),
        emailOnUpdate: z.boolean(),
        emailOnClose: z.boolean(),
        whatsappOnAssign: z.boolean().optional(),
        extraEmails: z.array(z.string()),
        assignEmailSubject: z.string().optional(),
        assignEmailBody: z.string().optional(),
        assignWhatsappBody: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => guard(() => saveTechDeskAutomation(data)));

export const adminAnalystApiKeys = createServerFn({ method: "GET" }).handler(async () =>
  guard(() => listAnalystApiKeys()),
);

export const adminAnalystApiKey = createServerFn({ method: "GET" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => guard(() => getAnalystApiKey(data.id)));

export const adminCreateAnalystApiKey = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        name: z.string().min(2),
        analystName: z.string().min(2),
        analystEmail: z.string().email(),
        scopes: z.array(z.enum(["crm_payments", "erp_payments"])).min(1),
        expiresAt: z.string().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    try {
      return resultOk(createAnalystApiKey(data));
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

export const adminUpdateAnalystApiKey = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) =>
    z
      .object({
        id: z.string(),
        name: z.string().min(2).optional(),
        analystName: z.string().min(2).optional(),
        analystEmail: z.string().email().optional(),
        scopes: z.array(z.enum(["crm_payments", "erp_payments"])).min(1).optional(),
        active: z.boolean().optional(),
        expiresAt: z.string().nullable().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    try {
      const { id, ...patch } = data;
      return resultOk(updateAnalystApiKey(id, patch));
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

export const adminRotateAnalystApiKey = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => {
    try {
      return resultOk(rotateAnalystApiKey(data.id));
    } catch (error) {
      if (error instanceof ApiError) return resultErr(error.message);
      throw error;
    }
  });

export const adminDeleteAnalystApiKey = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => z.object({ id: z.string() }).parse(data))
  .handler(async ({ data }) => guard(() => deleteAnalystApiKey(data.id)));
