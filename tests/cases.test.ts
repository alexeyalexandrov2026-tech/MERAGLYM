import { test } from "node:test";
import assert from "node:assert/strict";
import type { Actor } from "../src/lib/auth";
import { canManageCase, caseProblemForJob, caseScope, jobScope, parseCaseInput, parseId } from "../src/lib/cases";

const analyst: Actor = { kind: "user", role: "ANALYST", userId: "a1", email: "a1@example.org" };
const admin: Actor = { kind: "user", role: "ADMIN", userId: "boss", email: "boss@example.org" };
const token: Actor = { kind: "token", role: "ADMIN", userId: null, email: null };

test("parseId accepts positive 32-bit integers only", () => {
  assert.equal(parseId("42"), 42);
  assert.equal(parseId(7), 7);
  for (const bad of ["0", "-1", "1.5", "01", "1e3", "abc", "", "2147483648", null, undefined, 3.2]) {
    assert.equal(parseId(bad), null, String(bad));
  }
});

test("a case needs a title and a stated legal basis", () => {
  assert.deepEqual(parseCaseInput({ title: "  Due diligence  ", legalBasis: " Signed client engagement letter " }), {
    ok: true,
    value: { title: "Due diligence", legalBasis: "Signed client engagement letter" },
  });
  assert.equal(parseCaseInput({ title: "Due diligence" }).ok, false);
  assert.equal(parseCaseInput({ title: "Due diligence", legalBasis: "because" }).ok, false);
  assert.equal(parseCaseInput({ title: "x", legalBasis: "Signed client engagement letter" }).ok, false);
  assert.equal(parseCaseInput(null).ok, false);
});

test("an analyst sees only their own cases and jobs; admins see all", () => {
  assert.deepEqual(caseScope(analyst), { ownerId: "a1" });
  assert.deepEqual(jobScope(analyst), { createdById: "a1" });
  assert.deepEqual(caseScope(admin), {});
  assert.deepEqual(jobScope(token), {});
});

test("only the owner or an admin manages a case", () => {
  assert.equal(canManageCase(analyst, "a1"), true);
  assert.equal(canManageCase(analyst, "someone-else"), false);
  assert.equal(canManageCase(analyst, null), false);
  assert.equal(canManageCase(admin, "someone-else"), true);
  assert.equal(canManageCase(token, null), true);
});

test("a job needs an open case its author manages", () => {
  const open = { ownerId: "a1", status: "OPEN" };
  assert.equal(caseProblemForJob(analyst, 1, open), null);
  assert.deepEqual(caseProblemForJob(analyst, null, null), {
    status: 400,
    error: "caseId is required: queue jobs inside a case",
  });
  // Someone else's case looks the same as a missing one.
  assert.equal(caseProblemForJob(analyst, 1, { ownerId: "b2", status: "OPEN" })?.status, 404);
  assert.equal(caseProblemForJob(analyst, 1, null)?.status, 404);
  assert.equal(caseProblemForJob(analyst, 1, { ownerId: "a1", status: "CLOSED" })?.status, 409);
  // The admin token may still queue a job outside any case.
  assert.equal(caseProblemForJob(token, null, null), null);
});
