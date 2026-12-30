import { isAdminRoleKey } from "@/lib/permissions";
import type { ProductScope, User } from "@/types/user";

export function isCrmUser(user: Pick<User, "productScope"> | null | undefined): boolean {
  return user?.productScope === "crm";
}

export function isTechDeskUser(
  user: Pick<User, "techDesk" | "platformOwner"> | null | undefined,
): boolean {
  return Boolean(user?.techDesk) && !user?.platformOwner;
}

/** Platform admins who should receive admin broadcasts. Tech desk logins are excluded. */
export function isNotificationAdmin(
  user: Pick<User, "role" | "techDesk" | "platformOwner"> | null | undefined,
): boolean {
  return Boolean(user) && isAdminRoleKey(user?.role) && !isTechDeskUser(user);
}

/** Tech admin sees every Support Desk ticket. */
export function isTechDeskAdmin(
  user: Pick<User, "techDesk" | "techAdmin" | "platformOwner"> | null | undefined,
): boolean {
  return isTechDeskUser(user) && Boolean(user?.techAdmin);
}

/** Tech executive sees only tickets assigned to them. */
export function isTechDeskLimitedUser(
  user: Pick<User, "techDesk" | "techAdmin" | "platformOwner"> | null | undefined,
): boolean {
  return isTechDeskUser(user) && !isTechDeskAdmin(user);
}

/** Active tech-team logins that can own Support Desk tickets. */
export function isTechDeskAssignee(
  user: Pick<User, "active" | "techDesk"> | null | undefined,
): boolean {
  return Boolean(user?.active && user.techDesk);
}

/** Executives auto-own tickets they create. Tech admins choose assignees. */
export function techDeskSelfAssignIds(
  user: Pick<User, "id" | "techDesk" | "techAdmin" | "platformOwner"> | null | undefined,
): string[] | undefined {
  if (!user?.id || !isTechDeskLimitedUser(user)) return undefined;
  return [user.id];
}

export function homePathForUser(
  user: Pick<User, "productScope" | "techDesk" | "platformOwner"> | null | undefined,
): "/" | "/crm" | "/admin/support" {
  if (isTechDeskUser(user)) return "/admin/support";
  return isCrmUser(user) ? "/crm" : "/";
}

export function productScopeOf(user: Pick<User, "productScope"> | null | undefined): ProductScope {
  return user?.productScope === "crm" ? "crm" : "erp";
}
