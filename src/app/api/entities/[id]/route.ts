import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { parseIntId } from "@/lib/roles";

export const dynamic = "force-dynamic";

/**
 * Delete an entity with its observations, relationships and events (ADMIN),
 * e.g. on a data subject's erasure request. Jobs keep their stored results
 * until the retention pass clears them; the audit entry records the type and
 * id, not the value.
 */
export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireRole(request, "ADMIN");
  if (!gate.ok) return gate.response;
  const id = parseIntId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid entity id" }, { status: 400 });
  try {
    const prisma = await getPrisma();
    const deleted = await prisma.$transaction(async (tx) => {
      const entity = await tx.entity.findUnique({
        where: { id },
        select: { id: true, type: true, _count: { select: { observations: true } } },
      });
      if (!entity) return null;
      await tx.entity.delete({ where: { id } });
      await writeAudit(tx, gate.principal, request, {
        action: "entity.delete",
        objectType: "entity",
        objectId: id,
        details: { type: entity.type, observations: entity._count.observations },
      });
      return entity;
    });
    if (!deleted) return NextResponse.json({ error: "Entity not found" }, { status: 404 });
    return NextResponse.json({ deleted: id });
  } catch (error) {
    console.error("Error deleting entity:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
