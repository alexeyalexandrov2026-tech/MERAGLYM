import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { canViewJob, parseIntId } from "@/lib/roles";

export const dynamic = "force-dynamic";

/**
 * One job with its full result (observations included). ANALYST: jobs they
 * queued or in their cases; ADMIN: any. Every successful read is written to
 * the audit log before the data is returned; if that write fails, so does the
 * request.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole(request, "ANALYST");
  if (!gate.ok) return gate.response;
  const id = parseIntId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });

  try {
    const prisma = await getPrisma();
    const job = await prisma.job.findUnique({
      where: { id },
      include: { case: { select: { id: true, title: true, status: true, ownerId: true } } },
    });
    // A job the caller may not see is reported as missing.
    if (!job || !canViewJob(gate.principal, job)) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    await writeAudit(prisma, gate.principal, request, {
      action: "job.result.view",
      objectType: "job",
      objectId: job.id,
      caseId: job.caseId,
      details: { status: job.status },
    });
    return NextResponse.json(job, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error fetching job:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
