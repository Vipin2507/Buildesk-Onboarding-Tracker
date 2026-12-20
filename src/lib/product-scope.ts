import type { ProductScope, User } from "@/types/user";

export function isCrmUser(user: Pick<User, "productScope"> | null | undefined): boolean {
  return user?.productScope === "crm";
}

export function isTechDeskUser(
  user: Pick<User, "techDesk" | "platformOwner"> | null | undefined,
): boolean {
  return Boolean(user?.techDesk) && !user?.platformOwner;
}

/** Active tech-team logins that can own Support Desk tickets. */
export function isTechDeskAssignee(
  user: Pick<User, "active" | "techDesk"> | null | undefined,
): boolean {
  return Boolean(user?.active && user.techDesk);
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
