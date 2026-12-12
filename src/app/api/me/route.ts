import { NextResponse } from "next/server";
import { getAuthMode, getSupabaseConfig, resolvePrincipal } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * The caller as the UI needs it: the auth mode, whether sign-in is set up,
 * and the signed-in user (null when anonymous).
 */
export async function GET(request: Request) {
  const mode = getAuthMode();
  const configured = mode === "token" ? (process.env.JOBS_ADMIN_TOKEN?.length ?? 0) >= 16 : getSupabaseConfig() !== null;
  try {
    const resolved = await resolvePrincipal(request, { countFailures: false });
    const user =
      resolved.status === "ok"
        ? { id: resolved.principal.id, email: resolved.principal.email, role: resolved.principal.role, kind: resolved.principal.kind }
        : null;
    return NextResponse.json(
      { mode, configured, user, status: resolved.status },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("Error resolving user:", error);
    return NextResponse.json({ mode, configured, user: null, status: "error" }, { status: 500 });
  }
}
