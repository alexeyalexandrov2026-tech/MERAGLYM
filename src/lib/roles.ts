/**
 * Roles, permissions and input validation for access control. Pure functions
 * only (no database, no Next.js), so tests/roles.test.ts covers them directly;
 * src/lib/auth.ts and the API routes apply them.
 *
 *  - VIEWER:  the catalog and search (which anonymous visitors also see).
 *  - ANALYST: their own cases, the jobs in them and those jobs' results.
 *  - ADMIN:   everything, plus user management, /api/refresh and deletion.
 */

export const ROLES = ["VIEWER", "ANALYST", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = { VIEWER: 1, ANALYST: 2, ADMIN: 3 };

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Whether `role` (null: anonymous) is at least `min`. */
export function hasRole(role: Role | null | undefined, min: Role): boolean {
  if (!role) return false;
  return RANK[role] >= RANK[min];
}

/** The fixed user the admin token acts as in AUTH_MODE=token. */
export const TOKEN_ADMIN_ID = "00000000-0000-0000-0000-000000000000";
export const TOKEN_ADMIN_EMAIL = "admin-token@localhost";

export type Principal = {
  /** "user": a Supabase session or bearer JWT; "token": the shared admin token. */
  kind: "user" | "token";
  id: string;
  email: string;
  role: Role;
};

export type CaseRef = { id: number; ownerId: string; status: string };
export type JobRef = { createdById: string | null; case: { ownerId: string } | null };

/** Cases a principal may read and change: their own, or any for an admin. */
export function canAccessCase(principal: Principal, c: Pick<CaseRef, "ownerId">): boolean {
  return principal.role === "ADMIN" || (hasRole(principal.role, "ANALYST") && c.ownerId === principal.id);
}

/** Jobs a principal may see in full: ones they queued or ones in their cases; any for an admin. */
export function canViewJob(principal: Principal, job: JobRef): boolean {
  if (principal.role === "ADMIN") return true;
  if (!hasRole(principal.role, "ANALYST")) return false;
  return job.createdById === principal.id || job.case?.ownerId === principal.id;
}

export const CASE_TITLE_MIN = 3;
export const CASE_TITLE_MAX = 200;
export const LEGAL_BASIS_MIN = 10;
export const LEGAL_BASIS_MAX = 2000;

type Ok<T> = { ok: true; value: T };
type Err = { ok: false; error: string };

export type CaseInput = { title: string; legalBasis: string };

function text(value: unknown, field: string, min: number, max: number): Ok<string> | Err {
  if (typeof value !== "string") return { ok: false, error: `${field} must be a string` };
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length < min) return { ok: false, error: `${field} must be at least ${min} characters` };
  if (trimmed.length > max) return { ok: false, error: `${field} must be at most ${max} characters` };
  return { ok: true, value: trimmed };
}

/** A new case needs a title and a stated legal basis for processing personal data. */
export function validateCaseInput(body: unknown): Ok<CaseInput> | Err {
  const b = (body ?? {}) as { title?: unknown; legalBasis?: unknown };
  const title = text(b.title, "title", CASE_TITLE_MIN, CASE_TITLE_MAX);
  if (!title.ok) return title;
  const legalBasis = text(b.legalBasis, "legalBasis", LEGAL_BASIS_MIN, LEGAL_BASIS_MAX);
  if (!legalBasis.ok) return legalBasis;
  return { ok: true, value: { title: title.value, legalBasis: legalBasis.value } };
}

export type CaseUpdate = { title?: string; legalBasis?: string; status?: "OPEN" | "CLOSED" };

/** PATCH /api/cases/[id]: any subset of title, legalBasis and status. */
export function validateCaseUpdate(body: unknown): Ok<CaseUpdate> | Err {
  const b = (body ?? {}) as { title?: unknown; legalBasis?: unknown; status?: unknown };
  const update: CaseUpdate = {};
  if (b.title !== undefined) {
    const title = text(b.title, "title", CASE_TITLE_MIN, CASE_TITLE_MAX);
    if (!title.ok) return title;
    update.title = title.value;
  }
  if (b.legalBasis !== undefined) {
    const legalBasis = text(b.legalBasis, "legalBasis", LEGAL_BASIS_MIN, LEGAL_BASIS_MAX);
    if (!legalBasis.ok) return legalBasis;
    update.legalBasis = legalBasis.value;
  }
  if (b.status !== undefined) {
    if (b.status !== "OPEN" && b.status !== "CLOSED") return { ok: false, error: "status must be OPEN or CLOSED" };
    update.status = b.status;
  }
  if (Object.keys(update).length === 0) return { ok: false, error: "nothing to update" };
  return { ok: true, value: update };
}

/** A positive integer id that fits an INTEGER column, from a path or body value. */
export function parseIntId(value: unknown): number | null {
  const s = typeof value === "number" ? String(value) : value;
  if (typeof s !== "string" || !/^\d{1,10}$/.test(s)) return null;
  const id = Number(s);
  return id > 0 && id <= 2147483647 ? id : null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

export type CaseCheck =
  | { ok: true; caseId: number | null }
  | { ok: false; status: 400 | 404 | 409; error: string };

/**
 * The case a new job is filed under. A signed-in user must name one of their
 * own open cases (an admin: any open case). The admin token (AUTH_MODE=token,
 * Docker and desktop) may omit it, as before cases existed.
 */
export function checkCaseForJob(
  principal: Principal,
  rawCaseId: unknown,
  found: CaseRef | null,
): CaseCheck {
  if (rawCaseId === undefined || rawCaseId === null || rawCaseId === "") {
    if (principal.kind === "token") return { ok: true, caseId: null };
    return { ok: false, status: 400, error: "caseId is required: every job belongs to an open case" };
  }
  const caseId = parseIntId(rawCaseId);
  if (caseId === null) return { ok: false, status: 400, error: "caseId must be a positive integer" };
  // A case the principal may not see is reported as missing, not forbidden.
  if (!found || found.id !== caseId || !canAccessCase(principal, found)) {
    return { ok: false, status: 404, error: "Case not found" };
  }
  if (found.status !== "OPEN") return { ok: false, status: 409, error: "Case is closed" };
  return { ok: true, caseId };
}

/** Whether an admin may set `target` to (role, isActive) without leaving no active admin. */
export function leavesAnAdmin(
  activeAdmins: number,
  target: { role: Role; isActive: boolean },
  change: { role?: Role; isActive?: boolean },
): boolean {
  const wasActiveAdmin = target.role === "ADMIN" && target.isActive;
  const willBeActiveAdmin = (change.role ?? target.role) === "ADMIN" && (change.isActive ?? target.isActive);
  if (!wasActiveAdmin || willBeActiveAdmin) return true;
  return activeAdmins > 1;
}

/**
 * A job's result without the per-observation rows: the list endpoint shows
 * counts only; the observations (personal data) come from GET /api/jobs/[id],
 * which writes an audit entry.
 */
export function summarizeResult(result: unknown): unknown {
  if (!result || typeof result !== "object" || Array.isArray(result)) return result ?? null;
  const rest = { ...(result as Record<string, unknown>) };
  const observations = rest.observations;
  delete rest.observations;
  if (Array.isArray(observations) && typeof rest.count !== "number") rest.count = observations.length;
  return rest;
}
