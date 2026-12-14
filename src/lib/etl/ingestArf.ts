import { promises as fs } from "fs";
import path from "path";

/**
 * TypeScript port of python/meraglym/etl/ingest_arf.py.
 *
 * Recursively ingests the OSINT framework tree (arf.json) into the `Node`
 * table, upserting by (name, parentId) so re-running is idempotent. Siblings that
 * share a name (e.g. two "SunCalc" sites) are told apart by their URL, so neither
 * overwrites the other; a node with a unique name matches the row with its URL
 * if there is one, else its name alone, so a changed URL updates it in place.
 * Used both
 * by the desktop seed-database build and by the in-app "refresh sources" route,
 * which removes the need to bundle a Python runtime.
 */

export interface ArfNode {
  name: string;
  type?: string;
  url?: string;
  description?: string;
  status?: string;
  pricing?: string;
  bestFor?: string;
  input?: string;
  output?: string;
  opsec?: string;
  opsecNote?: string;
  localInstall?: boolean;
  googleDork?: boolean;
  registration?: boolean;
  editUrl?: boolean;
  api?: boolean;
  invitationOnly?: boolean;
  deprecated?: boolean;
  instruction?: string;
  command?: string;
  platform?: string;
  stars?: number;
  lastActivity?: string;
  archived?: boolean;
  children?: ArfNode[];
}

/** The Node create payload (parentId supplied separately by the walker). */
interface NodeData {
  name: string;
  parentId: number | null;
  type: string;
  url: string | null;
  description: string | null;
  status: string | null;
  pricing: string | null;
  bestFor: string | null;
  input: string | null;
  output: string | null;
  opsec: string | null;
  opsecNote: string | null;
  localInstall: boolean | null;
  googleDork: boolean | null;
  registration: boolean | null;
  editUrl: boolean | null;
  api: boolean | null;
  invitationOnly: boolean | null;
  deprecated: boolean | null;
  instruction: string | null;
  command: string | null;
  platform: string | null;
  stars: number | null;
  lastActivity: string | null;
  archived: boolean | null;
}

interface NodeRecord {
  id: number;
}

type NodeFields = Omit<NodeData, "parentId">;

/** A stored Node row: its id and the fields this module writes. */
export type NodeRow = NodeRecord & NodeFields;

const NODE_FIELDS = [
  "name", "type", "url", "description", "status", "pricing", "bestFor", "input", "output",
  "opsec", "opsecNote", "localInstall", "googleDork", "registration", "editUrl", "api",
  "invitationOnly", "deprecated", "instruction", "command", "platform", "stars", "lastActivity",
  "archived",
] as const satisfies readonly (keyof NodeFields)[];

/**
 * Install details and rating are kept when a source leaves them out: the
 * upstream OSINT Framework tree has none of them, and refreshing from it must
 * not erase what the bundled catalog added.
 */
const KEEP_IF_ABSENT = [
  "instruction", "command", "platform", "stars", "lastActivity", "archived",
] as const satisfies readonly (keyof NodeFields)[];

/**
 * Minimal structural view of the parts of the Prisma client this module needs.
 * Both the Postgres and SQLite generated clients satisfy it; call sites pass
 * their client with a cast.
 */
export interface PrismaNodeClient {
  node: {
    findMany(args: { where: { parentId: number | null }; orderBy: { id: "asc" } }): Promise<NodeRow[]>;
    create(args: { data: NodeData }): Promise<NodeRecord>;
    update(args: {
      where: { id: number };
      data: NodeFields;
    }): Promise<NodeRecord>;
  };
}

export interface IngestOptions {
  /** URL (https, on an allowed host) or filesystem path. Defaults to the bundled snapshot. */
  source?: string;
}

export interface IngestResult {
  inserted: number;
  /** Existing rows whose fields changed and were written. */
  updated: number;
  /** Existing rows already up to date: matched, not written. */
  unchanged: number;
  total: number;
}

/**
 * Largest tree accepted from the network: the OSINT Framework arf.json is about
 * 1 MB, the full catalog (data/catalog/catalog.json) a few tens of MB.
 */
export const MAX_ARF_BYTES = 64 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 30_000;

/**
 * Hosts a refresh may download arf.json from: ARF_SOURCE_HOSTS (comma-separated)
 * or, by default, only raw.githubusercontent.com, where the OSINT Framework
 * publishes it. A fixed list keeps the server from being pointed at internal
 * addresses (SSRF).
 */
export function allowedArfHosts(): string[] {
  return (process.env.ARF_SOURCE_HOSTS ?? "raw.githubusercontent.com")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

/** Why `source` may not be downloaded, or null when it may. */
export function checkArfSource(source: string): string | null {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return "source must be an https:// URL";
  }
  if (url.protocol !== "https:") return "source must be an https:// URL";
  if (url.username || url.password) return "source must not contain credentials";
  if (url.port && url.port !== "443") return "source must use the default https port";
  const hosts = allowedArfHosts();
  if (!hosts.includes(url.hostname.toLowerCase())) {
    return `source host must be one of: ${hosts.join(", ")}`;
  }
  return null;
}

/**
 * The URL a refresh downloads for `source`, rebuilt so that its host is the
 * matching entry of allowedArfHosts() rather than text from the request; only
 * the path and query are taken from `source`. Throws when checkArfSource
 * rejects it.
 */
export function arfDownloadUrl(source: string): URL {
  const problem = checkArfSource(source);
  if (problem) throw new Error(problem);
  const requested = new URL(source);
  const host = allowedArfHosts().find((h) => h === requested.hostname.toLowerCase());
  if (!host) throw new Error("source host is not allowed");
  const url = new URL(`https://${host}/`);
  // Assigned field by field: resolving the path against the host would let a
  // path such as "//other.host/x" pick another host.
  url.pathname = requested.pathname;
  url.search = requested.search;
  return url;
}

function resolveType(node: ArfNode): string {
  if (node.type) return node.type;
  return node.children && node.children.length > 0 ? "folder" : "url";
}

function toNodeData(node: ArfNode, parentId: number | null): NodeData {
  return {
    name: node.name,
    parentId,
    type: resolveType(node),
    url: node.url ?? null,
    description: node.description ?? null,
    status: node.status ?? null,
    pricing: node.pricing ?? null,
    bestFor: node.bestFor ?? null,
    input: node.input ?? null,
    output: node.output ?? null,
    opsec: node.opsec ?? null,
    opsecNote: node.opsecNote ?? null,
    localInstall: node.localInstall ?? null,
    googleDork: node.googleDork ?? null,
    registration: node.registration ?? null,
    editUrl: node.editUrl ?? null,
    api: node.api ?? null,
    invitationOnly: node.invitationOnly ?? null,
    deprecated: node.deprecated ?? null,
    instruction: node.instruction ?? null,
    command: node.command ?? null,
    platform: node.platform ?? null,
    stars: node.stars ?? null,
    lastActivity: node.lastActivity ?? null,
    archived: node.archived ?? null,
  };
}

/** The default bundled snapshot lives in the app's public directory. */
export function defaultArfPath(): string {
  return path.join(process.cwd(), "public", "arf.json");
}

/** Download `source` with a time limit and a size cap, following no redirects. */
async function downloadArf(source: string): Promise<string> {
  const url = arfDownloadUrl(source);
  // A redirect could lead off the allowed hosts, so it is an error.
  const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) {
    throw new Error(`Failed to download arf.json: ${res.status} ${res.statusText}`);
  }
  const declared = Number(res.headers.get("content-length") ?? "0");
  if (declared > MAX_ARF_BYTES) throw new Error(`arf.json is larger than ${MAX_ARF_BYTES} bytes`);
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_ARF_BYTES) {
      await reader.cancel();
      throw new Error(`arf.json is larger than ${MAX_ARF_BYTES} bytes`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function loadArf(source: string): Promise<ArfNode[]> {
  let raw: string;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) {
    raw = await downloadArf(source);
  } else {
    raw = await fs.readFile(source, "utf-8");
  }

  const data = JSON.parse(raw) as ArfNode | ArfNode[];
  return Array.isArray(data) ? data : [data];
}

/** Names that occur more than once among `siblings`. */
export function duplicateNames(siblings: readonly ArfNode[]): Set<string> {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const node of siblings) {
    if (seen.has(node.name)) duplicated.add(node.name);
    seen.add(node.name);
  }
  return duplicated;
}

/**
 * Ingest the arf.json tree into the Node table via the provided Prisma client.
 * Upserts by (name, parentId), plus url for siblings that share a name, so it
 * is safe to run repeatedly.
 */
export async function ingestArf(
  prisma: PrismaNodeClient,
  opts: IngestOptions = {},
): Promise<IngestResult> {
  const source = opts.source ?? defaultArfPath();
  const roots = await loadArf(source);

  const result: IngestResult = { inserted: 0, updated: 0, unchanged: 0, total: 0 };

  // One query reads a folder's existing children; rows already up to date are
  // not written, so a refresh with few changes makes few round trips.
  const walkLevel = async (siblings: ArfNode[], parentId: number | null): Promise<void> => {
    const existing = await prisma.node.findMany({ where: { parentId }, orderBy: { id: "asc" } });
    const duplicated = duplicateNames(siblings);
    for (const node of siblings) {
      result.total += 1;
      const { parentId: _parentId, ...fields } = toNodeData(node, parentId);
      void _parentId;

      // A row with the same URL is this node even when its name is unique here:
      // the folder may still hold a same-named row a removed sibling left behind,
      // and that one must stay as it is. Oldest row first, so repeated runs agree.
      const match =
        existing.find((r) => r.name === node.name && r.url === fields.url) ??
        (duplicated.has(node.name) ? undefined : existing.find((r) => r.name === node.name));

      let nodeId: number;
      if (match) {
        nodeId = match.id;
        for (const f of KEEP_IF_ABSENT) {
          if (fields[f] === null) (fields as Record<string, unknown>)[f] = match[f] ?? null;
        }
        if (NODE_FIELDS.some((f) => (match[f] ?? null) !== fields[f])) {
          await prisma.node.update({ where: { id: match.id }, data: fields });
          Object.assign(match, fields);
          result.updated += 1;
        } else {
          result.unchanged += 1;
        }
      } else {
        const created = await prisma.node.create({ data: { ...fields, parentId } });
        nodeId = created.id;
        existing.push({ id: created.id, ...fields }); // an exact duplicate sibling finds it
        result.inserted += 1;
      }

      if (node.children && node.children.length > 0) {
        await walkLevel(node.children, nodeId);
      }
    }
  };

  await walkLevel(roots, null);

  return result;
}
