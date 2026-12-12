import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  hasCyrillic,
  localizeNode,
  lookupRu,
  normalizeText,
  textKey,
  translateText,
} from "../src/lib/osintI18n";
import { collectStrings } from "../scripts/i18n-ru";

const tree = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "public", "arf.json"), "utf8"));
const groups = collectStrings(tree);
const allStrings = [...groups.values()].flat();

test("textKey ignores whitespace differences and has no collisions on the catalogue", () => {
  assert.equal(textKey("Dating  apps\n"), textKey("Dating apps"));
  assert.notEqual(textKey("Dating"), textKey("dating"));
  const keys = new Set(allStrings.map(textKey));
  assert.equal(keys.size, allStrings.length);
});

test("every category name and tool text in public/arf.json has a Russian translation", () => {
  const missing = allStrings.filter((s) => !lookupRu(s));
  assert.equal(
    missing.length,
    0,
    `${missing.length} strings lack a translation; run "npm run i18n:ru -- list" (first: ${missing
      .slice(0, 3)
      .join(" | ")})`,
  );
});

test("translations are Russian text, not copies of the English", () => {
  // Acronym-only strings ("URL", "DNS") and one-word platform names ("Instagram", "Windows",
  // "TOR" -> "Tor") stay in Latin script.
  const acronymOnly = /^[A-Z0-9 .,/()&+\-:#@_']+$/;
  const singleName = /^[A-Za-z][A-Za-z0-9.+\-]*$/;
  const bad = allStrings.filter((s) => {
    const ru = lookupRu(s);
    if (!ru) return false;
    if (hasCyrillic(ru)) return false;
    return !(acronymOnly.test(s) && ru === s) && !singleName.test(s);
  });
  assert.deepEqual(bad.slice(0, 5), []);
});

test("localizeNode translates categories and text but keeps tool names", () => {
  const category = allStrings.find((s) => s === "Dating")!;
  const folder = { name: category, type: "folder", description: null };
  const ru = localizeNode(folder, "ru");
  assert.notEqual(ru.name, "Dating");
  assert.ok(hasCyrillic(ru.name));
  assert.equal(localizeNode(folder, "en"), folder);

  const tool = { name: "Dating", type: "url", description: "No such description here." };
  const out = localizeNode(tool, "ru");
  assert.equal(out.name, "Dating", "tool names are not translated");
  assert.equal(out.description, "No such description here.", "unknown text falls back to English");
});

test("translateText falls back and passes null through", () => {
  assert.equal(translateText(null, "ru"), null);
  assert.equal(translateText("Unknown words", "ru"), "Unknown words");
  assert.equal(translateText("Dating", "en"), "Dating");
  assert.equal(normalizeText("  a \t b "), "a b");
});
