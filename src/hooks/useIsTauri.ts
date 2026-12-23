"use client";

import { useHydrated } from "@/hooks/useHydrated";
import { isTauriEnvWithOverride } from "@/lib/tauri/env";

/**
 * Desktop check for use while rendering. The exported HTML holds the web
 * version, so the first render after a page load must match that; calling
 * `isTauriEnv()` directly makes React discard the page and start over.
 */
export function useIsTauri(): boolean {
  return useHydrated() && isTauriEnvWithOverride();
}
