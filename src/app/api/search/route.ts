import { NextRequest, NextResponse } from "next/server";
import type { Prisma, PrismaClient } from "@prisma/client";
import { getPrisma, getDbMode } from "@/lib/prisma";
import { MAX_RESULTS, rankNodes, toSearchTerms } from "@/lib/search";
import { parseLocale } from "@/lib/locale";
import { hasCyrillic, localizeNode, translateText } from "@/lib/osintI18n";

/** Upper bound on rows fetched for ranking by one database query. */
const MAX_CANDIDATES = 5000;
/** Longer queries are cut to this many characters before searching. */
const MAX_QUERY_LENGTH = 200;
/** How long the translated search index is reused before it is rebuilt. */
const RU_INDEX_TTL_MS = 5 * 60 * 1000;

type Candidate = { id: number; name: string; type: string; description: string | null };

const candidateSelect = { id: true, name: true, type: true, description: true, command: true } as const;

/**
 * Ranking reads only name and description, so a tool's install command is
 * appended to its description: "winget", "pip" or a package id find it too.
 */
function withCommand(n: Candidate & { command: string | null }): Candidate {
  return {
    id: n.id,
    name: n.name,
    type: n.type,
    description: n.command ? [n.description, n.command].filter(Boolean).join(" ") : n.description,
  };
}

/** `contains` filters for one term on name and description, case-insensitive. */
function termFilters(term: string): Prisma.NodeWhereInput[] {
  // PostgreSQL needs `mode: "insensitive"`; SQLite's LIKE is already
  // case-insensitive and its Prisma client does not accept `mode`.
  const insensitive: { mode?: Prisma.QueryMode } = getDbMode() === "remote" ? { mode: "insensitive" } : {};
  return [
    { name: { contains: term, ...insensitive } },
    { description: { contains: term, ...insensitive } },
    { command: { contains: term, ...insensitive } },
  ];
}

/**
 * Candidates for `terms`: first the nodes that contain every term (few and
 * precise even in a large catalogue); only when those are too few for a full
 * result page, also the nodes that contain any term.
 */
async function findCandidates(prisma: PrismaClient, terms: string[]): Promise<Candidate[]> {
  const all = await prisma.node.findMany({
    where: { AND: terms.map((term) => ({ OR: termFilters(term) })) },
    select: candidateSelect,
    take: MAX_CANDIDATES,
  });
  if (all.length >= MAX_RESULTS || terms.length === 1) return all.map(withCommand);
  const any = await prisma.node.findMany({
    where: { OR: terms.flatMap(termFilters) },
    select: candidateSelect,
    take: MAX_CANDIDATES,
  });
  const seen = new Set(all.map((n) => n.id));
  return [...all, ...any.filter((n) => !seen.has(n.id))].map(withCommand);
}

/** Load full rows for ranked ids, keeping their order. */
async function loadInOrder(prisma: PrismaClient, ids: number[]) {
  const rows = await prisma.node.findMany({ where: { id: { in: ids } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((r) => r !== undefined);
}

// Russian text of every node, built from the translation table. Rebuilt at
// most every RU_INDEX_TTL_MS, so a Russian query does not translate the whole
// catalogue each time.
let ruIndex: { builtAt: number; items: Candidate[] } | null = null;

async function getRuIndex(prisma: PrismaClient): Promise<Candidate[]> {
  if (ruIndex && Date.now() - ruIndex.builtAt < RU_INDEX_TTL_MS) return ruIndex.items;
  const all = await prisma.node.findMany({ select: candidateSelect });
  const items = all.map((n) => {
    const ru = localizeNode(n, "ru");
    return {
      id: n.id,
      type: n.type,
      name: ru.name ?? n.name,
      // English kept as a weaker match for mixed queries such as "email адрес".
      description: [translateText(n.description, "ru"), n.type === "folder" ? n.name : null, n.description, n.command]
        .filter(Boolean)
        .join(" "),
    };
  });
  ruIndex = { builtAt: Date.now(), items };
  return items;
}

export async function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);
  const locale = parseLocale(request.nextUrl.searchParams.get("lang")) ?? "en";
  const terms = toSearchTerms(query);

  if (terms.length === 0) {
    return NextResponse.json([]);
  }

  try {
    const prisma = await getPrisma();

    let candidates: Candidate[];
    if (hasCyrillic(query)) {
      // Russian query: rank by the translated text, plus nodes whose own text
      // is in Russian (found directly in the database).
      const translated = await getRuIndex(prisma);
      const native = await findCandidates(prisma, terms);
      const nativeIds = new Set(native.map((n) => n.id));
      candidates = [...native, ...translated.filter((n) => !nativeIds.has(n.id))];
    } else {
      candidates = await findCandidates(prisma, terms);
    }

    const ids = rankNodes(candidates, query, terms).map((n) => n.id);
    const ordered = await loadInOrder(prisma, ids);
    return NextResponse.json(ordered.map((n) => localizeNode(n, locale)));
  } catch (error) {
    console.error("Error executing search:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
