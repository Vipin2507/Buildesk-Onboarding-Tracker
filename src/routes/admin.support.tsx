import { createFileRoute } from "@tanstack/react-router";

import { TechSupportLayout } from "@/components/command-center/tech-support-desk";

export const Route = createFileRoute("/admin/support")({
  component: TechSupportLayout,
});
