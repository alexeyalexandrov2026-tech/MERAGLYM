/**
 * Who is making a request, and may they?
 *
 * Two modes, chosen by AUTH_MODE:
 *
 *  - "token" (default; Docker, desktop, the current Cloudflare setup): the
 *    shared JOBS_ADMIN_TOKEN, checked by checkAdminRateLimited exactly as
 *    before. A request with the right token acts as one fixed ADMIN user
 *    (TOKEN_ADMIN_ID); without it the request is anonymous.
 *  - "supabase": each person signs in with Supabase Auth. The access token
 *    comes from the session cookies set by POST /api/auth/login (refreshed by
 *    @supabase/ssr when it expires) or from an `Authorization: Bearer` header,
 *    and is verified against the project's JWKS (issuer and audience
 *    included). The user's role lives in the AppUser table; the first sign-in
 *    of AUTH_BOOTSTRAP_ADMIN_EMAIL becomes ADMIN, everyone else VIEWER until an
 *    admin raises them (PATCH /api/admin/users).
 *
 * Route handlers call requireRole(request, "ANALYST") and so on; pure rules
 * (role ranks, case ownership, validation) live in src/lib/roles.ts.
 */
import { NextResponse } from "next/server";
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { checkAdminRateLimited, presentedToken } from "./jobsAuth";
import {
  hasRole,
  isUuid,
  TOKEN_ADMIN_EMAIL,
  TOKEN_ADMIN_ID,
  type Principal,
  type Role,
} from "./roles";
import { writeAudit } from "./audit";

export type AuthMode = "token" | "supabase";

export function getAuthMode(): AuthMode {
  return process.env.AUTH_MODE?.trim().toLowerCase() === "supabase" ? "supabase" : "token";
}

export type SupabaseConfig = {
  url: string;
  key: string;
  issuer: string;
  jwksUrl: string;
};

/**
 * SUPABASE_URL plus the project's publishable (anon) key. The browser never
 * talks to Supabase directly (sign-in goes through /api/auth/login), so the
 * CSP keeps connect-src 'self' and the variables are server-only.
 */
export function getSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY)?.trim();
  if (!url || !key) return null;
  return {
    url,
    key,
    issuer: process.env.SUPABASE_JWT_ISSUER?.trim() || `${url}/auth/v1`,
    jwksUrl: process.env.SUPABASE_JWKS_URL?.trim() || `${url}/auth/v1/.well-known/jwks.json`,
  };
}

// One remote key set per URL: jose caches the keys and refetches on an unknown kid.
const keySets = new Map<string, JWTVerifyGetKey>();
function remoteKeySet(url: string): JWTVerifyGetKey {
  let set = keySets.get(url);
  if (!set) {
    set = createRemoteJWKSet(new URL(url), { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 });
    keySets.set(url, set);
  }
  return set;
}

export type AccessClaims = { sub: string; email: string; emailVerified: boolean };

/**
 * Verify a Supabase access token: signature against the JWKS, expiry, issuer
 * and the "authenticated" audience. Anonymous Supabase users, tokens without
 * an email and non-UUID subjects are refused. Returns null when invalid.
 */
export async function verifyAccessToken(
  token: string,
  opts: { keys: JWTVerifyGetKey; issuer: string },
): Promise<AccessClaims | null> {
  let payload: JWTPayload;
  try {
    ({ payload } = await jwtVerify(token, opts.keys, {
      issuer: opts.issuer,
      audience: "authenticated",
      // Supabase signs with ES256 or RS256 when asymmetric keys are enabled;
      // HS256 (the legacy shared secret) is not in the JWKS and is refused.
      algorithms: ["ES256", "RS256", "EdDSA"],
    }));
  } catch {
    return null;
  }
  const p = payload as JWTPayload & {
    email?: unknown;
    role?: unknown;
    is_anonymous?: unknown;
    user_metadata?: { email_verified?: unknown };
  };
  if (!isUuid(p.sub) || typeof p.email !== "string" || !p.email) return null;
  if (p.is_anonymous === true || p.role !== "authenticated") return null;
  return {
    sub: p.sub,
    email: p.email.toLowerCase(),
    emailVerified: p.user_metadata?.email_verified === true,
  };
}

/** verifyAccessToken against a configured project's JWKS (cached per process). */
export function verifyWithConfig(token: string, config: SupabaseConfig): Promise<AccessClaims | null> {
  return verifyAccessToken(token, { keys: remoteKeySet(config.jwksUrl), issuer: config.issuer });
}

/** The part of the Prisma client ensureAppUser needs; injectable for tests. */
export type AppUserStore = {
  appUser: {
    findUnique(args: { where: { id: string } }): Promise<AppUserRow | null>;
    upsert(args: {
      where: { id: string };
      create: { id: string; email: string; role: Role; lastSeenAt: Date };
      update: Record<string, never>;
    }): Promise<AppUserRow>;
    update(args: { where: { id: string }; data: Partial<Pick<AppUserRow, "email" | "role" | "lastSeenAt">> }): Promise<AppUserRow>;
    count(args: { where: { role: Role; isActive: boolean } }): Promise<number>;
  };
};
export type AppUserRow = { id: string; email: string; role: Role; isActive: boolean; lastSeenAt: Date | null };

const LAST_SEEN_EVERY_MS = 5 * 60_000;

function bootstrapEmail(): string | null {
  return process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase() || null;
}

/**
 * The AppUser row for a verified token, created on first sign-in. The first
 * administrator is AUTH_BOOTSTRAP_ADMIN_EMAIL: on its first sign-in, or later
 * while no active admin exists. Its email must be verified, so nobody can
 * claim it by signing up with the address before its owner does.
 */
export async function ensureAppUser(db: AppUserStore, claims: AccessClaims, now = new Date()): Promise<AppUserRow> {
  const isBootstrap = claims.emailVerified && claims.email === bootstrapEmail();
  let user = await db.appUser.findUnique({ where: { id: claims.sub } });
  if (!user) {
    user = await db.appUser.upsert({
      where: { id: claims.sub },
      create: { id: claims.sub, email: claims.email, role: isBootstrap ? "ADMIN" : "VIEWER", lastSeenAt: now },
      update: {},
    });
    return user;
  }
  const data: Partial<Pick<AppUserRow, "email" | "role" | "lastSeenAt">> = {};
  if (user.email !== claims.email) data.email = claims.email;
  if (!user.lastSeenAt || now.getTime() - user.lastSeenAt.getTime() > LAST_SEEN_EVERY_MS) data.lastSeenAt = now;
  if (isBootstrap && user.role !== "ADMIN" && user.isActive) {
    const admins = await db.appUser.count({ where: { role: "ADMIN", isActive: true } });
    if (admins === 0) data.role = "ADMIN";
  }
  if (Object.keys(data).length > 0) user = await db.appUser.update({ where: { id: user.id }, data });
  return user;
}

export type Resolved =
  | { status: "ok"; principal: Principal; via: "token" | "bearer" | "cookie" }
  | { status: "anonymous" }
  | { status: "invalid" }
  | { status: "locked" }
  | { status: "inactive"; email: string }
  | { status: "disabled"; reason: string };

/** Secure cookies unless the app is reached over plain http (Docker on localhost, desktop). */
function isHttps(request: Request): boolean {
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (proto) return proto === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * A Supabase server client whose session lives in this request's cookies
 * (httpOnly: only the server reads them). Changes (sign-in, refresh, sign-out)
 * are written back through next/headers, which Route Handlers may do.
 */
export async function supabaseForRequest(request: Request, config: SupabaseConfig) {
  const [{ createServerClient }, { cookies }] = await Promise.all([import("@supabase/ssr"), import("next/headers")]);
  const store = await cookies();
  return createServerClient(config.url, config.key, {
    cookieOptions: { httpOnly: true, sameSite: "lax", secure: isHttps(request), path: "/" },
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        for (const { name, value, options } of list) store.set(name, value, options);
      },
    },
  });
}

let tokenAdminReady: Promise<void> | null = null;
/** The AppUser row the admin token acts as (cases and jobs reference it). */
async function ensureTokenAdmin(): Promise<void> {
  if (!tokenAdminReady) {
    tokenAdminReady = (async () => {
      const { getPrisma } = await import("@/lib/prisma");
      const prisma = await getPrisma();
      await prisma.appUser.upsert({
        where: { id: TOKEN_ADMIN_ID },
        create: { id: TOKEN_ADMIN_ID, email: TOKEN_ADMIN_EMAIL, role: "ADMIN" },
        update: {},
      });
    })().catch((error) => {
      tokenAdminReady = null;
      throw error;
    });
  }
  return tokenAdminReady;
}

const TOKEN_PRINCIPAL: Principal = { kind: "token", id: TOKEN_ADMIN_ID, email: TOKEN_ADMIN_EMAIL, role: "ADMIN" };

/**
 * Identify the caller. `countFailures: false` is for read-only polling in
 * token mode (see checkAdmin): a wrong token there does not lock the admin
 * out of writes.
 */
export async function resolvePrincipal(
  request: Request,
  opts: { countFailures?: boolean } = {},
): Promise<Resolved> {
  if (getAuthMode() === "token") {
    const auth = await checkAdminRateLimited(request, opts);
    switch (auth) {
      case "ok":
        await ensureTokenAdmin();
        return { status: "ok", principal: TOKEN_PRINCIPAL, via: "token" };
      case "missing":
        return { status: "anonymous" };
      case "invalid":
        return { status: "invalid" };
      case "locked":
        return { status: "locked" };
      case "disabled":
        return { status: "disabled", reason: "JOBS_ADMIN_TOKEN is not configured" };
    }
  }

  const config = getSupabaseConfig();
  if (!config) return { status: "disabled", reason: "SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are not configured" };

  let token = presentedToken(request);
  let via: "bearer" | "cookie" = "bearer";
  if (!token) {
    const supabase = await supabaseForRequest(request, config);
    // getSession() reads (and if expired, refreshes) the cookie session; it
    // does not verify the token, which verifyAccessToken does next.
    const { data } = await supabase.auth.getSession();
    token = data.session?.access_token ?? null;
    via = "cookie";
    if (!token) return { status: "anonymous" };
  }
  const claims = await verifyWithConfig(token, config);
  if (!claims) return { status: "invalid" };

  const { getPrisma } = await import("@/lib/prisma");
  const prisma = await getPrisma();
  const user = await ensureAppUser(prisma as unknown as AppUserStore, claims);
  if (!user.isActive) return { status: "inactive", email: user.email };
  return { status: "ok", principal: { kind: "user", id: user.id, email: user.email, role: user.role }, via };
}

/**
 * Cookie-authenticated writes must come from this site. SameSite=Lax already
 * keeps the cookies off cross-site POSTs; this also refuses requests a browser
 * marks cross-site or whose Origin is another host.
 */
export function isCrossSiteWrite(request: Request): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase())) return false;
  if (request.headers.get("sec-fetch-site") === "cross-site") return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host");
  try {
    return !host || new URL(origin).host !== host;
  } catch {
    return true;
  }
}

function json(status: number, error: string, headers?: Record<string, string>) {
  return NextResponse.json({ error }, { status, headers: { "cache-control": "no-store", ...headers } });
}

/** The error response for a caller who could not be identified as `min` or above. */
export function deniedResponse(resolved: Exclude<Resolved, { status: "ok" }>): NextResponse {
  switch (resolved.status) {
    case "disabled":
      return json(503, `Access is disabled (${resolved.reason})`);
    case "locked":
      return json(429, "Too many failed attempts, try again later", { "retry-after": "60" });
    case "inactive":
      return json(403, "This account is disabled");
    case "invalid":
    case "anonymous":
      return json(401, "Sign-in required");
  }
}

export type Gate = { ok: true; principal: Principal } | { ok: false; response: NextResponse };

/**
 * The gate every protected route passes: the caller must be signed in (or
 * hold the admin token) with at least `min`. A signed-in user without the
 * role gets 403 and an "access.denied" audit entry.
 */
export async function requireRole(
  request: Request,
  min: Role,
  opts: { countFailures?: boolean; object?: string } = {},
): Promise<Gate> {
  let resolved: Resolved;
  try {
    resolved = await resolvePrincipal(request, opts);
  } catch (error) {
    console.error("Authentication failed:", error);
    return { ok: false, response: json(500, "Internal Server Error") };
  }
  if (resolved.status !== "ok") return { ok: false, response: deniedResponse(resolved) };
  if (resolved.via === "cookie" && isCrossSiteWrite(request)) {
    return { ok: false, response: json(403, "Cross-site request refused") };
  }
  if (!hasRole(resolved.principal.role, min)) {
    try {
      const { getPrisma } = await import("@/lib/prisma");
      await writeAudit(await getPrisma(), resolved.principal, request, {
        action: "access.denied",
        objectType: "route",
        objectId: opts.object ?? new URL(request.url).pathname,
        details: { method: request.method, required: min },
      });
    } catch (error) {
      console.error("Audit write failed:", error);
    }
    return { ok: false, response: json(403, `Requires role ${min}`) };
  }
  return { ok: true, principal: resolved.principal };
}
