/** A project with no commit or release for this many years counts as abandoned. */
export const STALE_YEARS = 3;

/** Source statuses meaning the tool no longer works as listed. */
const DEAD_STATUSES = new Set(["down", "defunct"]);

/**
 * Archived, not touched for STALE_YEARS, or marked deprecated/down/defunct by
 * its source: such tools are hidden in a category unless the reader asks for
 * them. `lastActivity` is an ISO date.
 */
export function isStale(
  node: {
    archived: boolean | null;
    lastActivity: string | null;
    deprecated?: boolean | null;
    status?: string | null;
  },
  now: Date = new Date(),
): boolean {
  if (node.archived || node.deprecated) return true;
  if (node.status && DEAD_STATUSES.has(node.status)) return true;
  if (!node.lastActivity) return false;
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - STALE_YEARS);
  return node.lastActivity < cutoff.toISOString().slice(0, 10);
}
