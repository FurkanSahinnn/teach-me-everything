// The one place that decides what a note and its file need. Watcher events,
// app edits, the start-up pass and re-export all come through here, so they
// cannot disagree. `baseHash` is what both sides held after the last sync:
// comparing each side with it is how we know WHICH side changed.

import type { ConflictPolicy } from "./conflict-policy";

export type SyncState = "linked" | "detached";

export type DecideInput = {
  link: { baseHash: string; state: SyncState } | null;
  /** null when the note no longer exists. */
  noteHash: string | null;
  /** null when the file does not exist. */
  diskHash: string | null;
};

export type SyncAction =
  | "nothing"
  | "write"
  | "adopt"
  | "split"
  | "import-new"
  | "import"
  | "rebase"
  | "conflict"
  | "detach";

export function decide({ link, noteHash, diskHash }: DecideInput): SyncAction {
  // A missing note is never a reason to touch the disk from here: only an
  // explicit delete in the app moves a file, and that is handled by its mark.
  if (!link) {
    if (noteHash === null) return diskHash === null ? "nothing" : "import-new";
    if (diskHash === null) return "write";
    return diskHash === noteHash ? "adopt" : "split";
  }
  if (noteHash === null) return "nothing";
  if (diskHash === null) {
    if (link.state === "linked") return "detach";
    return noteHash === link.baseHash ? "nothing" : "write";
  }
  const appChanged = noteHash !== link.baseHash;
  const diskChanged = diskHash !== link.baseHash;
  if (!appChanged && !diskChanged) return link.state === "detached" ? "rebase" : "nothing";
  if (appChanged && !diskChanged) return "write";
  if (!appChanged) return "import";
  return noteHash === diskHash ? "rebase" : "conflict";
}

export type ConflictResolution = {
  winner: "app" | "disk";
  /** How the losing text stays reachable: as a second note, or through undo. */
  keep: "copy" | "undo";
};

export function resolveConflict(
  policy: ConflictPolicy,
  diskMtimeMs: number | null,
  noteUpdatedAt: number,
): ConflictResolution {
  if (policy === "always-disk") return { winner: "disk", keep: "undo" };
  if (policy === "always-dexie") return { winner: "app", keep: "undo" };
  // An unknown mtime counts as newer: the file is what someone just saved.
  const diskNewer = diskMtimeMs === null || diskMtimeMs >= noteUpdatedAt;
  return { winner: diskNewer ? "disk" : "app", keep: "copy" };
}
