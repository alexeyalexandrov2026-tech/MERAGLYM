/**
 * Which cases and jobs an actor may see, and validation of case input.
 *
 * An ANALYST sees the cases they own and the jobs they queued; an ADMIN (a
 * Supabase account with that role, or the admin token) sees all of them.
 */
import type { Actor } from "./auth";

export const CASE_STATUSES = ["OPEN", "CLOSED"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

const TITLE_MIN = 3;
const TITLE_MAX = 200;
const BASIS_MIN = 10;
const BASIS_MAX = 2000;

/** A positive integer id from a path segment or a JSON value, else null. */
export function parseId(raw: unknown): number | null {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^[1-9][0-9]{0,9}$/.test(text)) return null;
  const id = Number(text);
  return id <= 2_147_483_647 ? id : null;
}

export type CaseInput = { title: string; legalBasis: string };

/**
 * A new case needs a title and the legal basis for collecting data about its
 * subject (a contract, a court order, consent, a legitimate interest…).
 */
export function parseCaseInput(body: unknown): { ok: true; value: CaseInput } | { ok: false; error: string } {
  const { title, legalBasis } = (body ?? {}) as { title?: unknown; legalBasis?: unknown };
  if (typeof title !== "string" || title.trim().length < TITLE_MIN || title.trim().length > TITLE_MAX) {
    return { ok: false, error: `title must be ${TITLE_MIN} to ${TITLE_MAX} characters` };
  }
  if (
    typeof legalBasis !== "string" ||
    legalBasis.trim().length < BASIS_MIN ||
    legalBasis.trim().length > BASIS_MAX
  ) {
    return {
      ok: false,
      error: `legalBasis must be ${BASIS_MIN} to ${BASIS_MAX} characters: state why collecting this data is lawful`,
    };
  }
  return { ok: true, value: { title: title.trim(), legalBasis: legalBasis.trim() } };
}

export function isAdmin(actor: Actor): boolean {
  return actor.role === "ADMIN";
}

/** Prisma `where` for the cases `actor` may see. */
export function caseScope(actor: Actor): { ownerId?: string } {
  return isAdmin(actor) || actor.kind === "token" ? {} : { ownerId: actor.userId };
}

/** Prisma `where` for the jobs `actor` may see. */
export function jobScope(actor: Actor): { createdById?: string } {
  return isAdmin(actor) || actor.kind === "token" ? {} : { createdById: actor.userId };
}

export function canManageCase(actor: Actor, ownerId: string | null): boolean {
  return isAdmin(actor) || (actor.kind === "user" && ownerId === actor.userId);
}

/**
 * Why `actor` may not queue a job in this case, or null if they may. A job
 * must name an open case the actor manages; with the admin token the case
 * may be left out, as before cases existed.
 */
export function caseProblemForJob(
  actor: Actor,
  caseId: number | null,
  found: { ownerId: string | null; status: string } | null,
): { status: 400 | 403 | 404 | 409; error: string } | null {
  if (caseId === null) {
    return actor.kind === "token" ? null : { status: 400, error: "caseId is required: queue jobs inside a case" };
  }
  if (!found || !canManageCase(actor, found.ownerId)) return { status: 404, error: "Case not found" };
  if (found.status !== "OPEN") return { status: 409, error: "Case is closed" };
  return null;
}
