"use client";

import { useSyncExternalStore } from "react";

// For the error and 404 pages, which must work even when the app's providers or
// the prefs store are what failed: read the persisted value directly.
function readLocale(): "tr" | "en" {
  try {
    const raw = window.localStorage.getItem("tme:prefs");
    const stored: unknown = raw ? (JSON.parse(raw) as { state?: { locale?: unknown } }).state?.locale : undefined;
    if (stored === "tr" || stored === "en") return stored;
  } catch {
    // Unreadable storage: the browser language still applies.
  }
  return window.navigator.language.toLowerCase().startsWith("tr") ? "tr" : "en";
}

const subscribe = (): (() => void) => () => {};

export function useFallbackPick(): (tr: string, en: string) => string {
  // The server snapshot matches the prerendered HTML of the static export.
  const locale = useSyncExternalStore(subscribe, readLocale, () => "tr" as const);
  return (tr, en) => (locale === "en" ? en : tr);
}
