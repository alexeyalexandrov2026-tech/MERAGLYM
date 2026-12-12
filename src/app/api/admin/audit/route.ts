import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { isUuid, parseIntId } from "@/lib/roles";

export const dynamic = "force-dynamic";

/**
 * The audit log, newest first (ADMIN). Filters: `caseId`, `actorId`,
 * `action`; `before=<id>` pages back; `limit` up to 500 (default 100).
 */
export async function GET(request: Request) {
  const gate = await requireRole(request, "ADMIN");
  if (!gate.ok) return gate.response;
  const params = new URL(request.url).searchParams;
  const where: Prisma.AuditLogWhereInput = {};
  const caseId = params.get("caseId");
  if (caseId !== null) {
    const id = parseIntId(caseId);
    if (id === null) return NextResponse.json({ error: "Invalid caseId" }, { status: 400 });
    where.caseId = id;
  }
  const actorId = params.get("actorId");
  if (actorId !== null) {
    if (!isUuid(actorId)) return NextResponse.json({ error: "Invalid actorId" }, { status: 400 });
    where.actorId = actorId;
  }
  const action = params.get("action");
  if (action !== null) {
    if (!/^[a-z][a-z._]{0,63}$/.test(action)) return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    where.action = action;
  }
  const before = params.get("before");
  if (before !== null) {
    const id = parseIntId(before);
    if (id === null) return NextResponse.json({ error: "Invalid before" }, { status: 400 });
    where.id = { lt: id };
  }
  const limit = Math.min(parseIntId(params.get("limit")) ?? 100, 500);
  try {
    const prisma = await getPrisma();
    const entries = await prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, take: limit });
    return NextResponse.json(entries, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error reading audit log:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
