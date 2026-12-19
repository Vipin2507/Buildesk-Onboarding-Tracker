import { createFileRoute } from "@tanstack/react-router";

import { TechSupportTicketPage } from "@/components/command-center/tech-support-ticket";

export const Route = createFileRoute("/admin/support/$ticketId")({
  component: TechSupportTicketRoute,
});

function TechSupportTicketRoute() {
  const { ticketId } = Route.useParams();
  return <TechSupportTicketPage ticketId={ticketId} />;
}
