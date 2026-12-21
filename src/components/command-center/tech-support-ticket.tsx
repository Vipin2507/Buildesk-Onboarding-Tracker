import { SupportTicketDetailPage } from "@/components/support/support-ticket-detail";

export function TechSupportTicketPage({ ticketId }: { ticketId: string }) {
  return <SupportTicketDetailPage ticketId={ticketId} desk="tech" />;
}
