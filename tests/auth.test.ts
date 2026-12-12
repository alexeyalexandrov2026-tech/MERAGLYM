import { afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK, type JWTVerifyGetKey } from "jose";
import {
  ensureAppUser,
  getAuthMode,
  getSupabaseConfig,
  isCrossSiteWrite,
  verifyAccessToken,
  type AppUserRow,
  type AppUserStore,
} from "../src/lib/auth";
import { auditRow } from "../src/lib/audit";
import type { Role } from "../src/lib/roles";

const ISSUER = "http://127.0.0.1:54321/auth/v1";
const SUB = "bbbbbbbb-0000-4000-8000-000000000001";
let keys: JWTVerifyGetKey;
let privateKey: CryptoKey;
let otherKey: CryptoKey;

before(async () => {
  const pair = await generateKeyPair("ES256", { extractable: true });
  privateKey = pair.privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "test-key", alg: "ES256" };
  keys = createLocalJWKSet({ keys: [jwk] });
  otherKey = (await generateKeyPair("ES256")).privateKey;
});

afterEach(() => {
  delete process.env.AUTH_MODE;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  delete process.env.SUPABASE_PUBLISHABLE_KEY;
  delete process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL;
});

async function token(claims: Record<string, unknown>, opts: { key?: CryptoKey; iss?: string; aud?: string; exp?: string } = {}) {
  return new SignJWT({ role: "authenticated", email: "Analyst@Example.test", user_metadata: { email_verified: true }, ...claims })
    .setProtectedHeader({ alg: "ES256", kid: "test-key" })
    .setSubject((claims.sub as string) ?? SUB)
    .setIssuer(opts.iss ?? ISSUER)
    .setAudience(opts.aud ?? "authenticated")
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? "5m")
    .sign(opts.key ?? privateKey);
}

test("AUTH_MODE defaults to token; supabase needs URL and key", () => {
  assert.equal(getAuthMode(), "token");
  process.env.AUTH_MODE = "supabase";
  assert.equal(getAuthMode(), "supabase");
  assert.equal(getSupabaseConfig(), null);
  process.env.SUPABASE_URL = "http://127.0.0.1:54321/";
  process.env.SUPABASE_ANON_KEY = "anon-key";
  assert.deepEqual(getSupabaseConfig(), {
    url: "http://127.0.0.1:54321",
    key: "anon-key",
    issuer: ISSUER,
    jwksUrl: "http://127.0.0.1:54321/auth/v1/.well-known/jwks.json",
  });
});

test("a token signed by a JWKS key with the right issuer and audience is accepted", async () => {
  const claims = await verifyAccessToken(await token({}), { keys, issuer: ISSUER });
  assert.deepEqual(claims, { sub: SUB, email: "analyst@example.test", emailVerified: true });
});

test("tokens with a foreign key, wrong issuer or audience, or expired are refused", async () => {
  const opts = { keys, issuer: ISSUER };
  assert.equal(await verifyAccessToken(await token({}, { key: otherKey }), opts), null);
  assert.equal(await verifyAccessToken(await token({}, { iss: "https://evil.example/auth/v1" }), opts), null);
  assert.equal(await verifyAccessToken(await token({}, { aud: "anon" }), opts), null);
  assert.equal(await verifyAccessToken(await token({}, { exp: "-1m" }), opts), null);
  assert.equal(await verifyAccessToken("not.a.jwt", opts), null);
});

test("HS256 tokens (legacy shared secret) are refused", async () => {
  const hs = await new SignJWT({ role: "authenticated", email: "a@example.test" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(SUB)
    .setIssuer(ISSUER)
    .setAudience("authenticated")
    .setExpirationTime("5m")
    .sign(new TextEncoder().encode("super-secret-jwt-token-with-at-least-32-characters-long"));
  assert.equal(await verifyAccessToken(hs, { keys, issuer: ISSUER }), null);
});

test("anonymous Supabase users, non-UUID subjects and tokens without email are refused", async () => {
  const opts = { keys, issuer: ISSUER };
  assert.equal(await verifyAccessToken(await token({ is_anonymous: true }), opts), null);
  assert.equal(await verifyAccessToken(await token({ sub: "not-a-uuid" }), opts), null);
  assert.equal(await verifyAccessToken(await token({ email: "" }), opts), null);
  assert.equal(await verifyAccessToken(await token({ role: "service_role" }), opts), null);
});

/** An in-memory AppUser table. */
function memoryStore(rows: AppUserRow[] = []): AppUserStore & { rows: AppUserRow[] } {
  return {
    rows,
    appUser: {
      async findUnique({ where }) {
        return rows.find((r) => r.id === where.id) ?? null;
      },
      async upsert({ where, create }) {
        const found = rows.find((r) => r.id === where.id);
        if (found) return found;
        const row = { ...create, isActive: true };
        rows.push(row);
        return row;
      },
      async update({ where, data }) {
        const row = rows.find((r) => r.id === where.id)!;
        Object.assign(row, data);
        return row;
      },
      async count({ where }) {
        return rows.filter((r) => r.role === where.role && r.isActive === where.isActive).length;
      },
    },
  };
}

const claims = (email: string, emailVerified = true, sub = SUB) => ({ sub, email, emailVerified });

test("a first sign-in creates a VIEWER; the bootstrap email becomes ADMIN", async () => {
  process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL = " Boss@Example.test ";
  const store = memoryStore();
  const viewer = await ensureAppUser(store, claims("someone@example.test"));
  assert.equal(viewer.role, "VIEWER");
  const boss = await ensureAppUser(store, claims("boss@example.test", true, "bbbbbbbb-0000-4000-8000-000000000002"));
  assert.equal(boss.role, "ADMIN");
});

test("an unverified bootstrap email does not become ADMIN", async () => {
  process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL = "boss@example.test";
  const user = await ensureAppUser(memoryStore(), claims("boss@example.test", false));
  assert.equal(user.role, "VIEWER");
});

test("the bootstrap email is promoted later only while no active admin exists", async () => {
  process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL = "boss@example.test";
  const existing: AppUserRow = { id: SUB, email: "boss@example.test", role: "VIEWER" as Role, isActive: true, lastSeenAt: null };
  const store = memoryStore([existing]);
  assert.equal((await ensureAppUser(store, claims("boss@example.test"))).role, "ADMIN");

  const other: AppUserRow = { id: "bbbbbbbb-0000-4000-8000-000000000009", email: "admin@example.test", role: "ADMIN", isActive: true, lastSeenAt: null };
  const demoted: AppUserRow = { ...existing, role: "ANALYST" };
  const store2 = memoryStore([demoted, other]);
  assert.equal((await ensureAppUser(store2, claims("boss@example.test"))).role, "ANALYST");
});

test("sign-in keeps the email current and records when the user was last seen", async () => {
  const old = new Date("2026-01-01T00:00:00Z");
  const store = memoryStore([{ id: SUB, email: "old@example.test", role: "ANALYST", isActive: true, lastSeenAt: old }]);
  const now = new Date("2026-01-01T01:00:00Z");
  const user = await ensureAppUser(store, claims("new@example.test"), now);
  assert.equal(user.email, "new@example.test");
  assert.equal(user.role, "ANALYST");
  assert.equal(user.lastSeenAt?.getTime(), now.getTime());
});

function req(method: string, headers: Record<string, string>): Request {
  return new Request("https://meraglym.example/api/jobs", { method, headers });
}

test("cookie-authenticated writes from another site are refused", () => {
  assert.equal(isCrossSiteWrite(req("POST", { host: "meraglym.example", origin: "https://meraglym.example" })), false);
  assert.equal(isCrossSiteWrite(req("POST", { host: "meraglym.example", origin: "https://evil.example" })), true);
  assert.equal(isCrossSiteWrite(req("POST", { host: "meraglym.example", "sec-fetch-site": "cross-site" })), true);
  assert.equal(isCrossSiteWrite(req("POST", { host: "meraglym.example" })), false); // no Origin: not a browser
  assert.equal(isCrossSiteWrite(req("GET", { host: "meraglym.example", origin: "https://evil.example" })), false);
});

test("audit rows carry actor, action, object, case and client address", () => {
  const row = auditRow(
    { id: SUB, email: "analyst@example.test", role: "ANALYST" },
    new Request("http://localhost/api/jobs", { headers: { "x-forwarded-for": "198.51.100.7" } }),
    { action: "job.create", objectType: "job", objectId: 12, caseId: 3, details: { adapter: "fake" } },
  );
  assert.deepEqual(row, {
    actorId: SUB,
    actorEmail: "analyst@example.test",
    actorRole: "ANALYST",
    action: "job.create",
    objectType: "job",
    objectId: "12",
    caseId: 3,
    ip: "198.51.100.7",
    details: { adapter: "fake" },
  });
});
