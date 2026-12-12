import { cookies, headers } from "next/headers";
import type { Locale } from "./i18n";
import { LOCALE_COOKIE, resolveLocale } from "./locale";

/** The locale for the current request (server components only). */
export async function getRequestLocale(): Promise<Locale> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return resolveLocale(cookieStore.get(LOCALE_COOKIE)?.value, headerList.get("accept-language"));
}
