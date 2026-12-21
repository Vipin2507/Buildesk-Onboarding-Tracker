import { createFileRoute } from "@tanstack/react-router";

import { AdminAutomationPage } from "@/components/command-center/admin-automation-page";

export const Route = createFileRoute("/admin/automation")({
  component: AdminAutomationPage,
});
