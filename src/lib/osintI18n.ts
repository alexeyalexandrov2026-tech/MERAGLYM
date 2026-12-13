/**
 * Russian translations of the OSINT catalogue text (category names and the
 * descriptive fields of each tool). The source strings stay in the database in
 * English; translations are looked up at request time by a hash of the exact
 * English text, so a string that changes upstream simply falls back to
 * English until it is translated again.
 *
 * Translations live in src/data/osint.ru.json and are maintained with
 * scripts/i18n-ru.ts (see README, "Translating the catalogue"). Nothing here
 * calls a translation service at run time.
 */
import ru from "../data/osint.ru.json";
import type { Locale } from "./i18n";

const RU = ru as Record<string, string>;

/** Node fields whose text is translated. Tool names (type "url") are kept. */
export const TRANSLATED_FIELDS = [
  "name",
  "description",
  "bestFor",
  "input",
  "output",
  "opsecNote",
  "instruction",
] as const;
export type TranslatedField = (typeof TRANSLATED_FIELDS)[number];

/** Collapse whitespace so cosmetic differences do not break a lookup. */
export function normalizeText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Stable 53-bit hash (cyrb53) of the normalized text, in base 36. */
export function textKey(text: string): string {
  const str = normalizeText(text);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The Russian translation of `text`, or undefined when there is none. */
export function lookupRu(text: string): string | undefined {
  return RU[textKey(text)];
}

/** Translate one string; falls back to the original text. */
export function translateText(text: string, locale: Locale): string;
export function translateText(text: string | null, locale: Locale): string | null;
export function translateText(text: string | null, locale: Locale): string | null {
  if (text === null || locale !== "ru") return text;
  return lookupRu(text) ?? text;
}

type LocalizableNode = {
  type?: string | null;
} & Partial<Record<TranslatedField, string | null>>;

/**
 * Return a copy of `node` with its text in `locale`. Folder (category) names
 * are translated; tool names are proper names and stay as they are.
 */
export function localizeNode<T extends LocalizableNode>(node: T, locale: Locale): T {
  if (locale !== "ru") return node;
  const out: T = { ...node };
  for (const field of TRANSLATED_FIELDS) {
    if (field === "name" && node.type !== "folder") continue;
    const value = node[field];
    if (typeof value === "string") {
      (out as Record<string, unknown>)[field] = lookupRu(value) ?? value;
    }
  }
  return out;
}

/** True when the string contains Cyrillic letters. */
export function hasCyrillic(text: string): boolean {
  return /[Ѐ-ӿ]/.test(text);
}
