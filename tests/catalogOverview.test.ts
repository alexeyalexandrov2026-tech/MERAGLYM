import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { getCatalogOverview, OVERVIEW_TTL_MS, resetCatalogOverviewCache } from "../src/lib/catalog";

const tree = [
  { id: 1, parentId: null, type: "folder", name: "Root", pricing: null, status: null },
  { id: 2, parentId: 1, type: "folder", name: "Email", pricing: null, status: null },
  { id: 3, parentId: 2, type: "url", name: "A", pricing: "free", status: "live" },
  { id: 4, parentId: 2, type: "url", name: "B", pricing: "paid", status: "down" },
  { id: 5, parentId: 1, type: "folder", name: "Archives", pricing: null, status: null },
  { id: 6, parentId: 5, type: "folder", name: "Web", pricing: null, status: null },
  { id: 7, parentId: 6, type: "url", name: "C", pricing: "free", status: "live" },
];

type Row = (typeof tree)[number];

function matches(n: Row, where: Record<string, unknown> = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    const value = n[key as keyof Row];
    if (cond !== null && typeof cond === "object") {
      const c = cond as { in?: unknown[]; not?: unknown };
      if (c.in) return c.in.includes(value);
      return value !== c.not;
    }
    return value === cond;
  });
}

function fakePrisma() {
  const calls = { groupBy: 0 };
  const prisma = {
    node: {
      findMany: async (args: { where?: Record<string, unknown> }) =>
        tree.filter((n) => matches(n, args.where)),
      groupBy: async (args: { by: (keyof Row)[]; where?: Record<string, unknown> }) => {
        calls.groupBy += 1;
        const out = new Map<string, Record<string, unknown> & { _count: { _all: number } }>();
        for (const n of tree.filter((x) => matches(x, args.where))) {
          const key = args.by.map((k) => String(n[k])).join("|");
          const row = out.get(key) ?? { ...Object.fromEntries(args.by.map((k) => [k, n[k]])), _count: { _all: 0 } };
          row._count._all += 1;
          out.set(key, row);
        }
        return [...out.values()];
      },
    },
  } as unknown as PrismaClient;
  return { prisma, calls };
}

test("counts tools per top-level category", async () => {
  resetCatalogOverviewCache();
  const { prisma } = fakePrisma();
  const o = await getCatalogOverview(prisma, "en", 0);
  assert.deepEqual(o.categories.map((c) => [c.key, c.tools, c.free, c.live]), [
    ["Archives", 1, 1, 1],
    ["Email", 2, 1, 1],
  ]);
  assert.deepEqual(o.stats, { tools: 3, categories: 2, free: 2, live: 2 });
});

test("reads the whole tree once per cache period, across request clients", async () => {
  // Cloudflare gets a new Prisma client for every request.
  resetCatalogOverviewCache();
  const first = fakePrisma();
  const second = fakePrisma();
  const third = fakePrisma();
  await getCatalogOverview(first.prisma, "en", 0);
  await getCatalogOverview(second.prisma, "ru", 1000);
  assert.equal(first.calls.groupBy + second.calls.groupBy, 1);
  await getCatalogOverview(third.prisma, "en", OVERVIEW_TTL_MS + 1);
  assert.equal(third.calls.groupBy, 1);
});
