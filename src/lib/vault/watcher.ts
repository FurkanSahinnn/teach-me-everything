// Phase 7.4.B — vault filesystem watcher.
//
// Wraps Tauri 2.x `@tauri-apps/plugin-fs.watch` (debounced variant) so
// the sync engine (`engine.ts`) receives a normalised event stream:
//
//   { kind: "create" | "modify" | "remove" | "other", path: string }
//
// Filtered at the watcher boundary: access events, `.tmp.*` atomic-write
// files and `.tme-lock`. Everything else, folders and echoes of our own
// writes included, goes on: the sync engine looks at the path to decide, so
// an echo changes nothing and an outside edit is never hidden by one.
//
// Caller passes `onChange(events)` which fires once per debounce
// window. The returned handle exposes `.stop()` which awaits the Tauri
// unwatch (the underlying notify-rs thread needs a moment to tear down,
// hence the async).

import { isTauriEnvWithOverride } from "@/lib/tauri/env";
import { VaultFsError } from "./fs-adapter";

export type VaultWatchEventKind = "create" | "modify" | "remove" | "other";

export type VaultWatchEvent = {
  kind: VaultWatchEventKind;
  path: string;
};

export type StartVaultWatcherOpts = {
  rootPath: string;
  onChange: (events: VaultWatchEvent[]) => void;
  delayMs?: number;
  recursive?: boolean;
};

export type VaultWatcherHandle = {
  stop: () => Promise<void>;
};

export type VaultWatcherImpl = {
  watch: (
    rootPath: string,
    cb: (events: VaultWatchEvent[]) => void,
    opts: { recursive: boolean; delayMs: number },
  ) => Promise<() => Promise<void>>;
};

let testWatcherImpl: VaultWatcherImpl | null = null;

/** Test seam — swap the watcher impl. Pass `null` to reset. */
export function _setWatcherImplForTests(
  impl: VaultWatcherImpl | null,
): void {
  testWatcherImpl = impl;
}

export async function startVaultWatcher(
  opts: StartVaultWatcherOpts,
): Promise<VaultWatcherHandle> {
  const impl = await loadWatcherImpl();
  const delayMs = opts.delayMs ?? 500;
  const recursive = opts.recursive ?? true;
  const unwatch = await impl.watch(
    opts.rootPath,
    (rawEvents) => {
      const filtered = filterEvents(rawEvents);
      if (filtered.length > 0) opts.onChange(filtered);
    },
    { recursive, delayMs },
  );
  return {
    stop: async () => {
      await unwatch();
    },
  };
}

export function filterEvents(events: VaultWatchEvent[]): VaultWatchEvent[] {
  const out: VaultWatchEvent[] = [];
  for (const e of events) {
    if (isTempFile(e.path)) continue;
    if (isLockFile(e.path)) continue;
    out.push(e);
  }
  return out;
}

export function isMarkdownPath(path: string): boolean {
  // `.md` strict — `.md.tmp.<suffix>` would match without anchoring, so
  // require end-of-string. `.md` (case-insensitive) is the only note
  // extension the export pipeline produces.
  return /\.md$/i.test(path);
}

export function isTempFile(path: string): boolean {
  // Matches `<basename>.md.tmp.<suffix>` emitted by atomic-write.ts.
  // Supports both POSIX and Windows separators in the path.
  return /\.tmp\.[^/\\]+$/i.test(path);
}

export function isLockFile(path: string): boolean {
  // `.tme-lock` sentinel — bare basename or any path ending in it.
  return /(^|[/\\])\.tme-lock$/i.test(path);
}

async function loadWatcherImpl(): Promise<VaultWatcherImpl> {
  if (testWatcherImpl) return testWatcherImpl;
  if (!isTauriEnvWithOverride()) {
    throw new VaultFsError("Vault watcher requires the Tauri runtime");
  }
  const fs = await import("@tauri-apps/plugin-fs");
  return {
    watch: async (rootPath, cb, watchOpts) => {
      const unwatch = await fs.watch(
        rootPath,
        (rawEvent) => {
          const normalised = normaliseTauriEvents(rawEvent);
          if (normalised.length > 0) cb(normalised);
        },
        { recursive: watchOpts.recursive, delayMs: watchOpts.delayMs },
      );
      return async () => {
        await unwatch();
      };
    },
  };
}

export function normaliseTauriEvents(raw: unknown): VaultWatchEvent[] {
  const array = Array.isArray(raw) ? raw : [raw];
  const out: VaultWatchEvent[] = [];
  for (const e of array) {
    if (!e || typeof e !== "object") continue;
    // Our own reads show up as access events on some systems.
    const type = (e as { type?: unknown }).type;
    if (type && typeof type === "object" && "access" in type) continue;
    const kind = mapEventKind(type);
    const paths = (e as { paths?: unknown }).paths;
    if (!Array.isArray(paths)) continue;
    for (const p of paths) {
      if (typeof p === "string" && p.length > 0) {
        out.push({ kind, path: p });
      }
    }
  }
  return out;
}

function mapEventKind(t: unknown): VaultWatchEventKind {
  if (typeof t === "string") {
    if (t === "create" || t === "modify" || t === "remove") return t;
    return "other";
  }
  if (t && typeof t === "object") {
    const obj = t as Record<string, unknown>;
    if ("create" in obj) return "create";
    if ("modify" in obj) return "modify";
    if ("remove" in obj) return "remove";
  }
  return "other";
}
