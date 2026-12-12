import { NextResponse } from "next/server";
import { getAuthMode, getSupabaseConfig, isCrossSiteWrite, resolvePrincipal, supabaseForRequest } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

/** Sign out: revoke the Supabase session and clear its cookies. */
export async function POST(request: Request) {
  const config = getSupabaseConfig();
  if (getAuthMode() !== "supabase" || !config) {
    return NextResponse.json({ error: "Sign-in is not used" }, { status: 404 });
  }
  if (isCrossSiteWrite(request)) return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  try {
    const resolved = await resolvePrincipal(request);
    const supabase = await supabaseForRequest(request, config);
    await supabase.auth.signOut();
    if (resolved.status === "ok") {
      await writeAudit(await getPrisma(), resolved.principal, request, { action: "auth.logout" });
    }
    return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Sign-out failed:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
