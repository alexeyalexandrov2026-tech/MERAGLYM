import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { authFailureResponse, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { parseId } from "@/lib/cases";
import { entityScope, neighbourhood, relationshipScope, type GraphEdge, type GraphNode } from "@/lib/entities";

export const dynamic = "force-dynamic";

const NODE = { id: true, type: true, value: true } as const;

/**
 * The relationships around an entity: `depth` 1 or 2 hops, at most 200
 * entities, only those the caller may see. Needs the ANALYST role; logged.
 */
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(request, "ANALYST", { readOnly: true });
  if (!auth.ok) return authFailureResponse(auth.failure);
  const id = parseId((await ctx.params).id);
  if (id === null) return NextResponse.json({ error: "Invalid entity id" }, { status: 400 });
  const depth = new URL(request.url).searchParams.get("depth") === "2" ? 2 : 1;

  try {
    const prisma = await getPrisma();
    const scope = entityScope(auth.actor);
    const relScope = relationshipScope(auth.actor);
    const start = await prisma.entity.findFirst({ where: { AND: [{ id }, scope] }, select: NODE });
    if (!start) return NextResponse.json({ error: "Entity not found" }, { status: 404 });

    const edgesOf = async (ids: number[]): Promise<GraphEdge[]> => {
      const rows = await prisma.relationship.findMany({
        where: { AND: [{ OR: [{ sourceEntityId: { in: ids } }, { targetEntityId: { in: ids } }] }, relScope] },
        take: 2000,
        select: { id: true, sourceEntityId: true, targetEntityId: true, type: true, confidence: true },
      });
      return rows.map((r) => ({ id: r.id, source: r.sourceEntityId, target: r.targetEntityId, type: r.type, confidence: r.confidence }));
    };
    const nodesFor = (ids: number[]): Promise<GraphNode[]> =>
      prisma.entity.findMany({ where: { AND: [{ id: { in: ids } }, scope] }, select: NODE });

    const graph = await neighbourhood(start, depth, edgesOf, nodesFor);
    await writeAudit(prisma, request, auth.actor, {
      action: "entity.graph",
      targetType: "Entity",
      targetId: id,
      details: { depth, nodes: graph.nodes.length },
    });
    return NextResponse.json(graph, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error building entity graph:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
