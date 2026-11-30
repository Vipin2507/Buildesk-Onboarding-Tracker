import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { ActivityPage } from "@/components/command-center/live-activity";

const optionalText = z
  .string()
  .optional()
  .transform((value) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
  });

const activitySearchSchema = z.object({
  app: z.enum(["all", "erp", "crm", "admin"]).optional(),
  category: z.enum(["all", "auth", "navigation", "security", "login"]).optional(),
  outcome: z.enum(["all", "success", "failed", "warning"]).optional(),
  range: z.enum(["15m", "1h", "today", "yesterday", "7d", "30d", "custom"]).optional(),
  employee: optionalText,
  module: optionalText,
  q: optionalText,
  from: optionalText,
  to: optionalText,
  page: z.coerce.number().int().min(0).optional(),
});

export const Route = createFileRoute("/admin/activity")({
  validateSearch: (search) => activitySearchSchema.parse(search),
  component: ActivityPage,
});
