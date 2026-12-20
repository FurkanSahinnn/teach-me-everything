"use client";

import { useEffect } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "@/lib/db/schema";
import { syncVault } from "@/lib/db/obsidian";
import { isTauriEnv } from "@/lib/tauri/env";
import { overlaps } from "@/lib/obsidian/scan";
import { usePrefs } from "@/stores/prefs";

function Watch({ id }: { id: string }) {
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let unwatch: (() => void) | undefined;
    let running = false;
    let dirty = false;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 1100);
    };
    async function refresh() {
      if (running) { dirty = true; return; }
      running = true;
      try {
        const v = await db.obsidianVaults.get(id);
        if (!v?.root || !v.linked || ctrl.signal.aborted || overlaps(v.root, usePrefs.getState().vault.rootPath)) return;
        if (!unwatch) {
          try {
            const fs = await import("@tauri-apps/plugin-fs");
            unwatch = await fs.watch(v.root, (event) => {
              if (event.type && typeof event.type === "object" && "access" in event.type) return;
              schedule();
            }, { recursive: true });
            if (ctrl.signal.aborted) { unwatch(); return; }
          } catch { /* Retry on focus or the next periodic scan. */ }
        }
        await syncVault(v, ctrl.signal);
      } finally {
        running = false;
        if (dirty && !ctrl.signal.aborted) { dirty = false; schedule(); }
      }
    }
    void refresh();
    window.addEventListener("focus", schedule);
    const fallback = setInterval(() => { if (!unwatch) schedule(); }, 60000);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
      clearInterval(fallback);
      window.removeEventListener("focus", schedule);
      unwatch?.();
    };
  }, [id]);
  return null;
}

export function ObsidianWatch({ workspaceId }: { workspaceId: string }) {
  const ids = useLiveQuery(() => db.obsidianVaults.where("workspaceId").equals(workspaceId)
    .filter((v) => v.linked && !!v.lastSync).primaryKeys(), [workspaceId], []);
  return isTauriEnv() ? ids.map((id) => <Watch id={id} key={id} />) : null;
}
