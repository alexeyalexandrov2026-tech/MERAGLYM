import { i18nConfig, type Locale } from "./i18n";

/** Cookie that stores the visitor's chosen language. */
export const LOCALE_COOKIE = "lang";

/** A supported locale, or undefined. */
export function parseLocale(value: string | null | undefined): Locale | undefined {
  const v = value?.trim().toLowerCase();
  return (i18nConfig.locales as readonly string[]).includes(v ?? "") ? (v as Locale) : undefined;
}

/**
 * The language to show: the saved choice first, then the browser's preferred
 * languages (Accept-Language, in order), then English.
 */
export function resolveLocale(cookieValue: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  const saved = parseLocale(cookieValue);
  if (saved) return saved;
  const preferred = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { lang: tag.split("-")[0].toLowerCase(), q: q ? Number(q.slice(2)) || 0 : 1 };
    })
    .filter((p) => p.lang && p.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const { lang } of preferred) {
    const locale = parseLocale(lang);
    if (locale) return locale;
  }
  return i18nConfig.defaultLocale;
}
