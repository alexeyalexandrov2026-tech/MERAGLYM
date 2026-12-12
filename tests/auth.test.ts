import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  authMode,
  identify,
  provisionUser,
  requireRole,
  roleAtLeast,
  type AppUserRow,
  type AppUserStore,
  type AuthDeps,
  type Claims,
  type Role,
} from "../src/lib/auth";
import { resetFailedAttempts } from "../src/lib/jobsAuth";

const TOKEN = "correct-horse-battery-staple";
const ENV_KEYS = ["AUTH_MODE", "JOBS_ADMIN_TOKEN", "MERAGLYM_TARGET", "AUTH_BOOTSTRAP_ADMIN_EMAIL"];
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  for (const key of ENV_KEYS) delete process.env[key];
  resetFailedAttempts();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

function request(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/api/jobs", { headers });
}

/** An in-memory AppUser table. */
function memoryUsers(rows: AppUserRow[] = []): AppUserStore & { rows: AppUserRow[] } {
  return {
    rows,
    async findUnique({ where }) {
      return rows.find((row) => row.id === where.id) ?? null;
    },
    async create({ data }) {
      if (rows.some((row) => row.id === data.id)) throw new Error("unique violation");
      const row = { ...data, disabledAt: null };
      rows.push(row);
      return row;
    },
    async update({ where, data }) {
      const row = rows.find((r) => r.id === where.id);
      if (!row) throw new Error("not found");
      Object.assign(row, data);
      return row;
    },
  };
}

/** Accepts "jwt-<sub>-<email>" and rejects everything else. */
function fakeDeps(users: AppUserStore): AuthDeps {
  return {
    verify: async (jwt: string): Promise<Claims | null> => {
      const match = /^jwt-([^-]+)-(.+)$/.exec(jwt);
      return match ? { sub: match[1], email: match[2] } : null;
    },
    users: async () => users,
  };
}

test("roles are ordered VIEWER < ANALYST < ADMIN", () => {
  assert.equal(roleAtLeast("ADMIN", "ANALYST"), true);
  assert.equal(roleAtLeast("ANALYST", "ANALYST"), true);
  assert.equal(roleAtLeast("VIEWER", "ANALYST"), false);
});

test("token mode is the default, and the desktop build is always in token mode", () => {
  assert.equal(authMode(), "token");
  process.env.AUTH_MODE = "Supabase";
  assert.equal(authMode(), "supabase");
  process.env.MERAGLYM_TARGET = "desktop";
  assert.equal(authMode(), "token");
});

test("token mode: the admin token acts as ADMIN, no token is anonymous", async () => {
  process.env.JOBS_ADMIN_TOKEN = TOKEN;
  const ok = await requireRole(request({ "x-admin-token": TOKEN }), "ADMIN");
  assert.deepEqual(ok, { ok: true, actor: { kind: "token", role: "ADMIN", userId: null, email: null } });

  assert.deepEqual(await identify(request()), { actor: null });
  const anonymous = await requireRole(request(), "ANALYST");
  assert.deepEqual(anonymous, { ok: false, failure: { status: 401, error: "Sign in required" } });

  const wrong = await requireRole(request({ "x-admin-token": "wrong-token-123456" }), "ANALYST");
  assert.equal(wrong.ok, false);
  assert.equal(!wrong.ok && wrong.failure.status, 401);
});

test("token mode without JOBS_ADMIN_TOKEN reports that sign-in is not configured", async () => {
  const result = await requireRole(request({ "x-admin-token": TOKEN }), "ANALYST");
  assert.equal(!result.ok && result.failure.status, 503);
});

test("supabase mode: a new account starts as VIEWER and cannot queue jobs", async () => {
  process.env.AUTH_MODE = "supabase";
  const users = memoryUsers();
  const deps = fakeDeps(users);

  const anonymous = await identify(request(), { deps });
  assert.deepEqual(anonymous, { actor: null });

  const viewer = await identify(request({ authorization: "Bearer jwt-u1-Ann@Example.org" }), { deps });
  assert.deepEqual(viewer.actor, { kind: "user", role: "VIEWER", userId: "u1", email: "ann@example.org" });
  assert.deepEqual(users.rows.map((row) => [row.id, row.role]), [["u1", "VIEWER"]]);

  const denied = await requireRole(request({ authorization: "Bearer jwt-u1-ann@example.org" }), "ANALYST", { deps });
  assert.deepEqual(denied, { ok: false, failure: { status: 403, error: "This needs the ANALYST role" } });
});

test("supabase mode: the bootstrap email starts as ADMIN, matched without regard to case", async () => {
  process.env.AUTH_MODE = "supabase";
  process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL = " Boss@Example.org ";
  const users = memoryUsers();
  const result = await requireRole(request({ authorization: "Bearer jwt-b1-boss@example.org" }), "ADMIN", {
    deps: fakeDeps(users),
  });
  assert.equal(result.ok, true);
  assert.equal(users.rows[0].role, "ADMIN");
});

test("supabase mode: changing the email to the bootstrap address does not promote an account", async () => {
  process.env.AUTH_MODE = "supabase";
  process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL = "boss@example.org";
  const users = memoryUsers([{ id: "u2", email: "old@example.org", role: "VIEWER", disabledAt: null }]);
  const result = await identify(request({ authorization: "Bearer jwt-u2-boss@example.org" }), { deps: fakeDeps(users) });
  assert.deepEqual(result.actor, { kind: "user", role: "VIEWER", userId: "u2", email: "boss@example.org" });
});

test("supabase mode: rejected tokens, disabled accounts and the admin token", async () => {
  process.env.AUTH_MODE = "supabase";
  process.env.JOBS_ADMIN_TOKEN = TOKEN;
  const users = memoryUsers([
    { id: "u3", email: "gone@example.org", role: "ANALYST", disabledAt: new Date("2026-01-01T00:00:00Z") },
  ]);
  const deps = fakeDeps(users);

  const expired = await identify(request({ authorization: "Bearer not-a-valid-jwt" }), { deps });
  assert.equal(expired.failure?.status, 401);

  const disabled = await requireRole(request({ authorization: "Bearer jwt-u3-gone@example.org" }), "VIEWER", { deps });
  assert.deepEqual(disabled, { ok: false, failure: { status: 403, error: "This account is disabled" } });

  // The shared token is not a credential in this mode, in either header.
  assert.deepEqual(await identify(request({ "x-admin-token": TOKEN }), { deps }), { actor: null });
  const bearer = await identify(request({ authorization: `Bearer ${TOKEN}` }), { deps });
  assert.equal(bearer.actor, null);
  assert.equal(bearer.failure?.status, 401);
});

test("an unknown role in the table is treated as VIEWER", async () => {
  process.env.AUTH_MODE = "supabase";
  const users = memoryUsers([{ id: "u4", email: "x@example.org", role: "ROOT", disabledAt: null }]);
  const result = await identify(request({ authorization: "Bearer jwt-u4-x@example.org" }), { deps: fakeDeps(users) });
  assert.equal(result.actor?.role, "VIEWER" satisfies Role);
});

test("provisionUser survives two first requests racing on the insert", async () => {
  const users = memoryUsers();
  const racing: AppUserStore = {
    ...users,
    async create(args) {
      await users.create(args); // the other request wins the insert
      throw new Error("unique violation");
    },
  };
  const row = await provisionUser(racing, { sub: "u5", email: "r@example.org" });
  assert.equal(row.id, "u5");
  assert.equal(users.rows.length, 1);
});
