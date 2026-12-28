import type { Timestamps } from "./common";

export type UserRole = string;

/** Built-in role keys shipped with the platform */
export type SystemUserRole = "Admin" | "Manager" | "Viewer";

/** Which product shell the user lands in after login */
export type ProductScope = "erp" | "crm";

export type User = Timestamps & {
  id: string;
  name: string;
  /** Sign-in / login email */
  email: string;
  /** Work inbox for CRM automation & executive notifications */
  workEmail?: string;
  role: UserRole;
  active: boolean;
  /** erp = Buildesk tracker; crm = separate CRM product */
  productScope?: ProductScope;
  /** Command Center user directory. Only the seeded owner has this. */
  platformOwner?: boolean;
  /** Tech-team login limited to the Command Center support desk. */
  techDesk?: boolean;
  /** Tech admin sees every Support Desk ticket. */
  techAdmin?: boolean;
  /** Data URL or remote URL for avatar. */
  avatarUrl?: string;
  phone?: string;
  jobTitle?: string;
  department?: string;
  timezone?: string;
  bio?: string;
  notifyEmail?: boolean;
  notifyInApp?: boolean;
};
