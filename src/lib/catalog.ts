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

type Counts = { tools: number; free: number; live: number };

interface OverviewCounts {
  ids: number[];
  counts: Map<number, Counts>;
  stats: CatalogOverview["stats"];
}

/**
 * Counting every category means reading the whole tree (tens of thousands of
 * rows once tool lists are imported), so the result is kept for a few minutes,
 * like the search route's Russian index. New imports show up after that.
 */
export const OVERVIEW_TTL_MS = 5 * 60 * 1000;
// Not keyed by the client: on Cloudflare getPrisma() makes a new client for
// every request, while the process always reads the same database.
let overviewCache: { at: number; value: OverviewCounts } | null = null;

/** Forget cached counts (tests, and callers that just changed the tree). */
export function resetCatalogOverviewCache(): void {
  overviewCache = null;
}

const SKELETON = { id: true, parentId: true, type: true, name: true, pricing: true, status: true } as const;

/**
 * Tool counts per top-level category without reading every tool: the folders
 * (about a thousand) and the tools grouped by folder, pricing and status
 * (about as many rows) are enough. Plain Prisma queries, so the same code runs
 * on PostgreSQL and on the desktop app's SQLite.
 */
async function loadCounts(prisma: PrismaClient): Promise<OverviewCounts> {
  const roots: Skeleton[] = await prisma.node.findMany({ where: { parentId: null }, select: SKELETON });
  const top: Skeleton[] =
    roots.length === 1 && roots[0].type === "folder"
      ? [...roots, ...(await prisma.node.findMany({ where: { parentId: roots[0].id }, select: SKELETON }))]
      : roots;
  const ids = topLevelIds(top);

  const folders = await prisma.node.findMany({
    where: { type: "folder" },
    select: { id: true, parentId: true },
  });
  const parentOf = new Map(folders.map((f) => [f.id, f.parentId]));
  const topIds = new Set(ids);
  // The top-level category a folder sits in (itself if it is one).
  const categoryOf = new Map<number, number | null>();
  const resolve = (id: number): number | null => {
    if (categoryOf.has(id)) return categoryOf.get(id)!;
    const chain: number[] = [];
    let cur: number | null | undefined = id;
    let found: number | null = null;
    while (cur !== null && cur !== undefined && chain.length <= folders.length) {
      if (topIds.has(cur)) {
        found = cur;
        break;
      }
      if (categoryOf.has(cur)) {
        found = categoryOf.get(cur)!;
        break;
      }
      chain.push(cur);
      cur = parentOf.get(cur);
    }
    for (const c of chain) categoryOf.set(c, found);
    return found;
  };

  const groups = await prisma.node.groupBy({
    by: ["parentId", "pricing", "status"],
    where: { type: { not: "folder" } },
    _count: { _all: true },
  });
  const counts = new Map<number, Counts>(ids.map((id) => [id, { tools: 0, free: 0, live: 0 }]));
  const stats = { tools: 0, categories: ids.length, free: 0, live: 0 };
  for (const g of groups) {
    const n = g._count._all;
    const free = isFree(g.pricing) ? n : 0;
    const live = g.status === "live" ? n : 0;
    stats.tools += n;
    stats.free += free;
    stats.live += live;
    const category = g.parentId === null ? null : resolve(g.parentId);
    const acc = category === null ? undefined : counts.get(category);
    if (acc) {
      acc.tools += n;
      acc.free += free;
      acc.live += live;
    }
  }
  return { ids, counts, stats };
}

export async function getCatalogOverview(
  prisma: PrismaClient,
  locale: Locale,
  now: number = Date.now(),
): Promise<CatalogOverview> {
  if (!overviewCache || now - overviewCache.at > OVERVIEW_TTL_MS) {
    overviewCache = { at: now, value: await loadCounts(prisma) };
  }
  const { ids, counts, stats } = overviewCache.value;

  const full = await prisma.node.findMany({ where: { id: { in: ids } } });
  const byId = new Map(full.map((n) => [n.id, n]));
  const topNodes = ids.map((id) => byId.get(id)).filter((n): n is Node => !!n);

  const categories = topNodes.map((node) => ({
    id: node.id,
    name: localizeNode(node, locale).name,
    key: node.name,
    ...(counts.get(node.id) ?? { tools: 0, free: 0, live: 0 }),
  }));
  return {
    topNodes: topNodes.map((n) => localizeNode(n, locale)),
    categories,
    stats: { ...stats, categories: categories.length },
  };
}

/** Maximum depth walked below a category (the bundled tree is 5 deep). */
const MAX_DEPTH = 10;
/**
 * Most nodes returned for one category. Imported tool lists make categories of
 * thousands; the category view renders them in pages (see CategoryView).
 */
export const MAX_DESCENDANTS = 5000;

/**
 * Every node below `ancestorId` (folders and tools), localized, at most
 * MAX_DESCENDANTS. Returns null when `ancestorId` does not exist or is the
 * catalogue's single root folder, so the whole catalogue is not handed out in
 * one request. (When a tree has several roots, those roots are the categories;
 * see topLevelIds.)
 */
export async function getDescendants(prisma: PrismaClient, ancestorId: number, locale: Locale): Promise<Node[] | null> {
  const ancestor = await prisma.node.findUnique({ where: { id: ancestorId }, select: { parentId: true } });
  if (!ancestor) return null;
  if (ancestor.parentId === null && (await prisma.node.count({ where: { parentId: null } })) === 1) return null;
  const out: Node[] = [];
  let frontier = [ancestorId];
  for (let depth = 0; depth < MAX_DEPTH && frontier.length && out.length < MAX_DESCENDANTS; depth++) {
    const level = await prisma.node.findMany({
      where: { parentId: { in: frontier } },
      orderBy: { name: "asc" },
      take: MAX_DESCENDANTS - out.length,
    });
    out.push(...level);
    frontier = level.filter((n) => n.type === "folder").map((n) => n.id);
  }
  return out.map((n) => localizeNode(n, locale));
}
