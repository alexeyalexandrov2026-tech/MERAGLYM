import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { caseScope, parseCaseInput } from "@/lib/cases";

export const dynamic = "force-dynamic";

/** The cases the caller may see (own ones; all for ADMIN), newest first. */
export async function GET(request: Request) {
  const auth = await requireRole(request, "ANALYST", { readOnly: true });
  if (!auth.ok) return authFailureResponse(auth.failure);
  try {
    const prisma = await getPrisma();
    const cases = await prisma.case.findMany({
      where: caseScope(auth.actor),
      orderBy: [{ status: "desc" }, { createdAt: "desc" }],
      take: 200,
      include: { owner: { select: { email: true } }, _count: { select: { jobs: true } } },
    });
    return NextResponse.json(
      cases.map(({ owner, _count, ...rest }) => ({ ...rest, ownerEmail: owner?.email ?? null, jobCount: _count.jobs })),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("Error listing cases:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Open a case. Body: { "title": "...", "legalBasis": "..." }.
 * Needs the ANALYST role; the caller becomes the owner.
 */
export async function POST(request: Request) {
  const auth = await requireRole(request, "ANALYST");
  if (!auth.ok) return authFailureResponse(auth.failure);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const parsed = parseCaseInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const prisma = await getPrisma();
    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.case.create({ data: { ...parsed.value, ownerId: auth.actor.userId } });
      await writeAudit(tx, request, auth.actor, {
        action: "case.create",
        targetType: "Case",
        targetId: row.id,
        caseId: row.id,
      });
      return row;
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("Error creating case:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
