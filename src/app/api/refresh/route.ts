import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { checkArfSource, ingestArf, type PrismaNodeClient } from "@/lib/etl/ingestArf";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/**
 * Re-ingest the OSINT framework tree into the database. ADMIN only (the admin
 * token in AUTH_MODE=token); recorded in the audit log. Defaults to the
 * bundled snapshot (public/arf.json); `?source=<https URL>` overrides it, on a
 * host from ARF_SOURCE_HOSTS (default raw.githubusercontent.com), with a time
 * limit and a size cap. Local file paths are not accepted from the network.
 */
export async function POST(request: Request) {
  const auth = await requireRole(request, "ADMIN");
  if (!auth.ok) return authFailureResponse(auth.failure);
  try {
    const url = new URL(request.url);
    const source = url.searchParams.get("source") ?? undefined;
    const problem = source === undefined ? null : checkArfSource(source);
    if (problem) {
      return NextResponse.json({ error: problem }, { status: 400 });
    }

    const prisma = await getPrisma();
    const result = await ingestArf(prisma as unknown as PrismaNodeClient, {
      source,
    });

    await writeAudit(prisma, request, auth.actor, {
      action: "catalog.refresh",
      targetType: "Node",
      details: { source: source ?? "bundled", ...result },
    });
    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    console.error("Error refreshing sources:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
