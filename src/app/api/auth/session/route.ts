import { NextResponse } from "next/server";
import { authMode, identify, supabaseConfig } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * What the browser needs to sign in, and who it is signed in as.
 * `supabase` carries the project URL and the publishable key, which are meant
 * to be public; it is null in token mode or when they are not configured.
 */
export async function GET(request: Request) {
  const mode = authMode();
  const config = mode === "supabase" ? supabaseConfig() : null;
  let actor = null;
  let problem: string | null = null;
  try {
    const result = await identify(request, { readOnly: true });
    actor = result.actor;
    problem = result.failure?.error ?? null;
  } catch (error) {
    console.error("Error reading session:", error);
    problem = "Could not check the session";
  }
  return NextResponse.json(
    {
      mode,
      supabase: config ? { url: config.url, publishableKey: config.key } : null,
      actor: actor ? { kind: actor.kind, role: actor.role, email: actor.email } : null,
      problem,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
