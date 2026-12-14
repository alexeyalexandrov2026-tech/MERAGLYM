/** A project with no commit or release for this many years counts as abandoned. */
export const STALE_YEARS = 3;

/**
 * Archived, or not touched for STALE_YEARS: such tools are hidden in a
 * category unless the reader asks for them. `lastActivity` is an ISO date.
 */
export function isStale(
  node: { archived: boolean | null; lastActivity: string | null },
  now: Date = new Date(),
): boolean {
  if (node.archived) return true;
  if (!node.lastActivity) return false;
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - STALE_YEARS);
  return node.lastActivity < cutoff.toISOString().slice(0, 10);
}
