/**
 * Read-side helpers for the OSINT catalogue tree shared by the home page and
 * the /api/nodes route: top-level categories with tool counts, and all
 * descendants of a category.
 */
import type { Node, PrismaClient } from "@prisma/client";
import type { Locale } from "./i18n";
import { localizeNode } from "./osintI18n";
import { isFree } from "./pricing";

export interface CategorySummary {
  id: number;
  /** Name in the requested locale. */
  name: string;
  /** Original (English) name; keys the icon and blurb in the UI dictionary. */
  key: string;
  tools: number;
  free: number;
  live: number;
}

export interface CatalogOverview {
  /** Top-level category nodes, localized, for the tree. */
  topNodes: Node[];
  categories: CategorySummary[];
  stats: { tools: number; categories: number; free: number; live: number };
}

type Skeleton = Pick<Node, "id" | "parentId" | "type" | "name" | "pricing" | "status">;

/**
 * The tree's top-level categories. The bundled tree has one root folder
 * ("OSINT Framework"), so its children are the real categories.
 */
function topLevelIds(nodes: Skeleton[]): number[] {
  const roots = nodes.filter((n) => n.parentId === null);
  if (roots.length === 1 && roots[0].type === "folder") {
    return nodes
      .filter((n) => n.parentId === roots[0].id)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((n) => n.id);
  }
  return roots.sort((a, b) => a.name.localeCompare(b.name)).map((n) => n.id);
}

export async function getCatalogOverview(prisma: PrismaClient, locale: Locale): Promise<CatalogOverview> {
  const skeleton: Skeleton[] = await prisma.node.findMany({
    select: { id: true, parentId: true, type: true, name: true, pricing: true, status: true },
  });
  const children = new Map<number, Skeleton[]>();
  for (const n of skeleton) {
    if (n.parentId === null) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  const count = (id: number) => {
    const acc = { tools: 0, free: 0, live: 0 };
    const stack = [...(children.get(id) ?? [])];
    while (stack.length) {
      const n = stack.pop()!;
      if (n.type === "folder") {
        stack.push(...(children.get(n.id) ?? []));
        continue;
      }
      acc.tools += 1;
      if (isFree(n.pricing)) acc.free += 1;
      if (n.status === "live") acc.live += 1;
    }
    return acc;
  };

  const ids = topLevelIds(skeleton);
  const full = await prisma.node.findMany({ where: { id: { in: ids } } });
  const byId = new Map(full.map((n) => [n.id, n]));
  const topNodes = ids.map((id) => byId.get(id)).filter((n): n is Node => !!n);

  const categories = topNodes.map((node) => ({
    id: node.id,
    name: localizeNode(node, locale).name,
    key: node.name,
    ...count(node.id),
  }));
  const tools = skeleton.filter((n) => n.type !== "folder");
  return {
    topNodes: topNodes.map((n) => localizeNode(n, locale)),
    categories,
    stats: {
      tools: tools.length,
      categories: categories.length,
      free: tools.filter((n) => isFree(n.pricing)).length,
      live: tools.filter((n) => n.status === "live").length,
    },
  };
}

/** Maximum depth walked below a category (the bundled tree is 5 deep). */
const MAX_DEPTH = 10;

/** Every node below `ancestorId` (folders and tools), localized. */
export async function getDescendants(prisma: PrismaClient, ancestorId: number, locale: Locale): Promise<Node[]> {
  const out: Node[] = [];
  let frontier = [ancestorId];
  for (let depth = 0; depth < MAX_DEPTH && frontier.length; depth++) {
    const level = await prisma.node.findMany({
      where: { parentId: { in: frontier } },
      orderBy: { name: "asc" },
    });
    out.push(...level);
    frontier = level.filter((n) => n.type === "folder").map((n) => n.id);
  }
  return out.map((n) => localizeNode(n, locale));
}
