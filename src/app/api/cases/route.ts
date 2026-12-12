import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { validateCaseInput } from "@/lib/roles";

export const dynamic = "force-dynamic";

/**
 * Cases: the reason, with a legal basis, for every job. ANALYST sees their
 * own; ADMIN sees all (`?mine=1` for only their own). `?status=OPEN|CLOSED`
 * filters.
 */
export async function GET(request: Request) {
  const gate = await requireRole(request, "ANALYST");
  if (!gate.ok) return gate.response;
  const { principal } = gate;
  const params = new URL(request.url).searchParams;
  const status = params.get("status");
  if (status !== null && status !== "OPEN" && status !== "CLOSED") {
    return NextResponse.json({ error: "status must be OPEN or CLOSED" }, { status: 400 });
  }
  try {
    const prisma = await getPrisma();
    const ownOnly = principal.role !== "ADMIN" || params.get("mine") === "1";
    const cases = await prisma.case.findMany({
      where: { ...(ownOnly ? { ownerId: principal.id } : {}), ...(status ? { status } : {}) },
      orderBy: [{ status: "asc" }, { updatedAt: "desc" }],
      take: 200,
      include: { owner: { select: { email: true } }, _count: { select: { jobs: true } } },
    });
    return NextResponse.json(cases, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error listing cases:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/** Open a case. Body: { "title": "...", "legalBasis": "..." } (ANALYST or above). */
export async function POST(request: Request) {
  const gate = await requireRole(request, "ANALYST");
  if (!gate.ok) return gate.response;
  const { principal } = gate;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const input = validateCaseInput(body);
  if (!input.ok) return NextResponse.json({ error: input.error }, { status: 400 });

  try {
    const prisma = await getPrisma();
    const created = await prisma.$transaction(async (tx) => {
      const c = await tx.case.create({ data: { ...input.value, ownerId: principal.id } });
      await writeAudit(tx, principal, request, {
        action: "case.create",
        objectType: "case",
        objectId: c.id,
        caseId: c.id,
      });
      return c;
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    console.error("Error creating case:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
