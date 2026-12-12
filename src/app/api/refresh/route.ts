import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { checkArfSource, ingestArf, type PrismaNodeClient } from "@/lib/etl/ingestArf";
import { checkAdminRateLimited } from "@/lib/jobsAuth";

export const dynamic = "force-dynamic";

/**
 * Re-ingest the OSINT framework tree into the database (admin only: same
 * JOBS_ADMIN_TOKEN as /api/jobs, header `x-admin-token`). Defaults to the
 * bundled snapshot (public/arf.json); `?source=<https URL>` overrides it, on a
 * host from ARF_SOURCE_HOSTS (default raw.githubusercontent.com), with a time
 * limit and a size cap. Local file paths are not accepted from the network.
 */
export async function POST(request: Request) {
  const auth = await checkAdminRateLimited(request);
  if (auth === "disabled") {
    return NextResponse.json({ error: "Refresh is disabled (JOBS_ADMIN_TOKEN not configured)" }, { status: 503 });
  }
  if (auth === "locked") {
    return NextResponse.json({ error: "Too many failed attempts, try again later" }, { status: 429 });
  }
  if (auth !== "ok") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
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

    return NextResponse.json({ status: "ok", ...result });
  } catch (error) {
    console.error("Error refreshing sources:", error);
    return NextResponse.json(
      { error: "Internal Server Error" },
      { status: 500 },
    );
  }
}
