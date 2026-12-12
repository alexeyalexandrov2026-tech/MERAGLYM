import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { canManageCase, CASE_STATUSES, parseId, type CaseStatus } from "@/lib/cases";

export const dynamic = "force-dynamic";

/**
 * Close or reopen a case. Body: { "status": "CLOSED" | "OPEN" }.
 * Only its owner or an ADMIN may. A closed case takes no new jobs.
 */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, "ANALYST");
  if (!auth.ok) return authFailureResponse(auth.failure);
  const id = parseId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid case id" }, { status: 400 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const status = (body as { status?: unknown } | null)?.status;
  if (!(CASE_STATUSES as readonly unknown[]).includes(status)) {
    return NextResponse.json({ error: `status must be one of ${CASE_STATUSES.join(", ")}` }, { status: 400 });
  }
  const next = status as CaseStatus;

  try {
    const prisma = await getPrisma();
    const found = await prisma.case.findUnique({ where: { id } });
    if (!found || !canManageCase(auth.actor, found.ownerId)) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }
    if (found.status === next) return NextResponse.json(found);
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.case.update({
        where: { id },
        data: { status: next, closedAt: next === "CLOSED" ? new Date() : null },
      });
      await writeAudit(tx, request, auth.actor, {
        action: next === "CLOSED" ? "case.close" : "case.reopen",
        targetType: "Case",
        targetId: id,
        caseId: id,
      });
      return row;
    });
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Error updating case:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
