type SyncRow = {
  id: string;
  updatedAt: string;
  createdAt?: string;
};

/** Keep a newer local ticket while its save is still in flight, and drop remote-deleted rows. */
export function mergeRemoteTicketsByUpdatedAt<T extends SyncRow>(
  local: T[],
  remote: T[],
  keepLocalOnlyMs = 20_000,
): T[] {
  const now = Date.now();
  const localById = new Map(local.map((row) => [row.id, row]));
  const remoteIds = new Set(remote.map((row) => row.id));
  const merged = remote.map((remoteRow) => {
    const localRow = localById.get(remoteRow.id);
    if (localRow && localRow.updatedAt > remoteRow.updatedAt) return localRow;
    return remoteRow;
  });
  for (const localRow of local) {
    if (remoteIds.has(localRow.id)) continue;
    const created = Date.parse(localRow.createdAt ?? localRow.updatedAt);
    if (Number.isFinite(created) && now - created < keepLocalOnlyMs) {
      merged.unshift(localRow);
    }
  }
  return merged;
}
