/**
 * Which entities, observations and relationships an actor may see, and the
 * neighbourhood graph of an entity.
 *
 * Entities are shared by every job that found them. An ANALYST sees an entity
 * only through observations recorded by their own jobs, and relationships
 * reported by their own jobs; an ADMIN (or the admin token) sees everything.
 */
import type { Actor } from "./auth";

const seesAll = (actor: Actor) => actor.kind === "token" || actor.role === "ADMIN";

/** Prisma `where` for Observation rows the actor may see. */
export function observationScope(actor: Actor): object {
  return seesAll(actor) ? {} : { job: { createdById: actor.userId } };
}

/** Prisma `where` for Entity rows the actor may see. */
export function entityScope(actor: Actor): object {
  return seesAll(actor) ? {} : { observations: { some: observationScope(actor) } };
}

/** Prisma `where` for Relationship rows the actor may see. */
export function relationshipScope(actor: Actor): object {
  return seesAll(actor) ? {} : { job: { createdById: actor.userId } };
}

export type GraphNode = { id: number; type: string; value: string };
export type GraphEdge = { id: number; source: number; target: number; type: string; confidence: number };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[]; truncated: boolean };

export const MAX_GRAPH_NODES = 200;

/**
 * Breadth-first neighbourhood of `start`, `depth` hops out, at most `maxNodes`
 * nodes. `edgesOf` returns the visible relationships touching any of the given
 * ids; `nodesFor` returns the visible entities among the given ids. An edge to
 * an entity the actor may not see is left out with that entity.
 */
export async function neighbourhood(
  start: GraphNode,
  depth: number,
  edgesOf: (ids: number[]) => Promise<GraphEdge[]>,
  nodesFor: (ids: number[]) => Promise<GraphNode[]>,
  maxNodes = MAX_GRAPH_NODES,
): Promise<Graph> {
  const nodes = new Map<number, GraphNode>([[start.id, start]]);
  const edges = new Map<number, GraphEdge>();
  let frontier = [start.id];
  let truncated = false;
  for (let hop = 0; hop < depth && frontier.length > 0; hop++) {
    const found = await edgesOf(frontier);
    const unseen = [...new Set(found.flatMap((e) => [e.source, e.target]))].filter((id) => !nodes.has(id));
    const room = maxNodes - nodes.size;
    if (unseen.length > room) truncated = true;
    const added = room > 0 ? await nodesFor(unseen.slice(0, room)) : [];
    for (const node of added) nodes.set(node.id, node);
    for (const edge of found) {
      if (nodes.has(edge.source) && nodes.has(edge.target)) edges.set(edge.id, edge);
    }
    frontier = added.map((node) => node.id);
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()], truncated };
}
