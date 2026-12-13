import { test } from "node:test";
import assert from "node:assert/strict";
import type { Actor } from "../src/lib/auth";
import { entityScope, neighbourhood, observationScope, relationshipScope, type GraphEdge, type GraphNode } from "../src/lib/entities";

const analyst: Actor = { kind: "user", role: "ANALYST", userId: "a1", email: "a1@example.org" };
const admin: Actor = { kind: "user", role: "ADMIN", userId: "boss", email: "boss@example.org" };
const token: Actor = { kind: "token", role: "ADMIN", userId: null, email: null };

test("an analyst sees entities only through observations of their own jobs", () => {
  assert.deepEqual(observationScope(analyst), { job: { createdById: "a1" } });
  assert.deepEqual(entityScope(analyst), { observations: { some: { job: { createdById: "a1" } } } });
  assert.deepEqual(relationshipScope(analyst), { job: { createdById: "a1" } });
  for (const actor of [admin, token]) {
    assert.deepEqual(entityScope(actor), {});
    assert.deepEqual(relationshipScope(actor), {});
  }
});

// A small synthetic graph: 1 - 2 - 3 - 4, plus 2 - 9 where 9 is hidden.
const NODES: GraphNode[] = [1, 2, 3, 4, 9].map((id) => ({ id, type: "Email", value: `n${id}@example.org` }));
const EDGES: GraphEdge[] = [
  { id: 10, source: 1, target: 2, type: "KNOWS", confidence: 0.5 },
  { id: 11, source: 2, target: 3, type: "KNOWS", confidence: 0.5 },
  { id: 12, source: 3, target: 4, type: "KNOWS", confidence: 0.5 },
  { id: 13, source: 9, target: 2, type: "KNOWS", confidence: 0.5 },
];
const edgesOf = async (ids: number[]) => EDGES.filter((e) => ids.includes(e.source) || ids.includes(e.target));
const nodesFor = async (ids: number[]) => NODES.filter((n) => ids.includes(n.id) && n.id !== 9);
const ids = (graph: { nodes: GraphNode[] }) => graph.nodes.map((n) => n.id).sort((a, b) => a - b);

test("the neighbourhood grows one hop per level and leaves hidden entities out", async () => {
  const one = await neighbourhood(NODES[0], 1, edgesOf, nodesFor);
  assert.deepEqual(ids(one), [1, 2]);
  assert.deepEqual(one.edges.map((e) => e.id), [10]);

  const two = await neighbourhood(NODES[1], 2, edgesOf, nodesFor);
  assert.deepEqual(ids(two), [1, 2, 3, 4]);
  // The edge to the hidden entity 9 is dropped with it.
  assert.deepEqual(two.edges.map((e) => e.id).sort(), [10, 11, 12]);
  assert.equal(two.truncated, false);
});

test("the neighbourhood stops at the node limit and says so", async () => {
  const capped = await neighbourhood(NODES[1], 2, edgesOf, nodesFor, 2);
  assert.equal(capped.nodes.length, 2);
  assert.equal(capped.truncated, true);
  for (const edge of capped.edges) {
    assert.ok(capped.nodes.some((n) => n.id === edge.source) && capped.nodes.some((n) => n.id === edge.target));
  }
});
