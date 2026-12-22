import type { Timestamps } from "./common";

export type TicketType =
  | "Bug"
  | "Feature Request"
  | "Customization"
  | "Enhancement"
  | "Requirement"
  | "Other";
export type TicketPriority = "Critical" | "High" | "Medium" | "Low";
export type TicketStatus =
  | "Open"
  | "Pending"
  | "Resolved"
  | "New"
  | "Assigned"
  | "In Progress"
  | "QA"
  | "Ready for Release"
  | "Released"
  | "Closed";

export type Ticket = Timestamps & {
  id: string;
  type: TicketType;
  title: string;
  priority: TicketPriority;
  status: TicketStatus;
  raisedOn: string;
  eta: string;
  developerId: string;
  companyId: string;
  projectId: string;
  description: string;
  /** Design / Ticket Tracking ticket id this Support Desk ticket was cloned from. */
  sourceDesignTicketId?: string;
  /** Primary internal owner. Kept in sync with the first entry of assignedUserIds. */
  assignedUserId?: string;
  /** All internal owners for this Support Desk ticket. */
  assignedUserIds?: string[];
  actionTaken?: string;
  backendAssigned: boolean;
  backendAssigneeId?: string;
  backendForwardedAt?: string;
  resolutionStatus: "Resolved" | "Not Resolved";
  resolutionAt?: string;
  /** Timestamp of the latest ETA revision. */
  etaRevisedAt?: string;
  resolutionNotes?: string;
};

export type TicketActivity = {
  id: string;
  ticketId: string;
  eventType: string;
  actorUserId?: string;
  actorName: string;
  remark?: string;
  oldValuesJson?: string;
  newValuesJson?: string;
  createdAt: string;
};
