import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getPrisma, getDbMode } from "@/lib/prisma";
import { rankNodes, toSearchTerms } from "@/lib/search";
import { parseLocale } from "@/lib/locale";
import { hasCyrillic, localizeNode, translateText } from "@/lib/osintI18n";

// Upper bound on candidate rows fetched before ranking (the whole OSINT tree is
// ~1.4k nodes, so this only guards against pathological queries).
const MAX_CANDIDATES = 2000;
/** Longer queries are cut to this many characters before searching. */
const MAX_QUERY_LENGTH = 200;

export async function GET(request: NextRequest) {
  const query = (request.nextUrl.searchParams.get("q") ?? "").slice(0, MAX_QUERY_LENGTH);
  const locale = parseLocale(request.nextUrl.searchParams.get("lang")) ?? "en";
  const terms = toSearchTerms(query);

  if (terms.length === 0) {
    return NextResponse.json([]);
  }

  try {
    const prisma = await getPrisma();

    // Russian query: the database holds English text, so rank every node by
    // its translated name and description (English kept as a weaker match
    // for mixed queries such as "email адрес"), then load the winners.
    if (hasCyrillic(query)) {
      const all = await prisma.node.findMany({
        select: { id: true, name: true, type: true, description: true },
        take: MAX_CANDIDATES,
      });
      const searchable = all.map((n) => {
        const ru = localizeNode(n, "ru");
        return {
          id: n.id,
          name: ru.name,
          description: [translateText(n.description, "ru"), n.type === "folder" ? n.name : null, n.description]
            .filter(Boolean)
            .join(" "),
        };
      });
      const ids = rankNodes(searchable, query, terms).map((n) => n.id);
      const rows = await prisma.node.findMany({ where: { id: { in: ids } } });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const ordered = ids.map((id) => byId.get(id)).filter((r) => r !== undefined);
      return NextResponse.json(ordered.map((n) => localizeNode(n, locale)));
    }

    // Case-insensitive substring match on every term. PostgreSQL needs
    // `mode: "insensitive"`; SQLite's LIKE is already case-insensitive and its
    // Prisma client does not accept `mode`.
    const insensitive: { mode?: Prisma.QueryMode } =
      getDbMode() === "remote" ? { mode: "insensitive" } : {};
    const candidates = await prisma.node.findMany({
      where: {
        OR: terms.flatMap((term) => [
          { name: { contains: term, ...insensitive } },
          { description: { contains: term, ...insensitive } },
        ]),
      },
      take: MAX_CANDIDATES,
    });

    return NextResponse.json(rankNodes(candidates, query, terms).map((n) => localizeNode(n, locale)));
  } catch (error) {
    console.error("Error executing search:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
