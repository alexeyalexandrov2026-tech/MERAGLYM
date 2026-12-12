import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canAccessCase,
  canViewJob,
  checkCaseForJob,
  hasRole,
  isRole,
  leavesAnAdmin,
  parseIntId,
  summarizeResult,
  TOKEN_ADMIN_ID,
  validateCaseInput,
  validateCaseUpdate,
  type Principal,
} from "../src/lib/roles";

// Synthetic users only.
const VIEWER: Principal = { kind: "user", id: "aaaaaaaa-0000-4000-8000-000000000001", email: "viewer@example.test", role: "VIEWER" };
const ANALYST: Principal = { kind: "user", id: "aaaaaaaa-0000-4000-8000-000000000002", email: "analyst@example.test", role: "ANALYST" };
const OTHER: Principal = { kind: "user", id: "aaaaaaaa-0000-4000-8000-000000000003", email: "other@example.test", role: "ANALYST" };
const ADMIN: Principal = { kind: "user", id: "aaaaaaaa-0000-4000-8000-000000000004", email: "admin@example.test", role: "ADMIN" };
const TOKEN: Principal = { kind: "token", id: TOKEN_ADMIN_ID, email: "admin-token@localhost", role: "ADMIN" };

test("roles are ordered VIEWER < ANALYST < ADMIN; anonymous has none", () => {
  assert.equal(hasRole("VIEWER", "VIEWER"), true);
  assert.equal(hasRole("VIEWER", "ANALYST"), false);
  assert.equal(hasRole("ANALYST", "VIEWER"), true);
  assert.equal(hasRole("ANALYST", "ADMIN"), false);
  assert.equal(hasRole("ADMIN", "ANALYST"), true);
  assert.equal(hasRole(null, "VIEWER"), false);
  assert.equal(hasRole(undefined, "VIEWER"), false);
  assert.equal(isRole("ADMIN"), true);
  assert.equal(isRole("admin"), false);
  assert.equal(isRole("ROOT"), false);
});

test("an analyst reaches only their own cases and jobs; an admin reaches all; a viewer none", () => {
  const own = { ownerId: ANALYST.id };
  const foreign = { ownerId: OTHER.id };
  assert.equal(canAccessCase(ANALYST, own), true);
  assert.equal(canAccessCase(ANALYST, foreign), false);
  assert.equal(canAccessCase(ADMIN, foreign), true);
  assert.equal(canAccessCase(VIEWER, { ownerId: VIEWER.id }), false);

  assert.equal(canViewJob(ANALYST, { createdById: ANALYST.id, case: null }), true);
  assert.equal(canViewJob(ANALYST, { createdById: OTHER.id, case: own }), true); // a job in their case
  assert.equal(canViewJob(ANALYST, { createdById: OTHER.id, case: foreign }), false);
  assert.equal(canViewJob(ANALYST, { createdById: null, case: null }), false);
  assert.equal(canViewJob(VIEWER, { createdById: VIEWER.id, case: null }), false);
  assert.equal(canViewJob(ADMIN, { createdById: null, case: null }), true);
  assert.equal(canViewJob(TOKEN, { createdById: null, case: null }), true);
});

test("a case needs a title and a legal basis of reasonable length", () => {
  assert.deepEqual(validateCaseInput({ title: "  Synthetic   case ", legalBasis: "Request no. 1 under a synthetic statute" }), {
    ok: true,
    value: { title: "Synthetic case", legalBasis: "Request no. 1 under a synthetic statute" },
  });
  assert.equal(validateCaseInput({ title: "Case" }).ok, false);
  assert.equal(validateCaseInput({ title: "Case", legalBasis: "   " }).ok, false);
  assert.equal(validateCaseInput({ title: "Case", legalBasis: "too short" }).ok, false);
  assert.equal(validateCaseInput({ title: "ab", legalBasis: "a long enough legal basis" }).ok, false);
  assert.equal(validateCaseInput({ title: "x".repeat(201), legalBasis: "a long enough legal basis" }).ok, false);
  assert.equal(validateCaseInput({ title: 42, legalBasis: "a long enough legal basis" }).ok, false);
  assert.equal(validateCaseInput(null).ok, false);
});

test("a case update changes only known fields and statuses", () => {
  assert.deepEqual(validateCaseUpdate({ status: "CLOSED" }), { ok: true, value: { status: "CLOSED" } });
  assert.equal(validateCaseUpdate({ status: "ARCHIVED" }).ok, false);
  assert.equal(validateCaseUpdate({}).ok, false);
  assert.equal(validateCaseUpdate({ legalBasis: "short" }).ok, false);
  assert.deepEqual(validateCaseUpdate({ title: "New title", ownerId: "x" }), { ok: true, value: { title: "New title" } });
});

test("a signed-in user's job needs one of their open cases", () => {
  const open = { id: 7, ownerId: ANALYST.id, status: "OPEN" };
  assert.deepEqual(checkCaseForJob(ANALYST, 7, open), { ok: true, caseId: 7 });
  assert.deepEqual(checkCaseForJob(ANALYST, "7", open), { ok: true, caseId: 7 });

  const missing = checkCaseForJob(ANALYST, undefined, null);
  assert.equal(missing.ok, false);
  assert.equal(!missing.ok && missing.status, 400);

  const closed = checkCaseForJob(ANALYST, 7, { ...open, status: "CLOSED" });
  assert.equal(!closed.ok && closed.status, 409);

  // Someone else's case looks like a missing one.
  const foreign = checkCaseForJob(OTHER, 7, open);
  assert.equal(!foreign.ok && foreign.status, 404);
  const absent = checkCaseForJob(ANALYST, 8, null);
  assert.equal(!absent.ok && absent.status, 404);

  for (const bad of [-1, 0, 1.5, "7; drop", "99999999999", {}]) {
    const r = checkCaseForJob(ANALYST, bad, open);
    assert.equal(!r.ok && r.status, 400, String(bad));
  }

  // An admin may file in any open case; the admin token may omit the case.
  assert.deepEqual(checkCaseForJob(ADMIN, 7, open), { ok: true, caseId: 7 });
  assert.deepEqual(checkCaseForJob(TOKEN, undefined, null), { ok: true, caseId: null });
  assert.deepEqual(checkCaseForJob(TOKEN, 7, open), { ok: true, caseId: 7 });
  assert.equal(checkCaseForJob(TOKEN, 7, { ...open, status: "CLOSED" }).ok, false);
});

test("the last active admin cannot be demoted or disabled", () => {
  const admin = { role: "ADMIN" as const, isActive: true };
  assert.equal(leavesAnAdmin(1, admin, { role: "ANALYST" }), false);
  assert.equal(leavesAnAdmin(1, admin, { isActive: false }), false);
  assert.equal(leavesAnAdmin(2, admin, { role: "VIEWER" }), true);
  assert.equal(leavesAnAdmin(1, admin, { role: "ADMIN" }), true);
  assert.equal(leavesAnAdmin(1, { role: "ANALYST", isActive: true }, { isActive: false }), true);
  assert.equal(leavesAnAdmin(0, { role: "VIEWER", isActive: true }, { role: "ADMIN" }), true);
});

test("ids are positive 32-bit integers", () => {
  assert.equal(parseIntId("12"), 12);
  assert.equal(parseIntId(12), 12);
  assert.equal(parseIntId("0"), null);
  assert.equal(parseIntId("2147483648"), null);
  assert.equal(parseIntId("1e3"), null);
  assert.equal(parseIntId(null), null);
});

test("job lists carry result counts, not observations", () => {
  const result = { status: "success", count: 2, total: 3, observations: [{ entity_value: "x@example.test" }, {}] };
  assert.deepEqual(summarizeResult(result), { status: "success", count: 2, total: 3 });
  assert.deepEqual(summarizeResult({ observations: [1, 2, 3] }), { count: 3 });
  assert.equal(summarizeResult(null), null);
  assert.equal(result.observations.length, 2); // the original is not modified
});
