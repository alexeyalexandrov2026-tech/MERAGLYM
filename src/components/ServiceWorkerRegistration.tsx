"use client";

import { useEffect } from "react";

/**
 * Registers public/sw.js so the site can be installed as an app (Android,
 * iOS, desktop browsers) and shows an offline page without a network.
 * Production web builds only: the desktop app and `next dev` skip it.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.MERAGLYM_TARGET === "desktop" || process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      // Not installable without it, but the site itself works the same.
    });
  }, []);
  return null;
}
