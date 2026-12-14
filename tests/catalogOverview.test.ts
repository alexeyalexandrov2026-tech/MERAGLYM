import { test } from "node:test";
import assert from "node:assert/strict";
import type { PrismaClient } from "@prisma/client";
import { getCatalogOverview, OVERVIEW_TTL_MS, resetCatalogOverviewCache } from "../src/lib/catalog";

const tree = [
  { id: 1, parentId: null, type: "folder", name: "Root", pricing: null, status: null },
  { id: 2, parentId: 1, type: "folder", name: "Email", pricing: null, status: null },
  { id: 3, parentId: 2, type: "url", name: "A", pricing: "free", status: "live" },
  { id: 4, parentId: 2, type: "url", name: "B", pricing: "paid", status: "down" },
];

function fakePrisma() {
  const calls = { skeleton: 0 };
  const prisma = {
    node: {
      findMany: async (args: { where?: { id: { in: number[] } } }) => {
        if (args.where) return tree.filter((n) => args.where!.id.in.includes(n.id));
        calls.skeleton += 1;
        return tree;
      },
    },
  } as unknown as PrismaClient;
  return { prisma, calls };
}

test("counts tools per top-level category", async () => {
  resetCatalogOverviewCache();
  const { prisma } = fakePrisma();
  const o = await getCatalogOverview(prisma, "en", 0);
  assert.deepEqual(o.categories.map((c) => [c.key, c.tools, c.free, c.live]), [["Email", 2, 1, 1]]);
  assert.deepEqual(o.stats, { tools: 2, categories: 1, free: 1, live: 1 });
});

test("reads the whole tree once per cache period, across request clients", async () => {
  // Cloudflare gets a new Prisma client for every request.
  resetCatalogOverviewCache();
  const first = fakePrisma();
  const second = fakePrisma();
  const third = fakePrisma();
  await getCatalogOverview(first.prisma, "en", 0);
  await getCatalogOverview(second.prisma, "ru", 1000);
  assert.equal(first.calls.skeleton + second.calls.skeleton, 1);
  await getCatalogOverview(third.prisma, "en", OVERVIEW_TTL_MS + 1);
  assert.equal(third.calls.skeleton, 1);
});
