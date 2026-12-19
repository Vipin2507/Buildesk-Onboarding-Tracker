import { createFileRoute } from "@tanstack/react-router";

import { ApiKeyDetailPage } from "@/components/command-center/api-key-detail";

export const Route = createFileRoute("/admin/settings/api/$keyId")({
  component: ApiKeyDetailRoute,
});

function ApiKeyDetailRoute() {
  const { keyId } = Route.useParams();
  return <ApiKeyDetailPage keyId={keyId} />;
}
