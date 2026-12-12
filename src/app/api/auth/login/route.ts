import { NextResponse } from "next/server";
import {
  ensureAppUser,
  getAuthMode,
  getSupabaseConfig,
  isCrossSiteWrite,
  supabaseForRequest,
  verifyWithConfig,
  type AppUserStore,
} from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}$/;

/**
 * Sign in with Supabase Auth (AUTH_MODE=supabase). Body: { email, password }.
 * The session is stored in httpOnly cookies on this site; the browser never
 * holds the tokens or talks to Supabase. Successful and failed attempts are
 * audit-logged.
 */
export async function POST(request: Request) {
  if (getAuthMode() !== "supabase") {
    return NextResponse.json({ error: "Sign-in is not used in AUTH_MODE=token" }, { status: 404 });
  }
  const config = getSupabaseConfig();
  if (!config) return NextResponse.json({ error: "Sign-in is not configured" }, { status: 503 });
  if (isCrossSiteWrite(request)) return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const { email, password } = (body ?? {}) as { email?: unknown; password?: unknown };
  if (typeof email !== "string" || !EMAIL_RE.test(email.trim()) || typeof password !== "string" || !password || password.length > 1024) {
    return NextResponse.json({ error: "Email and password are required" }, { status: 400 });
  }
  const normalized = email.trim().toLowerCase();

  try {
    const prisma = await getPrisma();
    const supabase = await supabaseForRequest(request, config);
    const { data, error } = await supabase.auth.signInWithPassword({ email: normalized, password });
    const token = data.session?.access_token;
    if (error || !token) {
      await writeAudit(prisma, { id: null, email: normalized, role: null }, request, {
        action: "auth.login_failed",
        details: { reason: error?.code ?? "no_session" },
      });
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }
    const claims = await verifyWithConfig(token, config);
    if (!claims) {
      await supabase.auth.signOut();
      return NextResponse.json({ error: "Session token could not be verified" }, { status: 502 });
    }
    const user = await ensureAppUser(prisma as unknown as AppUserStore, claims);
    const actor = { id: user.id, email: user.email, role: user.role };
    if (!user.isActive) {
      await supabase.auth.signOut();
      await writeAudit(prisma, actor, request, { action: "auth.login_failed", details: { reason: "account_disabled" } });
      return NextResponse.json({ error: "This account is disabled" }, { status: 403 });
    }
    await writeAudit(prisma, actor, request, { action: "auth.login" });
    return NextResponse.json({ user: actor }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Sign-in failed:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
