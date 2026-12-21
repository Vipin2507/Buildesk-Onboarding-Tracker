import { createFileRoute } from "@tanstack/react-router";

import { SupportTicketDetailPage } from "@/components/support/support-ticket-detail";

export const Route = createFileRoute("/crm/support/$ticketId")({
  component: CrmSupportTicketDetail,
});

function CrmSupportTicketDetail() {
  const { ticketId } = Route.useParams();
  return <SupportTicketDetailPage ticketId={ticketId} desk="crm" />;
}
