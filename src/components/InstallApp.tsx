"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import { useI18n } from "@/lib/i18nContext";

/**
 * "Install the app" card on the home screen.
 *
 * - Android / desktop Chrome and Edge fire `beforeinstallprompt`: one button opens
 *   the browser's own install dialog.
 * - iPhone and iPad have no install API: we show the Share → "Add to Home Screen" steps.
 * - Other mobile browsers get the generic "browser menu → Install app" hint.
 *
 * Hidden in the desktop (Electron) build, when the site already runs as an
 * installed app, and after the visitor closes it.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type Mode = "hidden" | "prompt" | "ios" | "other";

const DISMISS_KEY = "meraglym-install-dismissed";

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.("(display-mode: standalone)").matches || nav.standalone === true;
}

function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPadOS 13+ reports itself as a Mac; a touch screen gives it away.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isMobile(): boolean {
  return /Android|Mobi/i.test(navigator.userAgent);
}

function wasDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) === "1";
  } catch {
    return false;
  }
}

/** What the card should show before any install prompt arrives. Fixed for the page's life. */
function platformMode(): Mode {
  if (process.env.MERAGLYM_TARGET === "desktop" || isStandalone()) return "hidden";
  if (isIos()) return "ios";
  return isMobile() ? "other" : "hidden";
}

const noSubscribe = () => () => {};

export default function InstallApp() {
  const { t } = useI18n();
  // "hidden" on the server and in the first client render, so hydration matches.
  const platform = useSyncExternalStore(noSubscribe, platformMode, () => "hidden" as Mode);
  const dismissedBefore = useSyncExternalStore(noSubscribe, wasDismissed, () => true);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (process.env.MERAGLYM_TARGET === "desktop") return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setClosed(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const mode: Mode = closed || dismissedBefore ? "hidden" : promptEvent ? "prompt" : platform;
  if (mode === "hidden") return null;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Storage blocked: the card simply comes back next visit.
    }
    setClosed(true);
  };

  const install = async () => {
    if (!promptEvent) return;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    setPromptEvent(null);
    if (outcome === "accepted") setClosed(true);
  };

  return (
    <section className="gotham-panel install-app" aria-label={t("install.title")}>
      <div className="install-app-body">
        <div className="install-app-title">{t("install.title")}</div>
        <p className="install-app-text">
          {mode === "prompt" && t("install.textPrompt")}
          {mode === "ios" && t("install.textIos")}
          {mode === "other" && t("install.textOther")}
        </p>
      </div>
      {mode === "prompt" && (
        <button type="button" className="install-app-button" onClick={install}>
          {t("install.button")}
        </button>
      )}
      <button type="button" className="install-app-close" onClick={dismiss} aria-label={t("install.close")}>
        ×
      </button>
    </section>
  );
}
