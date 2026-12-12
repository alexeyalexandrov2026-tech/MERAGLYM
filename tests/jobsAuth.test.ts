import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  checkAdmin,
  clientKey,
  resetFailedAttempts,
  throttleExceeded,
  THROTTLE_GLOBAL,
  THROTTLE_PER_CLIENT,
  type ThrottleStore,
} from "../src/lib/jobsAuth";

const TOKEN = "correct-horse-battery-staple";

function request(headers: Record<string, string>): Request {
  return new Request("http://localhost/api/jobs", { method: "POST", headers });
}

beforeEach(() => {
  process.env.JOBS_ADMIN_TOKEN = TOKEN;
  resetFailedAttempts();
});

test("outside Cloudflare, cf-connecting-ip is ignored and the last forwarded hop is used", () => {
  assert.equal(clientKey(request({ "cf-connecting-ip": "1.1.1.1" })), "local");
  assert.equal(clientKey(request({ "x-forwarded-for": "6.6.6.6, 10.0.0.7" })), "10.0.0.7");
  assert.equal(clientKey(request({ "x-forwarded-for": "10.0.0.7" })), "10.0.0.7");
});

test("a forged first X-Forwarded-For hop does not reset the per-client lockout", () => {
  for (let i = 0; i < 10; i++) {
    const forged = request({ "x-forwarded-for": `203.0.113.${i}, 10.0.0.7`, "x-admin-token": "wrong-token-123456" });
    assert.equal(checkAdmin(forged), "invalid");
  }
  const next = request({ "x-forwarded-for": "198.51.100.1, 10.0.0.7", "x-admin-token": TOKEN });
  assert.equal(checkAdmin(next), "locked");
  const other = request({ "x-forwarded-for": "10.0.0.8", "x-admin-token": TOKEN });
  assert.equal(checkAdmin(other), "ok");
});

test("the global cap locks out guesses spread over forged addresses", () => {
  for (let i = 0; i < 1000; i++) {
    const r = request({ "x-forwarded-for": `10.1.${Math.floor(i / 250)}.${i % 250}`, "x-admin-token": "wrong-token-123456" });
    assert.equal(checkAdmin(r), "invalid");
  }
  const fresh = request({ "x-forwarded-for": "10.9.9.9", "x-admin-token": TOKEN });
  assert.equal(checkAdmin(fresh), "locked");
});

test("read-only failures never lock the admin out of POST", () => {
  for (let i = 0; i < 20; i++) {
    assert.equal(checkAdmin(request({ "x-admin-token": "wrong-token-123456" }), { countFailures: false }), "invalid");
  }
  assert.equal(checkAdmin(request({ "x-admin-token": TOKEN })), "ok");
});

test("read-only checks stop comparing tokens after too many wrong ones", () => {
  const read = { countFailures: false };
  for (let i = 0; i < 30; i++) {
    assert.equal(checkAdmin(request({ "x-admin-token": "wrong-token-123456" }), read), "invalid");
  }
  // Even the right token is no longer compared on GET for this client...
  assert.equal(checkAdmin(request({ "x-admin-token": TOKEN }), read), "locked");
  // ...but POST and other clients are unaffected.
  assert.equal(checkAdmin(request({ "x-admin-token": TOKEN })), "ok");
  assert.equal(checkAdmin(request({ "x-forwarded-for": "10.0.0.8", "x-admin-token": TOKEN }), read), "ok");
});

test("read-only guesses spread over forged addresses hit the global cap, not POST", () => {
  const read = { countFailures: false };
  for (let i = 0; i < 1000; i++) {
    const r = request({ "x-forwarded-for": `10.2.${Math.floor(i / 250)}.${i % 250}`, "x-admin-token": "wrong-token-123456" });
    assert.equal(checkAdmin(r, read), "invalid");
  }
  assert.equal(checkAdmin(request({ "x-forwarded-for": "10.9.9.9", "x-admin-token": TOKEN }), read), "locked");
  assert.equal(checkAdmin(request({ "x-forwarded-for": "10.9.9.9", "x-admin-token": TOKEN })), "ok");
});

test("a short or missing JOBS_ADMIN_TOKEN disables job creation", () => {
  process.env.JOBS_ADMIN_TOKEN = "short";
  assert.equal(checkAdmin(request({ "x-admin-token": "short" })), "disabled");
  delete process.env.JOBS_ADMIN_TOKEN;
  assert.equal(checkAdmin(request({})), "disabled");
});

/** In-memory stand-in for prisma.adminAuthThrottle. */
function memoryStore(): ThrottleStore & { rows: Map<string, { count: number; expiresAt: Date }> } {
  const rows = new Map<string, { count: number; expiresAt: Date }>();
  return {
    rows,
    async upsert({ where, create }) {
      const row = rows.get(where.key);
      if (row) row.count += 1;
      else rows.set(where.key, { count: create.count, expiresAt: create.expiresAt });
      return { count: rows.get(where.key)!.count };
    },
    async deleteMany({ where }) {
      for (const [key, row] of rows) if (row.expiresAt < where.expiresAt.lt) rows.delete(key);
    },
  };
}

test("throttle locks one client after THROTTLE_PER_CLIENT requests in a minute", async () => {
  const store = memoryStore();
  const now = Date.UTC(2026, 11, 12, 7, 0, 5);
  for (let i = 0; i < THROTTLE_PER_CLIENT; i++) {
    assert.equal(await throttleExceeded(store, "1.1.1.1", now), false);
  }
  assert.equal(await throttleExceeded(store, "1.1.1.1", now), true);
  assert.equal(await throttleExceeded(store, "2.2.2.2", now), false, "another client is not locked");
  assert.equal(await throttleExceeded(store, "1.1.1.1", now + 60_000), false, "a new minute starts over");
});

test("throttle locks everyone after THROTTLE_GLOBAL requests from rotating addresses", async () => {
  const store = memoryStore();
  const now = Date.UTC(2026, 11, 12, 7, 0, 5);
  for (let i = 0; i < THROTTLE_GLOBAL; i++) {
    assert.equal(await throttleExceeded(store, `10.0.${i >> 8}.${i & 255}`, now), false);
  }
  assert.equal(await throttleExceeded(store, "10.9.9.9", now), true);
});

test("throttle drops rows of earlier minutes when a new minute starts", async () => {
  const store = memoryStore();
  const now = Date.UTC(2026, 11, 12, 7, 0, 5);
  await throttleExceeded(store, "1.1.1.1", now);
  await throttleExceeded(store, "1.1.1.1", now + 5 * 60_000);
  assert.deepEqual([...store.rows.keys()].sort(), [
    `all:${Math.floor((now + 5 * 60_000) / 60_000)}`,
    `c:1.1.1.1:${Math.floor((now + 5 * 60_000) / 60_000)}`,
  ]);
});
