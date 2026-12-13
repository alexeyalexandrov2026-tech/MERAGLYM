/**
 * A failed job keeps its error in Job.error. Transient failures carry the
 * Python traceback after the first line (python/meraglym/etl/worker.py), which
 * names server paths and could quote exception text from third-party tools.
 */

/** The first line of a job error, its message, capped at 500 characters. */
export function errorSummary(error: string | null): string | null {
  if (!error) return error;
  const line = error.split("\n", 1)[0].trim();
  return line.length > 500 ? `${line.slice(0, 500)}…` : line;
}
