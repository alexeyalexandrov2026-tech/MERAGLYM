/**
 * Minimal protection for job creation / job results:
 *  - a shared admin token (env/secret JOBS_ADMIN_TOKEN) sent in the
 *    `x-admin-token` header (or `Authorization: Bearer …`);
 *  - a best-effort limit on failed token attempts (per isolate/process): per
 *    client, plus a global cap that holds even when a client can forge its
 *    address;
 *  - on Cloudflare, a shared rate limit on requests that carry a token
 *    (checkAdminRateLimited), because the in-memory counters above live in
 *    one isolate and Cloudflare spreads requests over many;
 *  - a global DB-backed creation rate limit (see route.ts).
 * If JOBS_ADMIN_TOKEN is not configured, job creation is disabled.
 */

const FAILED_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILED = 10;
const MAX_FAILED_GLOBAL = 1000;
/** Wrong tokens allowed on read-only checks per client before they stop being compared. */
const MAX_FAILED_READ = 30;
type Bucket = { count: number; first: number };
const failed = new Map<string, Bucket>();
const failedRead = new Map<string, Bucket>();
let failedGlobal = { count: 0, first: 0 };
let failedReadGlobal = { count: 0, first: 0 };

/** Adds one failure for `key`; resets the count once its window has passed. */
function recordFailure(map: Map<string, Bucket>, key: string, now: number): void {
  const entry = map.get(key);
  if (!entry || now - entry.first >= FAILED_WINDOW_MS) {
    map.set(key, { count: 1, first: now });
  } else {
    entry.count += 1;
  }
  if (map.size > 5000) map.clear();
}

function overLimit(map: Map<string, Bucket>, key: string, now: number, limit: number): boolean {
  const entry = map.get(key);
  return !!entry && now - entry.first < FAILED_WINDOW_MS && entry.count >= limit;
}

const isCloudflareWorker =
  typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

/**
 * The address failed attempts are counted against.
 *
 * On Cloudflare the edge sets `cf-connecting-ip` and replaces any value the
 * client sent. Anywhere else (Docker, `next start`) a client can send any
 * header, so `cf-connecting-ip` is ignored and the last `X-Forwarded-For` hop is
 * used: the one appended by the nearest reverse proxy, or the socket address
 * Next.js fills in when the request has no such header. A client talking to the
 * Node server directly can still forge it, which the global cap bounds.
 */
export function clientKey(request: Request): string {
  if (isCloudflareWorker) {
    return request.headers.get("cf-connecting-ip") ?? "unknown";
  }
  const hops = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter(Boolean);
  return hops.at(-1) ?? "local";
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const len = Math.max(x.length, y.length);
  for (let i = 0; i < len; i++) {
    diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  }
  return diff === 0;
}

export function presentedToken(request: Request): string | null {
  const header = request.headers.get("x-admin-token");
  if (header) return header.trim();
  const auth = request.headers.get("authorization");
  if (auth?.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return null;
}

export type AuthResult = "ok" | "missing" | "invalid" | "locked" | "disabled";

/**
 * `countFailures: false` is for read-only polling (GET /api/jobs): a wrong or
 * half-typed token there just yields redacted data and must not lock the
 * admin out of POST. Those failures go to a separate per-client counter: after
 * MAX_FAILED_READ wrong tokens in the window, read-only checks return "locked"
 * without comparing the token, so GET cannot be used to guess it.
 */
export function checkAdmin(request: Request, opts: { countFailures?: boolean } = {}): AuthResult {
  const countFailures = opts.countFailures ?? true;
  const expected = process.env.JOBS_ADMIN_TOKEN;
  if (!expected || expected.length < 16) return "disabled";
  const key = clientKey(request);
  const now = Date.now();
  if (now - failedGlobal.first >= FAILED_WINDOW_MS) {
    failedGlobal = { count: 0, first: now };
  }
  if (now - failedReadGlobal.first >= FAILED_WINDOW_MS) {
    failedReadGlobal = { count: 0, first: now };
  }
  if (countFailures) {
    if (failedGlobal.count >= MAX_FAILED_GLOBAL || overLimit(failed, key, now, MAX_FAILED)) return "locked";
  } else if (failedReadGlobal.count >= MAX_FAILED_GLOBAL || overLimit(failedRead, key, now, MAX_FAILED_READ)) {
    return "locked";
  }
  const token = presentedToken(request);
  if (!token) return "missing";
  if (timingSafeEqual(token, expected)) {
    if (countFailures) failed.delete(key);
    return "ok";
  }
  if (!countFailures) {
    failedReadGlobal.count += 1;
    recordFailure(failedRead, key, now);
    return "invalid";
  }
  failedGlobal.count += 1;
  recordFailure(failed, key, now);
  return "invalid";
}

/** Test hook: forget all recorded failures. */
export function resetFailedAttempts(): void {
  failed.clear();
  failedRead.clear();
  failedGlobal = { count: 0, first: 0 };
  failedReadGlobal = { count: 0, first: 0 };
}

type RateLimiter = { limit(opts: { key: string }): Promise<{ success: boolean }> };

/**
 * checkAdmin, plus a rate limit shared by every isolate when running on
 * Cloudflare: the ADMIN_AUTH_LIMITER binding (wrangler.jsonc, 30 per minute
 * per client and Cloudflare location) counts every request that presents a
 * token, right or wrong. Past it the token is not compared ("locked"). The
 * admin panel polls every 5 s, i.e. 12 requests a minute.
 */
export async function checkAdminRateLimited(
  request: Request,
  opts: { countFailures?: boolean } = {},
): Promise<AuthResult> {
  if (isCloudflareWorker && presentedToken(request)) {
    const limiter = await adminLimiter();
    if (limiter) {
      try {
        const { success } = await limiter.limit({ key: `admin-token:${clientKey(request)}` });
        if (!success) return process.env.JOBS_ADMIN_TOKEN ? "locked" : "disabled";
      } catch {
        // A limiter outage falls back to the in-memory counters.
      }
    }
  }
  return checkAdmin(request, opts);
}

async function adminLimiter(): Promise<RateLimiter | undefined> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (getCloudflareContext().env as unknown as { ADMIN_AUTH_LIMITER?: RateLimiter }).ADMIN_AUTH_LIMITER;
  } catch {
    return undefined;
  }
}

