"use client";

import React, { createContext, useCallback, useContext, useState, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { dictionaries, Locale } from "./i18n";
import { LOCALE_COOKIE } from "./locale";

interface I18nContextType {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

const ONE_YEAR = 60 * 60 * 24 * 365;

export const I18nProvider = ({ children, initialLocale }: { children: ReactNode; initialLocale: Locale }) => {
  const [locale, setLocaleState] = useState<Locale>(initialLocale);
  const router = useRouter();

  // Remember the choice in a cookie so the server renders the next visit (and
  // the catalogue data on this one, via refresh) in the same language.
  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
      document.documentElement.lang = next;
      router.refresh();
    },
    [router],
  );

  const t = (key: string): string => {
    const keys = key.split(".");
    const lookup = (dict: Record<string, unknown>): string | undefined => {
      let value: unknown = dict;
      for (const k of keys) {
        if (value === null || typeof value !== "object") return undefined;
        value = (value as Record<string, unknown>)[k];
      }
      return typeof value === "string" ? value : undefined;
    };

    return (
      lookup(dictionaries[locale] as Record<string, unknown>) ??
      lookup(dictionaries.en as Record<string, unknown>) ??
      key
    );
  };

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>
      {children}
    </I18nContext.Provider>
  );
};

export const useI18n = () => {
  const context = useContext(I18nContext);
  if (context === undefined) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return context;
};
