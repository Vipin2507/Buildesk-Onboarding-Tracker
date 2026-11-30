import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { AttendancePage } from "@/components/command-center/attendance-sessions";

const text = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
  });

const attendanceSearchSchema = z.object({
  tab: z.enum(["attendance", "sessions"]).optional(),
  range: z.enum(["today", "yesterday", "week", "7d", "month", "30d", "custom"]).optional(),
  from: text,
  to: text,
  app: z.enum(["all", "erp", "crm"]).optional(),
  q: text,
  department: text,
  designation: text,
  status: z.enum(["all", "attended", "present", "late", "absent", "half", "incomplete"]).optional(),
  sessionStatus: z.enum(["all", "open", "active", "idle", "stale", "ended", "terminated", "abnormal", "problem"]).optional(),
  device: text,
  duration: z.enum(["all", "lt4", "h4", "h6", "gt8"]).optional(),
  presence: z.enum(["all", "online", "offline"]).optional(),
  grain: z.enum(["day", "week", "month"]).optional(),
  sort: z.enum(["name", "login", "duration", "status", "sessions"]).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(0).optional(),
});

export const Route = createFileRoute("/admin/attendance")({
  validateSearch: (search) => attendanceSearchSchema.parse(search),
  component: AttendancePage,
});
