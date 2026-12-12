import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { jobScope, parseId } from "@/lib/cases";

export const dynamic = "force-dynamic";

/**
 * One job with its result. Needs the ANALYST role and a job the caller may
 * see. The read is recorded in the audit log before the result is returned;
 * if that write fails, nothing is returned.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, "ANALYST", { readOnly: true });
  if (!auth.ok) return authFailureResponse(auth.failure);
  const id = parseId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid job id" }, { status: 400 });

  try {
    const prisma = await getPrisma();
    const job = await prisma.job.findFirst({ where: { id, ...jobScope(auth.actor) } });
    if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });
    await writeAudit(prisma, request, auth.actor, {
      action: "job.view_result",
      targetType: "Job",
      targetId: job.id,
      caseId: job.caseId,
    });
    return NextResponse.json(job, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error reading job:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
