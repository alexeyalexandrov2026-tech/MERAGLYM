import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { parseId } from "@/lib/cases";

export const dynamic = "force-dynamic";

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
