import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { parseId } from "@/lib/cases";
import { entityScope, observationScope, relationshipScope } from "@/lib/entities";

export const dynamic = "force-dynamic";

const ENDPOINT = { id: true, type: true, value: true } as const;

/**
 * One entity with the observations and relationships the caller may see.
 * Needs the ANALYST role; the read is recorded in the audit log first.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, "ANALYST", { readOnly: true });
  if (!auth.ok) return authFailureResponse(auth.failure);
  const id = parseId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid entity id" }, { status: 400 });

  try {
    const prisma = await getPrisma();
    const entity = await prisma.entity.findFirst({ where: { AND: [{ id }, entityScope(auth.actor)] } });
    if (!entity) return NextResponse.json({ error: "Entity not found" }, { status: 404 });
    const relScope = relationshipScope(auth.actor);
    const [observations, outgoing, incoming] = await Promise.all([
      prisma.observation.findMany({
        where: { AND: [{ entityId: id }, observationScope(auth.actor)] },
        orderBy: { timestamp: "desc" },
        take: 200,
        include: { originSource: { select: { name: true } } },
      }),
      prisma.relationship.findMany({
        where: { AND: [{ sourceEntityId: id }, relScope] },
        take: 500,
        include: { target: { select: ENDPOINT } },
      }),
      prisma.relationship.findMany({
        where: { AND: [{ targetEntityId: id }, relScope] },
        take: 500,
        include: { source: { select: ENDPOINT } },
      }),
    ]);
    await writeAudit(prisma, request, auth.actor, { action: "entity.view", targetType: "Entity", targetId: id });
    return NextResponse.json(
      {
        entity,
        observations: observations.map(({ originSource, ...o }) => ({ ...o, source: originSource?.name ?? null })),
        relationships: [
          ...outgoing.map((r) => ({ id: r.id, type: r.type, confidence: r.confidence, direction: "out", other: r.target, jobId: r.jobId, updatedAt: r.updatedAt })),
          ...incoming.map((r) => ({ id: r.id, type: r.type, confidence: r.confidence, direction: "in", other: r.source, jobId: r.jobId, updatedAt: r.updatedAt })),
        ],
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("Error reading entity:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Delete an entity on request (a data subject asking for erasure). ADMIN only.
 * Its observations, relationships and events go with it (ON DELETE CASCADE).
 * Job results that mention it are not rewritten here: they are cleared when
 * the job passes DATA_RETENTION_DAYS, or can be removed with the job.
 */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, "ADMIN");
  if (!auth.ok) return authFailureResponse(auth.failure);
  const id = parseId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid entity id" }, { status: 400 });

  try {
    const prisma = await getPrisma();
    const deleted = await prisma.$transaction(async (tx) => {
      const found = await tx.entity.findUnique({ where: { id }, select: { id: true, type: true } });
      if (!found) return null;
      await tx.entity.delete({ where: { id } });
      // The value itself is personal data, so the log keeps only the type.
      await writeAudit(tx, request, auth.actor, {
        action: "entity.delete",
        targetType: "Entity",
        targetId: id,
        details: { type: found.type },
      });
      return found;
    });
    if (!deleted) return NextResponse.json({ error: "Entity not found" }, { status: 404 });
    return NextResponse.json({ deleted: id });
  } catch (error) {
    console.error("Error deleting entity:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
