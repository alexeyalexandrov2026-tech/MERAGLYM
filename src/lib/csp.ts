/**
 * The Content-Security-Policy header (used by next.config.ts).
 *
 * Pages, scripts, styles, fonts and images all come from the app itself, so
 * the policy allows only 'self' for them. Scripts and styles keep
 * 'unsafe-inline' because Next.js inlines its bootstrap scripts; a stricter
 * policy would need per-request nonces, which would make every page dynamic.
 *
 * Web builds also let the browser reach Supabase Auth: with AUTH_MODE=supabase
 * the sign-in form, the email-link code exchange and token refreshes are
 * requests from the page to the project's URL. Hosted projects live on
 * https://<ref>.supabase.co; a self-hosted or custom-domain project is allowed
 * when SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) is set at build time. The
 * desktop build always signs in with the admin token and allows only 'self'.
 */

/** The https origin of `raw`, or null if it is not an https URL. */
function httpsOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

export function contentSecurityPolicy(opts: { desktop: boolean; supabaseUrl?: string }): string {
  const connect = ["'self'"];
  if (!opts.desktop) {
    connect.push("https://*.supabase.co");
    const extra = httpsOrigin(opts.supabaseUrl);
    if (extra && !/^https:\/\/[^/]+\.supabase\.co$/.test(extra)) connect.push(extra);
  }
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}
