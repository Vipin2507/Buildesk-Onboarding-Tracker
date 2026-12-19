import { Outlet, createFileRoute, useChildMatches } from "@tanstack/react-router";

import { SettingsPage } from "@/components/command-center/pages";

export const Route = createFileRoute("/admin/settings")({
  component: AdminSettingsRoute,
});

function AdminSettingsRoute() {
  const childMatches = useChildMatches();
  if (childMatches.length > 0) return <Outlet />;
  return <SettingsPage />;
}
