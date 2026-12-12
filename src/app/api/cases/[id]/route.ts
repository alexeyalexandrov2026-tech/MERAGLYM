import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { canAccessCase, parseIntId, validateCaseUpdate } from "@/lib/roles";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** One case (owner or ADMIN; anyone else gets 404). */
export async function GET(request: Request, ctx: Ctx) {
  const gate = await requireRole(request, "ANALYST");
  if (!gate.ok) return gate.response;
  const id = parseIntId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid case id" }, { status: 400 });
  try {
    const prisma = await getPrisma();
    const c = await prisma.case.findUnique({
      where: { id },
      include: { owner: { select: { email: true } }, _count: { select: { jobs: true } } },
    });
    if (!c || !canAccessCase(gate.principal, c)) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }
    return NextResponse.json(c, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error fetching case:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Change title, legal basis or status (OPEN/CLOSED). A closed case takes no
 * new jobs; reopening it is audit-logged like every other change.
 */
export async function PATCH(request: Request, ctx: Ctx) {
  const gate = await requireRole(request, "ANALYST");
  if (!gate.ok) return gate.response;
  const id = parseIntId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid case id" }, { status: 400 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const update = validateCaseUpdate(body);
  if (!update.ok) return NextResponse.json({ error: update.error }, { status: 400 });

  try {
    const prisma = await getPrisma();
    const existing = await prisma.case.findUnique({ where: { id } });
    if (!existing || !canAccessCase(gate.principal, existing)) {
      return NextResponse.json({ error: "Case not found" }, { status: 404 });
    }
    const { status, ...fields } = update.value;
    const statusChanged = status !== undefined && status !== existing.status;
    const updated = await prisma.$transaction(async (tx) => {
      const c = await tx.case.update({
        where: { id },
        data: {
          ...fields,
          ...(statusChanged ? { status, closedAt: status === "CLOSED" ? new Date() : null } : {}),
        },
      });
      await writeAudit(tx, gate.principal, request, {
        action: statusChanged ? (status === "CLOSED" ? "case.close" : "case.reopen") : "case.update",
        objectType: "case",
        objectId: id,
        caseId: id,
        details: { fields: Object.keys(update.value) },
      });
      return c;
    });
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Error updating case:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
