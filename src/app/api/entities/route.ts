import { NextResponse } from "next/server";
import { getDbMode, getPrisma } from "@/lib/prisma";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { parseId } from "@/lib/cases";
import { entityScope, observationScope } from "@/lib/entities";

export const dynamic = "force-dynamic";

const MAX_RESULTS = 50;

/**
 * Search the entities the caller may see. Needs the ANALYST role.
 * Query: q (part of the value), type (exact), caseId (found by jobs of that case).
 * Each search is recorded in the audit log with its terms and result count.
 */
export async function GET(request: Request) {
  const auth = await requireRole(request, "ANALYST", { readOnly: true });
  if (!auth.ok) return authFailureResponse(auth.failure);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const type = (url.searchParams.get("type") ?? "").trim().slice(0, 100);
  const rawCase = url.searchParams.get("caseId");
  const caseId = rawCase ? parseId(rawCase) : null;
  if (rawCase && caseId === null) return NextResponse.json({ error: "Invalid caseId" }, { status: 400 });

  // Case-insensitive matching exists only in PostgreSQL; SQLite's LIKE is
  // already case-insensitive for ASCII.
  const valueFilter = q
    ? { value: getDbMode() === "remote" ? { contains: q, mode: "insensitive" as const } : { contains: q } }
    : {};
  const where = {
    AND: [
      entityScope(auth.actor),
      valueFilter,
      type ? { type } : {},
      caseId === null ? {} : { observations: { some: { AND: [observationScope(auth.actor), { job: { caseId } }] } } },
    ],
  };

  try {
    const prisma = await getPrisma();
    const rows = await prisma.entity.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: MAX_RESULTS,
      select: {
        id: true,
        type: true,
        value: true,
        confidence: true,
        updatedAt: true,
        _count: { select: { observations: { where: observationScope(auth.actor) } } },
      },
    });
    await writeAudit(prisma, request, auth.actor, {
      action: "entity.search",
      targetType: "Entity",
      caseId,
      details: { q, type: type || null, results: rows.length },
    });
    return NextResponse.json(
      rows.map(({ _count, ...row }) => ({ ...row, observations: _count.observations })),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("Error searching entities:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
