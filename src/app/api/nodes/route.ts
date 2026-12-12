import { NextRequest, NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { getDescendants } from "@/lib/catalog";
import { parseLocale } from "@/lib/locale";
import { localizeNode } from "@/lib/osintI18n";

/**
 * GET /api/nodes?parentId=<id|null>  - direct children of a node
 * GET /api/nodes?ancestorId=<id>     - every node below a category (not a root)
 * Optional `lang=ru` returns category names and tool text in Russian.
 */

/** A node id: a positive integer that fits the database column. */
function parseId(value: string): number | null {
  if (!/^\d{1,10}$/.test(value)) return null;
  const id = Number(value);
  return id > 0 && id <= 2147483647 ? id : null;
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const locale = parseLocale(searchParams.get("lang")) ?? "en";
  const ancestorParam = searchParams.get("ancestorId");
  const parentIdParam = searchParams.get("parentId");

  try {
    const prisma = await getPrisma();

    if (ancestorParam !== null) {
      const ancestorId = parseId(ancestorParam);
      if (ancestorId === null) {
        return NextResponse.json({ error: "Invalid ancestorId" }, { status: 400 });
      }
      const nodes = await getDescendants(prisma, ancestorId, locale);
      if (nodes === null) {
        return NextResponse.json({ error: "ancestorId must be a category" }, { status: 400 });
      }
      return NextResponse.json(nodes);
    }

    let parentId: number | null = null;
    if (parentIdParam !== null && parentIdParam !== "null") {
      parentId = parseId(parentIdParam);
      if (parentId === null) {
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
