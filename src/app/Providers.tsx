"use client";

import { ReactNode } from "react";
import { I18nProvider } from "@/lib/i18nContext";
import type { Locale } from "@/lib/i18n";

export function Providers({ children, initialLocale }: { children: ReactNode; initialLocale: Locale }) {
  return <I18nProvider initialLocale={initialLocale}>{children}</I18nProvider>;
}
