// Runs folder sync while a workspace is open: the start-up pass, the watcher,
// the automatic write of app edits and the lock heartbeat.

import { liveQuery } from "dexie";
import { db } from "@/lib/db/schema";
import { createVaultSync, type VaultConflict, type VaultReport, type VaultSyncOptions } from "./engine";
import { startVaultWatcher, type VaultWatcherHandle } from "./watcher";

export const EDIT_DEBOUNCE_MS = 1500;
/** Well under the five minutes after which a lock counts as abandoned. */
export const HEARTBEAT_MS = 60_000;

export type VaultSessionInput = VaultSyncOptions & {
  /** false once another instance owns the lock. */
  renewLock: () => Promise<boolean>;
  onReport: (report: VaultReport) => void;
  onError: (err: unknown) => void;
  onLockLost: () => void;
  editDebounceMs?: number;
  heartbeatMs?: number;
};

export type VaultSession = {
  /** Settles when the watcher runs and the start-up pass is done. */
  ready: Promise<void>;
  undoConflict: (conflict: VaultConflict) => Promise<void>;
  stop: () => Promise<void>;
};

export function startVaultSession(input: VaultSessionInput): VaultSession {
  const engine = createVaultSync(input);
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watcher: VaultWatcherHandle | undefined;
  let seen: Map<string, string> | undefined;
  let closed = false;

  const run = (op: Promise<VaultReport>): Promise<void> => op.then(input.onReport, input.onError);

  const flush = (): Promise<void> => {
    clearTimeout(timer);
    if (pending.size === 0) return Promise.resolve();
    const ids = [...pending];
    pending.clear();
    return run(engine.syncNotes(ids));
  };

  const readNotes = () => db.notes.where("workspaceId").equals(input.workspaceId).toArray();
  const collect = (notes: Awaited<ReturnType<typeof readNotes>>): void => {
    // `path` changes on a folder rename without touching `updatedAt`.
    const now = new Map(notes.map((n) => [n.id, `${n.updatedAt}:${n.path}`]));
    if (seen) {
      for (const [id, stamp] of now) if (seen.get(id) !== stamp) pending.add(id);
      for (const id of seen.keys()) if (!now.has(id)) pending.add(id);
    }
    seen = now;
  };

  const subscription = liveQuery(readNotes).subscribe({
    next: (notes) => {
      collect(notes);
      if (pending.size === 0) return;
      clearTimeout(timer);
      timer = setTimeout(() => void flush(), input.editDebounceMs ?? EDIT_DEBOUNCE_MS);
    },
    error: input.onError,
  });

  const shutDown = async (): Promise<void> => {
    closed = true;
    clearInterval(heartbeat);
    clearTimeout(timer);
    subscription.unsubscribe();
    await watcher?.stop();
  };

  const heartbeat = setInterval(() => {
    input.renewLock().then((owned) => {
      if (owned || closed) return;
      engine.stop();
      input.onLockLost();
      void shutDown().catch(input.onError);
    }, input.onError);
  }, input.heartbeatMs ?? HEARTBEAT_MS);

  const ready = (async (): Promise<void> => {
    // Watching starts first so nothing slips between the pass and the watch.
    try {
      const handle = await startVaultWatcher({
        rootPath: input.root,
        onChange: (events) => void run(engine.handlePaths(events.map((e) => e.path))),
      });
      if (closed) await handle.stop();
      else watcher = handle;
    } catch (err) {
      input.onError(err);
    }
    if (!closed) await run(engine.fullPass());
  })();

  return {
    ready,
    undoConflict: (conflict) => run(engine.undoConflict(conflict)),
    stop: async () => {
      if (closed) return;
      // The subscription may not have reported the latest edit yet.
      await readNotes().then(collect, input.onError);
      const last = flush();
      const down = shutDown();
      await Promise.all([last, down, ready]);
      engine.stop();
    },
  };
}

let teardown: Promise<unknown> = Promise.resolve();

/** A new session must not ask for the lock before the old one released it. */
export function trackTeardown(done: Promise<unknown>): void {
  teardown = Promise.allSettled([teardown, done]);
}
export const afterTeardown = (): Promise<unknown> => teardown;
