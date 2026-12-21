import { createFileRoute } from "@tanstack/react-router";

import { AdminAutomationPage } from "@/components/command-center/admin-automation-page";

const TABS = ["overview", "rules", "webhooks"] as const;

export const Route = createFileRoute("/admin/automation")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: TABS.includes(search.tab as (typeof TABS)[number])
      ? (search.tab as (typeof TABS)[number])
      : ("overview" as const),
  }),
  component: AdminAutomationPage,
});
