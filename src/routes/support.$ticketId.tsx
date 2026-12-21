import { createFileRoute } from "@tanstack/react-router";

import { SupportTicketDetailPage } from "@/components/support/support-ticket-detail";

export const Route = createFileRoute("/support/$ticketId")({
  component: TicketDetail,
});

function TicketDetail() {
  const { ticketId } = Route.useParams();
  return <SupportTicketDetailPage ticketId={ticketId} desk="erp" />;
}
