function uniqueIds(values: unknown[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const id = value.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

export function parseAssigneeIdsJson(raw: unknown): string[] {
  if (Array.isArray(raw)) return uniqueIds(raw);
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? uniqueIds(parsed) : [];
  } catch {
    return [];
  }
}

/** Prefer the stored list; fall back to the legacy single assignee. */
export function normalizeAssigneeIds(ids: unknown, primary?: string | null): string[] {
  const fromList = parseAssigneeIdsJson(ids);
  if (fromList.length > 0) return fromList;
  return uniqueIds([primary]);
}

export function primaryAssigneeId(ids: string[]): string | undefined {
  return ids[0];
}

export function serializeAssigneeIds(ids: string[]): string {
  return JSON.stringify(uniqueIds(ids));
}

export function ticketSupportAssigneeIds(ticket: {
  assignedUserId?: string | null;
  assignedUserIds?: string[] | null;
  assignedUserIdsJson?: string | null;
}): string[] {
  return normalizeAssigneeIds(ticket.assignedUserIds ?? ticket.assignedUserIdsJson, ticket.assignedUserId);
}

export function designTicketAssigneeIds(ticket: {
  assigneeId?: string | null;
  assigneeIds?: string[] | null;
  assigneeIdsJson?: string | null;
}): string[] {
  return normalizeAssigneeIds(ticket.assigneeIds ?? ticket.assigneeIdsJson, ticket.assigneeId);
}

export function ticketHasAssignee(
  ticket: {
    assignedUserId?: string | null;
    assignedUserIds?: string[] | null;
    assignedUserIdsJson?: string | null;
  },
  userId: string | undefined,
) {
  if (!userId) return false;
  return ticketSupportAssigneeIds(ticket).includes(userId);
}

export function formatAssigneeNames(
  ids: string[],
  lookup: (id: string) => string | undefined,
): string {
  return ids
    .map((id) => lookup(id)?.trim())
    .filter((name): name is string => Boolean(name))
    .join(", ");
}
