import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { getDescendants } from "@/lib/catalog";
import { parseLocale } from "@/lib/locale";
import { localizeNode } from "@/lib/osintI18n";

/**
 * GET /api/nodes?parentId=<id|null>  - direct children of a node
 * GET /api/nodes?ancestorId=<id>     - every node below a category
 * Optional `lang=ru` returns category names and tool text in Russian.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const locale = parseLocale(searchParams.get("lang")) ?? "en";
  const ancestorParam = searchParams.get("ancestorId");
  const parentIdParam = searchParams.get("parentId");

  try {
    const prisma = await getPrisma();

    if (ancestorParam !== null) {
      const ancestorId = parseInt(ancestorParam, 10);
      if (isNaN(ancestorId)) {
        return NextResponse.json({ error: "Invalid ancestorId" }, { status: 400 });
      }
      return NextResponse.json(await getDescendants(prisma, ancestorId, locale));
    }

    let parentId: number | null = null;
    if (parentIdParam !== null && parentIdParam !== "null") {
      parentId = parseInt(parentIdParam, 10);
      if (isNaN(parentId)) {
        return NextResponse.json({ error: "Invalid parentId" }, { status: 400 });
      }
    }

    const nodes = await prisma.node.findMany({
      where: {
        parentId: parentId,
      },
      orderBy: {
        name: "asc", // Deterministic ordering
      },
    });

    return NextResponse.json(nodes.map((n) => localizeNode(n, locale)));
  } catch (error) {
    console.error("Error fetching nodes:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
