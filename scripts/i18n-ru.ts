/**
 * Maintain the Russian translations of the OSINT catalogue
 * (src/data/osint.ru.json, keyed by a hash of the English text).
 *
 *   npm run i18n:ru -- stats
 *       Coverage per top-level category.
 *   npm run i18n:ru -- list [--category "Dating"] [--all] > todo.tsv
 *       Numbered English strings still missing a translation (or all of them
 *       with --all), one per line: "<n>\t<text>".
 *   npm run i18n:ru -- merge todo.tsv done.tsv
 *       Merge translations written as "<n>\t<russian text>" lines, numbered
 *       like the list they answer, into src/data/osint.ru.json.
 *
 * Strings come from the bundled public/arf.json: folder (category) names and
 * the description, bestFor, input, output and opsecNote of every tool.
 */
import fs from "node:fs";
import path from "node:path";
import { normalizeText, textKey, TRANSLATED_FIELDS } from "../src/lib/osintI18n";

const ROOT = path.resolve(__dirname, "..");
const ARF = path.join(ROOT, "public", "arf.json");
const RU_FILE = path.join(ROOT, "src", "data", "osint.ru.json");

interface ArfNode {
  name: string;
  type?: string;
  children?: ArfNode[];
  [field: string]: unknown;
}

/** Unique source strings grouped by top-level category, in tree order. */
export function collectStrings(tree: ArfNode): Map<string, string[]> {
  const seen = new Set<string>();
  const groups = new Map<string, string[]>();
  const add = (group: string, value: unknown) => {
    if (typeof value !== "string") return;
    const text = normalizeText(value);
    if (!text || seen.has(text)) return;
    seen.add(text);
    groups.get(group)!.push(text);
  };
  const walk = (node: ArfNode, group: string) => {
    for (const field of TRANSLATED_FIELDS) {
      if (field === "name" && node.type !== "folder") continue;
      add(group, node[field]);
    }
    for (const child of node.children ?? []) walk(child, group);
  };
  for (const top of tree.children ?? []) {
    groups.set(top.name, []);
    walk(top, top.name);
  }
  return groups;
}

function loadRu(): Record<string, string> {
  return JSON.parse(fs.readFileSync(RU_FILE, "utf8"));
}

function saveRu(ru: Record<string, string>): void {
  const keys = Object.keys(ru).sort();
  const body = keys.map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(ru[k])}`).join(",\n");
  fs.writeFileSync(RU_FILE, keys.length ? `{\n${body}\n}\n` : "{}\n");
}

function readNumbered(file: string): Map<number, string> {
  const out = new Map<number, string>();
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const tab = line.indexOf("\t");
    const n = Number(line.slice(0, tab));
    if (tab < 1 || !Number.isInteger(n)) throw new Error(`Bad line in ${file}: ${line.slice(0, 80)}`);
    if (out.has(n)) throw new Error(`Duplicate number ${n} in ${file}`);
    out.set(n, normalizeText(line.slice(tab + 1)));
  }
  return out;
}

function main(argv: string[]): void {
  const [cmd, ...rest] = argv;
  const tree = JSON.parse(fs.readFileSync(ARF, "utf8")) as ArfNode;
  const groups = collectStrings(tree);
  const ru = loadRu();

  if (cmd === "stats") {
    let total = 0;
    let done = 0;
    for (const [group, strings] of groups) {
      const d = strings.filter((s) => ru[textKey(s)]).length;
      total += strings.length;
      done += d;
      console.log(`${String(d).padStart(5)} / ${String(strings.length).padEnd(5)} ${group}`);
    }
    console.log(`${String(done).padStart(5)} / ${total} total`);
    return;
  }

  if (cmd === "list") {
    const all = rest.includes("--all");
    const ci = rest.indexOf("--category");
    const only = ci >= 0 ? rest[ci + 1] : undefined;
    let n = 0;
    for (const [group, strings] of groups) {
      if (only && group !== only) continue;
      for (const s of strings) {
        if (!all && ru[textKey(s)]) continue;
        n += 1;
        console.log(`${n}\t${s}`);
      }
    }
    console.error(`${n} strings`);
    return;
  }

  if (cmd === "merge") {
    const [srcFile, trFile] = rest;
    if (!srcFile || !trFile) throw new Error("usage: merge <list.tsv> <translations.tsv>");
    const src = readNumbered(srcFile);
    const tr = readNumbered(trFile);
    const missing = [...src.keys()].filter((n) => !tr.get(n));
    const extra = [...tr.keys()].filter((n) => !src.has(n));
    if (extra.length) throw new Error(`Translations with no source line: ${extra.join(", ")}`);
    for (const [n, text] of tr) ru[textKey(src.get(n)!)] = text;
    saveRu(ru);
    console.log(`merged ${tr.size}; missing ${missing.length}${missing.length ? `: ${missing.join(", ")}` : ""}`);
    return;
  }

  throw new Error("usage: i18n-ru.ts stats | list [--category NAME] [--all] | merge <list.tsv> <translations.tsv>");
}

if (require.main === module) {
  main(process.argv.slice(2));
}
