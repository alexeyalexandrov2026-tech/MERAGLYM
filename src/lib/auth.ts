/**
 * Who is making a request, and what they may do.
 *
 * Two modes, chosen with AUTH_MODE:
 *  - "token" (default, and always in the desktop build): one shared admin
 *    token, JOBS_ADMIN_TOKEN, checked by src/lib/jobsAuth.ts. A request that
 *    presents it acts as ADMIN; there are no per-person accounts.
 *  - "supabase": people sign in with Supabase Auth in the browser, which keeps
 *    the session and sends `Authorization: Bearer <access token>` to the API.
 *    The server only verifies that token (auth.getClaims), never refreshes
 *    it, and maps the Supabase user to an AppUser row with a role. The admin
 *    token is not accepted in this mode.
 *
 * Roles, lowest first: VIEWER (catalog and search), ANALYST (own cases, jobs
 * and their results), ADMIN (everything, plus users, catalog refresh and data
 * deletion). A new account starts as VIEWER, except the one whose email is
 * AUTH_BOOTSTRAP_ADMIN_EMAIL, which starts as ADMIN. The Supabase project must
 * require email confirmation, or anyone could sign up with that address.
 */
import { checkAdminRateLimited, type AuthResult } from "./jobsAuth";

export const ROLES = ["VIEWER", "ANALYST", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];
export type AuthMode = "token" | "supabase";

export type Actor =
  | { kind: "token"; role: "ADMIN"; userId: null; email: null }
  | { kind: "user"; role: Role; userId: string; email: string };

export type AuthFailure = { status: 401 | 403 | 429 | 503; error: string };
export type AuthCheck = { ok: true; actor: Actor } | { ok: false; failure: AuthFailure };

export type AppUserRow = {
  id: string;
  email: string;
  role: string;
  disabledAt: Date | null;
};

/** The AppUser delegate this module needs; injectable for tests. */
export type AppUserStore = {
  findUnique(args: { where: { id: string } }): Promise<AppUserRow | null>;
  create(args: { data: { id: string; email: string; role: Role } }): Promise<AppUserRow>;
  update(args: { where: { id: string }; data: { email: string } }): Promise<AppUserRow>;
};

/** The verified claims of a Supabase access token that this module uses. */
export type Claims = { sub: string; email?: string };

export type AuthDeps = {
  /** Verifies a Supabase access token; null when it is not valid. */
  verify: (jwt: string) => Promise<Claims | null>;
  /** The AppUser table. */
  users: () => Promise<AppUserStore>;
};

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

export function roleAtLeast(role: Role, min: Role): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(min);
}

export function authMode(): AuthMode {
  if (process.env.MERAGLYM_TARGET === "desktop") return "token";
  return process.env.AUTH_MODE?.trim().toLowerCase() === "supabase" ? "supabase" : "token";
}

/** Supabase project URL and publishable (anon) key, or null if unset. */
export function supabaseConfig(): { url: string; key: string } | null {
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

function bearerToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (!auth?.toLowerCase().startsWith("bearer ")) return null;
  const token = auth.slice(7).trim();
  return token || null;
}

/**
 * The AppUser for verified claims, created on first sign-in. The email is
 * kept in step with Supabase; the role is only ever set at creation here.
 */
export async function provisionUser(
  store: AppUserStore,
  claims: Claims,
  bootstrapAdminEmail = process.env.AUTH_BOOTSTRAP_ADMIN_EMAIL,
): Promise<AppUserRow> {
  const email = (claims.email ?? "").trim().toLowerCase();
  const existing = await store.findUnique({ where: { id: claims.sub } });
  if (existing) {
    if (email && existing.email !== email) {
      return store.update({ where: { id: claims.sub }, data: { email } });
    }
    return existing;
  }
  const bootstrap = bootstrapAdminEmail?.trim().toLowerCase();
  const role: Role = bootstrap && email === bootstrap ? "ADMIN" : "VIEWER";
  try {
    return await store.create({ data: { id: claims.sub, email, role } });
  } catch (error) {
    // Two first requests of one new user can race on the insert.
    const again = await store.findUnique({ where: { id: claims.sub } });
    if (again) return again;
    throw error;
  }
}

async function verifyWithSupabase(jwt: string): Promise<Claims | null> {
  const config = supabaseConfig();
  if (!config) return null;
  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.getClaims(jwt);
  if (error || !data) return null;
  const claims = data.claims as Record<string, unknown>;
  // Only signed-in people: not the anon key, not anonymous sign-ins.
  if (typeof claims.sub !== "string" || !claims.sub) return null;
  if (claims.role !== "authenticated" || claims.is_anonymous === true) return null;
  return { sub: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
}

const defaultDeps: AuthDeps = {
  verify: verifyWithSupabase,
  users: async () => {
    const { getPrisma } = await import("@/lib/prisma");
    return (await getPrisma()).appUser as unknown as AppUserStore;
  },
};

const TOKEN_ACTOR: Actor = { kind: "token", role: "ADMIN", userId: null, email: null };

function tokenFailure(result: AuthResult): AuthFailure | null {
  switch (result) {
    case "invalid":
      return { status: 401, error: "Unauthorized" };
    case "locked":
      return { status: 429, error: "Too many failed attempts, try again later" };
    default:
      return null;
  }
}

/**
 * The actor behind a request, or null for an anonymous one. `failure` is set
 * when the request presented credentials that were rejected, or when sign-in
 * is not configured at all.
 *
 * `readOnly` marks polling requests: in token mode their wrong tokens are
 * counted apart and never lock the admin out of writes (see jobsAuth.ts).
 */
export async function identify(
  request: Request,
  opts: { readOnly?: boolean; deps?: AuthDeps } = {},
): Promise<{ actor: Actor | null; failure?: AuthFailure }> {
  if (authMode() === "token") {
    const result = await checkAdminRateLimited(request, { countFailures: !opts.readOnly });
    if (result === "ok") return { actor: TOKEN_ACTOR };
    if (result === "disabled") {
      return {
        actor: null,
        failure: { status: 503, error: "Sign-in is not configured (JOBS_ADMIN_TOKEN is not set)" },
      };
    }
    const failure = tokenFailure(result);
    return failure ? { actor: null, failure } : { actor: null };
  }

  const deps = opts.deps ?? defaultDeps;
  if (!opts.deps && !supabaseConfig()) {
    return {
      actor: null,
      failure: { status: 503, error: "Sign-in is not configured (SUPABASE_URL and key are not set)" },
    };
  }
  const jwt = bearerToken(request);
  if (!jwt) return { actor: null };
  let claims: Claims | null;
  try {
    claims = await deps.verify(jwt);
  } catch {
    claims = null;
  }
  if (!claims) return { actor: null, failure: { status: 401, error: "Session expired or invalid; sign in again" } };
  const user = await provisionUser(await deps.users(), claims);
  if (user.disabledAt) return { actor: null, failure: { status: 403, error: "This account is disabled" } };
  const role: Role = isRole(user.role) ? user.role : "VIEWER";
  return { actor: { kind: "user", role, userId: user.id, email: user.email } };
}

/** identify(), then require at least `min`. */
export async function requireRole(
  request: Request,
  min: Role,
  opts: { readOnly?: boolean; deps?: AuthDeps } = {},
): Promise<AuthCheck> {
  const { actor, failure } = await identify(request, opts);
  if (!actor) {
    return { ok: false, failure: failure ?? { status: 401, error: "Sign in required" } };
  }
  if (!roleAtLeast(actor.role, min)) {
    return { ok: false, failure: { status: 403, error: `This needs the ${min} role` } };
  }
  return { ok: true, actor };
}

/** A JSON error response for a failed check. */
export function authFailureResponse(failure: AuthFailure): Response {
  return Response.json({ error: failure.error }, { status: failure.status, headers: { "cache-control": "no-store" } });
}
