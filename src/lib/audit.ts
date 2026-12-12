/**
 * The audit log: who did what, when, from which address, in which case.
 *
 * Entries name objects by id (job 12, entity 7) and record what was done, not
 * the personal data itself: a job's target stays in the job, which the
 * retention pass clears after DATA_RETENTION_DAYS, while audit entries are kept
 * for AUDIT_RETENTION_DAYS (python/meraglym/etl/worker.py, purge_expired).
 */
import type { Prisma } from "@prisma/client";
import { clientKey } from "./jobsAuth";
import type { Principal } from "./roles";

export type AuditEntry = {
  /** Dotted verb, e.g. "job.create", "job.result.view", "case.update", "access.denied". */
  action: string;
  objectType?: string;
  objectId?: string | number | null;
  caseId?: number | null;
  details?: Record<string, unknown>;
};

export type AuditActor = Pick<Principal, "id" | "email" | "role"> | { id: null; email: string | null; role: null };

/** The row written for one entry; exported for tests. */
export function auditRow(actor: AuditActor | null, request: Request | null, entry: AuditEntry) {
  return {
    actorId: actor?.id ?? null,
    actorEmail: actor?.email ?? null,
    actorRole: actor?.role ?? null,
    action: entry.action,
    objectType: entry.objectType ?? null,
    objectId: entry.objectId === undefined || entry.objectId === null ? null : String(entry.objectId),
    caseId: entry.caseId ?? null,
    ip: request ? clientKey(request) : null,
    details: (entry.details ?? undefined) as Prisma.InputJsonValue | undefined,
  };
}

type AuditStore = { auditLog: { create(args: { data: ReturnType<typeof auditRow> }): Promise<unknown> } };

/**
 * Write one entry. Callers that change or reveal data await it (and fail the
 * request if it fails), so nothing happens without a trace; pass a transaction
 * client to commit it together with the change.
 */
export async function writeAudit(
  db: AuditStore | { auditLog: unknown },
  actor: AuditActor | null,
  request: Request | null,
  entry: AuditEntry,
): Promise<void> {
  await (db as AuditStore).auditLog.create({ data: auditRow(actor, request, entry) });
}
