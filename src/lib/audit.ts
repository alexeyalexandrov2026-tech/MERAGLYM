/**
 * The audit log: who did what to which record, when, and from where.
 *
 * Entries are written before personal data is returned, and in the same
 * transaction as the change they record, so a failed write fails the request
 * rather than leaving an unlogged action. The worker deletes entries older
 * than AUDIT_RETENTION_DAYS (python/meraglym/etl/worker.py, purge_expired).
 */
import type { Prisma } from "@prisma/client";
import type { Actor } from "./auth";
import { clientKey } from "./jobsAuth";

export type AuditAction =
  | "job.create"
  | "job.view_result"
  | "case.create"
  | "case.close"
  | "case.reopen"
  | "user.update"
  | "entity.delete"
  | "entity.search"
  | "entity.view"
  | "entity.graph"
  | "catalog.refresh";

export type AuditEntry = {
  action: AuditAction;
  targetType?: string;
  targetId?: string | number;
  caseId?: number | null;
  details?: Prisma.InputJsonValue;
};

/** The row to insert into AuditLog for `entry`. */
export function auditRow(request: Request, actor: Actor, entry: AuditEntry): Prisma.AuditLogCreateInput {
  return {
    actorId: actor.userId,
    actorEmail: actor.kind === "token" ? "admin-token" : actor.email,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId === undefined ? null : String(entry.targetId),
    caseId: entry.caseId ?? null,
    ip: clientKey(request),
    details: entry.details,
  };
}

/** Writes one entry with `db` (a Prisma client or transaction). */
export async function writeAudit(
  db: { auditLog: { create(args: { data: Prisma.AuditLogCreateInput }): Promise<unknown> } },
  request: Request,
  actor: Actor,
  entry: AuditEntry,
): Promise<void> {
  await db.auditLog.create({ data: auditRow(request, actor, entry) });
}
