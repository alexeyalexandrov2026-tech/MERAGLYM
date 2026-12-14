/**
 * Add Russian translations for catalog strings to src/data/osint.ru.json.
 * Usage: ts-node --transpile-only -P scripts/tsconfig.json scripts/catalog/merge-ru.ts <pairs.json>
 * where pairs.json is {"<English text>": "<Russian text>"}. Existing entries
 * for the same text are replaced.
 */
import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { textKey } from "../../src/lib/osintI18n";

const RU_FILE = path.resolve(__dirname, "..", "..", "src", "data", "osint.ru.json");
const pairs = JSON.parse(readFileSync(process.argv[2], "utf-8")) as Record<string, string>;
const ru = JSON.parse(readFileSync(RU_FILE, "utf-8")) as Record<string, string>;
for (const [en, text] of Object.entries(pairs)) ru[textKey(en)] = text;
const sorted = Object.fromEntries(Object.entries(ru).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(RU_FILE, JSON.stringify(sorted, null, 2) + "\n", "utf-8");
console.log(`osint.ru.json: ${Object.keys(sorted).length} entries (${Object.keys(pairs).length} merged)`);
