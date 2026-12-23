// Folder sync. Every entry point (start-up pass, watcher batch, app edit,
// re-export) ends in the same per-note function, which compares the note and
// the file with what both held after the last sync (the link's `baseHash`).
//
// Safety rules: a file is only overwritten after it was just read and found to
// be what the decision was based on; nothing on disk ever deletes a note; a
// file is never deleted, only moved to `.trash/` when the user deleted its note
// and it is unchanged; when in doubt both versions stay.

import { listFoldersByWorkspace } from "@/lib/db/note-folders";
import { createNote, getNote, listNotesByWorkspace, updateNote } from "@/lib/db/notes";
import { db } from "@/lib/db/schema";
import type { NoteFolderRecord, NoteRecord, VaultFileRecord } from "@/lib/db/types";
import {
  findVaultFilesByPath,
  getVaultFile,
  getVaultWorkspace,
  listVaultFiles,
  listVaultWorkspaces,
  putVaultFile,
  putVaultWorkspace,
  removeVaultFile,
} from "@/lib/db/vault-files";
import { keepConflictCopy } from "@/lib/notes/conflict-copy";
import { atomicWriteTextFile } from "./atomic-write";
import { DEFAULT_CONFLICT_POLICY, type ConflictPolicy } from "./conflict-policy";
import { decide, resolveConflict, type ConflictResolution } from "./decide";
import {
  lstatPath,
  mkdirRecursive,
  pathPresent,
  readDirectory,
  readTextFile,
  renameFile,
  statWithin,
  type VaultFileStat,
  VaultLinkError,
  VaultUnreachableError,
} from "./fs-adapter";
import { sha256Hex } from "./hash";
import {
  folderSegments,
  isIgnored,
  noteFileName,
  pathKey,
  safeSegment,
  toAbsolute,
  toRelative,
} from "./layout";
import { withFileLock } from "./lock";
import { normalizeForRead } from "./normalise";
import { buildNoteAbsolutePath } from "./note-path";
import { serializeNote } from "./serialize";
import { isMarkdownPath } from "./watcher";

export type VaultSyncOptions = {
  workspaceId: string;
  root: string;
  getPolicy?: () => ConflictPolicy;
  /** Marks the title of a kept second version, e.g. "conflict 2026-01-31 14:05". */
  conflictLabel: () => string;
};

export type VaultConflict = ConflictResolution & {
  noteId: string;
  title: string;
  loserContent: string;
  /** Hash of the winning text, to notice edits made before an undo. */
  winnerHash: string;
};

export type VaultReport = {
  written: number;
  imported: number;
  updated: number;
  renamed: number;
  /** Files removed outside the app; their notes stay. */
  detached: number;
  trashed: number;
  /** Files of deleted notes left in place because they changed on disk. */
  kept: number;
  conflicts: VaultConflict[];
  /** `code` marks the cases the interface explains in its own words. */
  errors: { title: string; message: string; code?: "link" }[];
};

export type VaultSync = {
  fullPass: () => Promise<VaultReport>;
  syncNotes: (noteIds: readonly string[]) => Promise<VaultReport>;
  handlePaths: (absPaths: readonly string[]) => Promise<VaultReport>;
  undoConflict: (conflict: VaultConflict) => Promise<VaultReport>;
  /** No file or note is touched after this; used when the lock is lost. */
  stop: () => void;
};

type DiskFile = { hash: string; content: string | null; mtimeMs: number | null; size: number };

type Pass = {
  report: VaultReport;
  folder: string;
  folders: Map<string, NoteFolderRecord>;
  /** Unknown files that were in the way of a note; imported at the end. */
  inTheWay: Set<string>;
  /** A full pass has already matched moved files, so a missing one is gone. */
  movesMatched: boolean;
  /** Notes created during the pass (kept versions) that still need a file. */
  queue: string[];
};

const emptyReport = (): VaultReport => ({
  written: 0, imported: 0, updated: 0, renamed: 0, detached: 0,
  trashed: 0, kept: 0, conflicts: [], errors: [],
});

const canonical = (text: string): string => normalizeForRead(text).replace(/\n+$/, "");
const contentHash = (text: string): Promise<string> => sha256Hex(canonical(text));
const dirOf = (relPath: string): string => relPath.slice(0, Math.max(0, relPath.lastIndexOf("/")));
const nameOf = (relPath: string): string => relPath.slice(relPath.lastIndexOf("/") + 1);
const join = (dir: string, name: string): string => (dir ? `${dir}/${name}` : name);

/** A guarded write found the file or note changed: decide again. */
class Changed extends Error {}

export function createVaultSync(options: VaultSyncOptions): VaultSync {
  const { workspaceId } = options;
  const root = options.root.replace(/[\\/]+$/, "");
  let stopped = false;
  const abs = (rel: string): string => toAbsolute(root, rel);
  /** Directories found to be real ones; forgotten with each operation. */
  let plain = new Set<string>();
  /** Every look below the root goes through here, so none follows a link. */
  const look = (rel: string): Promise<VaultFileStat | null> => {
    abs(rel); // refuses `..` and the like
    return statWithin(root, rel.split("/"), plain);
  };

  // One queue for every instance: two passes must never interleave.
  const exclusive = (run: (pass: Pass) => Promise<void>): Promise<VaultReport> =>
    withFileLock("vault-sync", async () => {
      const report = emptyReport();
      plain = new Set();
      // A deleted workspace must not get a new folder choice.
      if (stopped || !(await db.workspaces.get(workspaceId))) return report;
      // An unplugged drive must not read as "every file was removed".
      if (!(await pathPresent(root)) && (await listVaultFiles(root)).some((l) => l.workspaceId === workspaceId)) {
        throw new VaultUnreachableError(root);
      }
      const folders = await listFoldersByWorkspace(workspaceId);
      const pass: Pass = {
        report,
        folder: await workspaceFolder(),
        folders: new Map(folders.map((f) => [f.id, f])),
        inTheWay: new Set(),
        movesMatched: false,
        queue: [],
      };
      await run(pass);
      return report;
    });

  async function workspaceFolder(): Promise<string> {
    const stored = await getVaultWorkspace(workspaceId);
    if (stored?.root === root) return stored.folder;
    const name = safeSegment((await db.workspaces.get(workspaceId))?.name ?? workspaceId);
    const taken = new Set(
      (await listVaultWorkspaces(root))
        .filter((w) => w.workspaceId !== workspaceId)
        .map((w) => pathKey(w.folder)),
    );
    // Older versions put note folders directly under the root: do not take over
    // such a directory as a workspace folder.
    if ((await lstatPath(abs(name))) !== null) {
      for (const f of await db.noteFolders.toArray()) {
        if (f.parentId === null) taken.add(pathKey(safeSegment(f.name)));
      }
    }
    const folder = taken.has(pathKey(name)) ? `${name}-${workspaceId.slice(-6)}` : name;
    await putVaultWorkspace({ workspaceId, root, folder });
    return folder;
  }

  /** null when there is no file. With `known`, an unchanged stat skips the read. */
  async function probe(rel: string, known?: VaultFileRecord): Promise<DiskFile | null> {
    const path = abs(rel);
    const stat = await look(rel);
    if (!stat) return null;
    if (!stat.isFile) throw new Error(`Not a file: ${path}`);
    const meta = { mtimeMs: stat.mtimeMs, size: stat.size };
    if (known && stat.mtimeMs !== null && stat.mtimeMs === known.diskMtimeMs && stat.size === known.diskSize) {
      return { ...meta, hash: known.baseHash, content: null };
    }
    const content = await readTextFile(path);
    return { ...meta, content, hash: await contentHash(content) };
  }

  /** Overwrites only if the file still is what the caller compared. */
  async function writeGuarded(rel: string, content: string, expected: string | null): Promise<void> {
    if (((await probe(rel))?.hash ?? null) !== expected) throw new Changed();
    await mkdirRecursive(dirOf(rel) ? abs(dirOf(rel)) : root);
    await atomicWriteTextFile(abs(rel), serializeNote({ content }));
  }

  async function move(from: string, to: string): Promise<void> {
    await look(from);
    await look(to);
    if (dirOf(to)) await mkdirRecursive(abs(dirOf(to)));
    await renameFile(abs(from), abs(to));
  }

  async function save(
    noteId: string,
    relPath: string,
    baseHash: string,
    want: string,
    state: VaultFileRecord["state"] = "linked",
  ): Promise<void> {
    const stat = await look(relPath);
    await putVaultFile({
      noteId, workspaceId, root, relPath, pathKey: pathKey(relPath), baseHash, want, state,
      diskMtimeMs: stat?.mtimeMs ?? null,
      diskSize: stat?.size ?? 0,
      syncedAt: Date.now(),
    });
  }

  const wantedDir = (pass: Pass, note: NoteRecord): string =>
    [pass.folder, ...folderSegments(note, pass.folders)].join("/");
  const wanted = (pass: Pass, note: NoteRecord): string =>
    join(wantedDir(pass, note), `${safeSegment(note.title)}.md`);

  const claimedBy = async (rel: string): Promise<string[]> =>
    (await findVaultFilesByPath(root, pathKey(rel))).map((l) => l.noteId);

  /** First free `title.md`, `title (2).md`, ... in `dir`. */
  async function freeName(
    pass: Pass,
    dir: string,
    note: NoteRecord,
    own: string | null,
    adoptHash: string | null,
  ): Promise<{ rel: string; adopt: boolean }> {
    for (let n = 1; n <= 200; n += 1) {
      const rel = join(dir, noteFileName(abs(dir || "x"), note.title, note.id, n));
      if ((await claimedBy(rel)).some((id) => id !== note.id)) continue;
      if (own !== null && pathKey(rel) === pathKey(own)) return { rel, adopt: false };
      if (!(await look(rel))) return { rel, adopt: false };
      if (adoptHash === null) continue;
      if ((await probe(rel))?.hash === adoptHash) return { rel, adopt: true };
      pass.inTheWay.add(rel);
    }
    throw new Error(`No free file name for "${note.title}"`);
  }

  /** The path an older version exported this note to, if it is a safe one. */
  function oldLayoutPath(pass: Pass, note: NoteRecord): string | null {
    const { absPath } = buildNoteAbsolutePath({ note, foldersById: pass.folders, vaultRoot: root });
    const rel = toRelative(root, absPath);
    return rel === null || isIgnored(rel) ? null : rel;
  }

  async function linkNew(pass: Pass, note: NoteRecord): Promise<void> {
    const hash = await contentHash(note.content);
    const want = wanted(pass, note);
    const old = oldLayoutPath(pass, note);
    if (old && (await claimedBy(old)).length === 0 && (await look(old))) {
      if ((await probe(old))?.hash === hash) return save(note.id, old, hash, want);
    }
    const { rel, adopt } = await freeName(pass, wantedDir(pass, note), note, null, hash);
    if (!adopt) {
      await writeGuarded(rel, note.content, null);
      pass.report.written += 1;
    }
    await save(note.id, rel, hash, want);
  }

  async function importInto(pass: Pass, note: NoteRecord, diskContent: string): Promise<NoteRecord> {
    const next = await db.transaction("rw", [db.notes, db.noteFolders], async () => {
      // The user may have typed since the decision was made.
      if ((await getNote(note.id))?.content !== note.content) return undefined;
      await updateNote(note.id, { content: canonical(diskContent) });
      return getNote(note.id);
    });
    if (!next) throw new Changed();
    pass.report.updated += 1;
    return next;
  }

  async function keepCopy(pass: Pass, noteId: string, content: string): Promise<void> {
    const copy = await keepConflictCopy(noteId, content, options.conflictLabel());
    if (copy) pass.queue.push(copy.id);
  }

  /** Renames the file when the app's title or folder for the note changed. */
  async function relocate(pass: Pass, noteId: string): Promise<void> {
    const note = await getNote(noteId);
    const link = await getVaultFile(noteId);
    if (!note || !link) return;
    const want = wanted(pass, note);
    if (want === link.want) return;
    const disk = await probe(link.relPath);
    if (!disk || disk.hash !== link.baseHash) return;
    // A title change keeps the file where the user has it; a folder change moves it.
    const dir = dirOf(want) === dirOf(link.want) ? dirOf(link.relPath) : dirOf(want);
    const { rel } = await freeName(pass, dir, note, link.relPath, null);
    if (rel !== link.relPath) {
      await move(link.relPath, rel);
      pass.report.renamed += 1;
    }
    await save(noteId, rel, link.baseHash, want);
  }

  async function trash(pass: Pass, link: VaultFileRecord): Promise<void> {
    const disk = await probe(link.relPath);
    if (!disk) return;
    if (disk.hash !== link.baseHash) {
      pass.report.kept += 1;
      return;
    }
    const dir = `${pass.folder}/.trash`;
    let rel = join(dir, nameOf(link.relPath));
    for (let n = 2; await look(rel); n += 1) {
      rel = join(dir, nameOf(link.relPath).replace(/\.md$/i, ` (${n}).md`));
    }
    await move(link.relPath, rel);
    pass.report.trashed += 1;
  }

  async function reconcile(pass: Pass, note: NoteRecord, link: VaultFileRecord): Promise<void> {
    const noteHash = await contentHash(note.content);
    const disk = await probe(link.relPath, link);
    const action = decide({ link, noteHash, diskHash: disk?.hash ?? null });
    const rel = link.relPath;
    switch (action) {
      case "detach":
        // An edited note gets its file again. A full pass does that at once
        // so that it settles; otherwise the rest of a rename may still come.
        if (pass.movesMatched && noteHash !== link.baseHash) {
          await writeGuarded(rel, note.content, null);
          pass.report.written += 1;
          await save(note.id, rel, noteHash, link.want);
          break;
        }
        await putVaultFile({ ...link, state: "detached" });
        pass.report.detached += 1;
        return;
      case "nothing":
        if (disk === null) return;
        break;
      case "rebase":
        await save(note.id, rel, noteHash, link.want);
        break;
      case "write":
        await writeGuarded(rel, note.content, disk?.hash ?? null);
        pass.report.written += 1;
        await save(note.id, rel, noteHash, link.want);
        break;
      case "import": {
        const text = disk?.content ?? "";
        // A file caught empty mid-save must not wipe the note.
        if (canonical(text) === "" && canonical(note.content) !== "") return;
        const next = await importInto(pass, note, text);
        // A heading edited on disk renames the note, not the user's file.
        await save(note.id, rel, disk!.hash, wanted(pass, next));
        break;
      }
      case "conflict": {
        const text = disk!.content ?? "";
        const policy = options.getPolicy?.() ?? DEFAULT_CONFLICT_POLICY;
        const resolution = resolveConflict(policy, disk!.mtimeMs, note.updatedAt);
        const loser = resolution.winner === "disk" ? note.content : canonical(text);
        if ((await probe(rel))?.hash !== disk!.hash) throw new Changed();
        // The copy exists before anything is overwritten.
        if (resolution.keep === "copy") await keepCopy(pass, note.id, loser);
        if (resolution.winner === "disk") {
          const next = await importInto(pass, note, text);
          await save(note.id, rel, disk!.hash, wanted(pass, next));
        } else {
          await writeGuarded(rel, note.content, disk!.hash);
          pass.report.written += 1;
          await save(note.id, rel, noteHash, link.want);
        }
        pass.report.conflicts.push({
          ...resolution,
          noteId: note.id,
          title: note.title,
          loserContent: loser,
          winnerHash: resolution.winner === "disk" ? disk!.hash : noteHash,
        });
        break;
      }
      default:
        return;
    }
    await relocate(pass, note.id);
  }

  async function syncOne(pass: Pass, noteId: string): Promise<void> {
    let title = noteId;
    try {
      for (let attempt = 0; attempt < 3 && !stopped; attempt += 1) {
        try {
          const note = await getNote(noteId);
          const stored = await getVaultFile(noteId);
          const link = stored?.root === root ? stored : undefined;
          if (!note) {
            if (!link || link.workspaceId !== workspaceId) return;
            // Without the mark the note is just gone (restore, reset).
            if (link.deletedAt) await trash(pass, link);
            await removeVaultFile(noteId);
            return;
          }
          title = note.title;
          if (note.workspaceId !== workspaceId || note.obsidian) return;
          await (link ? reconcile(pass, note, link) : linkNew(pass, note));
          return;
        } catch (err) {
          if (!(err instanceof Changed)) throw err;
        }
      }
    } catch (err) {
      fail(pass, title, err);
    }
  }

  function fail(pass: Pass, title: string, err: unknown): void {
    const cause = err instanceof Error && err.cause ? `: ${String(err.cause)}` : "";
    const message = err instanceof Error ? err.message : String(err);
    pass.report.errors.push({
      title,
      message: `${message}${cause}`,
      ...(err instanceof VaultLinkError ? { code: "link" as const } : {}),
    });
  }

  /** Markdown files below a directory of the workspace folder. */
  async function scan(pass: Pass, rel: string): Promise<string[]> {
    try {
      if (!(await look(rel))) return [];
    } catch (err) {
      fail(pass, rel, err);
      return [];
    }
    const out: string[] = [];
    for (const entry of await readDirectory(abs(rel))) {
      const child = join(rel, entry.name);
      if (entry.isSymlink || isIgnored(child)) continue;
      if (entry.isDirectory) out.push(...(await scan(pass, child)));
      else if (isMarkdownPath(entry.name)) out.push(child);
    }
    return out;
  }

  const inFolder = (pass: Pass, rel: string): boolean =>
    pathKey(rel).startsWith(`${pathKey(pass.folder)}/`) && !isIgnored(rel);

  /** An unknown file holding what a vanished file held is that file, moved. */
  async function reattach(pass: Pass, rel: string): Promise<boolean> {
    if (!inFolder(pass, rel) || (await claimedBy(rel)).length > 0) return false;
    const disk = await probe(rel);
    if (!disk) return false;
    const candidates: VaultFileRecord[] = [];
    for (const link of await listVaultFiles(root)) {
      if (link.workspaceId !== workspaceId || link.baseHash !== disk.hash || link.deletedAt) continue;
      if (!(await getNote(link.noteId))) continue;
      // Unreadable is not gone.
      if (await look(link.relPath).then((s) => s === null, () => false)) candidates.push(link);
    }
    // Empty files all look alike: only an unambiguous one can be matched.
    if (canonical(disk.content ?? "") === "" && candidates.length > 1) return false;
    const link = candidates.find((c) => nameOf(c.relPath) === nameOf(rel)) ?? candidates[0];
    if (!link) return false;
    await save(link.noteId, rel, link.baseHash, link.want);
    pass.queue.push(link.noteId);
    return true;
  }

  async function importFile(pass: Pass, rel: string): Promise<void> {
    if (stopped || !inFolder(pass, rel) || (await claimedBy(rel)).length > 0) return;
    try {
      if (await reattach(pass, rel)) return;
      const disk = await probe(rel);
      if (!disk) return;
      const dirKey = pathKey(dirOf(rel));
      const folder = [...pass.folders.values()].find(
        (f) => pathKey([pass.folder, ...f.path.split("/").map(safeSegment)].join("/")) === dirKey,
      );
      const note = await createNote({
        workspaceId,
        folderId: folder?.id ?? null,
        title: nameOf(rel).replace(/\.md$/i, ""),
        content: canonical(disk.content ?? ""),
      });
      await save(note.id, rel, disk.hash, wanted(pass, note));
      pass.report.imported += 1;
    } catch (err) {
      fail(pass, rel, err);
    }
  }

  async function drainQueue(pass: Pass): Promise<void> {
    for (let id = pass.queue.shift(); id !== undefined; id = pass.queue.shift()) await syncOne(pass, id);
  }

  async function finish(pass: Pass): Promise<void> {
    await drainQueue(pass);
    for (const rel of pass.inTheWay) await importFile(pass, rel);
    await drainQueue(pass);
  }

  return {
    fullPass: () =>
      exclusive(async (pass) => {
        const notes = (await listNotesByWorkspace(workspaceId)).filter((n) => !n.obsidian);
        const present = new Set(notes.map((n) => n.id));
        for (const link of await listVaultFiles(root)) {
          if (link.workspaceId === workspaceId && !present.has(link.noteId)) await syncOne(pass, link.noteId);
        }
        // Listed before any write, so only files that were already there count.
        const found = await scan(pass, pass.folder);
        // Moves are matched first: otherwise a moved file would look deleted.
        const unknown: string[] = [];
        for (const rel of found) {
          if (!(await reattach(pass, rel))) unknown.push(rel);
        }
        pass.queue = [];
        pass.movesMatched = true;
        // Oldest first, so same-name notes keep a stable numbering.
        for (const note of notes.sort((a, b) => a.createdAt - b.createdAt)) await syncOne(pass, note.id);
        await drainQueue(pass);
        for (const rel of unknown) await importFile(pass, rel);
        await finish(pass);
      }),

    syncNotes: (noteIds) =>
      exclusive(async (pass) => {
        for (const id of noteIds) await syncOne(pass, id);
        await finish(pass);
      }),

    handlePaths: (absPaths) =>
      exclusive(async (pass) => {
        const links = (await listVaultFiles(root)).filter((l) => l.workspaceId === workspaceId);
        const affected = new Set<string>();
        const unknown = new Set<string>();
        for (const path of absPaths) {
          const rel = toRelative(root, path);
          if (rel === null || isIgnored(rel)) continue;
          const key = pathKey(rel);
          // The event kind is not trusted: look at what is there now.
          try {
            const stat = await look(rel);
            const exists = stat !== null;
            const isDirectory = stat?.isDirectory === true;
            for (const link of links) {
              // Below a directory that still exists, changed files report themselves.
              // Checking them all on every directory event would cost a stat per note.
              if (link.pathKey === key || (!exists && link.pathKey.startsWith(`${key}/`))) {
                affected.add(link.noteId);
              }
            }
            if (isDirectory) {
              if (inFolder(pass, rel)) for (const file of await scan(pass, rel)) unknown.add(file);
            } else if (exists && isMarkdownPath(rel)) {
              unknown.add(rel);
            }
          } catch (err) {
            fail(pass, rel, err);
          }
        }
        for (const rel of unknown) await importFile(pass, rel);
        for (const id of affected) await syncOne(pass, id);
        await finish(pass);
      }),

    undoConflict: (conflict) =>
      exclusive(async (pass) => {
        const note = await getNote(conflict.noteId);
        if (!note) return;
        // Edits made after the conflict are kept too.
        if ((await contentHash(note.content)) !== conflict.winnerHash) {
          await keepCopy(pass, note.id, note.content);
        }
        await updateNote(note.id, { content: conflict.loserContent });
        await syncOne(pass, note.id);
        await finish(pass);
      }),

    stop: () => {
      stopped = true;
    },
  };
}
