import { newId } from "@/lib/utils/id";
import { sha256Hex } from "@/lib/vault/hash";
import { base, parent } from "@/lib/obsidian/markdown";
import { desktopFolder, scanFolder, selectFiles, type Scan, type Selection, type Scanned } from "@/lib/obsidian/scan";
import type { Asset, ImportRun, Vault } from "@/lib/obsidian/types";
import type { NoteRecord, NoteFolderRecord } from "./types";
import { db } from "./schema";

type Options = {
  workspaceId: string;
  selection: Selection;
  linked: boolean;
  refreshId?: string;
  signal?: AbortSignal;
  checkpoint?: (done: number) => Promise<void>;
};

export function fingerprint({ root, name }: Pick<Scan, "root" | "name">) {
  const key = root?.replace(/\\/g, "/").replace(/\/+$/, "");
  return sha256Hex(key === undefined ? "browser:" + name : /^[a-z]:/i.test(key) ? key.toLowerCase() : key);
}

export function vaultNotes(workspaceId: string, vaultId: string) {
  return db.notes.where("workspaceId").equals(workspaceId)
    .filter((n) => n.obsidian?.vaultId === vaultId).toArray();
}

function foldersFor(all: NoteFolderRecord[], vault: Vault) {
  const own = all.filter((f) => f.obsidianVaultId === vault.id);
  const index = new Map(own.map((f) => [f.path, f]));
  const root = own.find((f) => !f.parentId);
  const taken = new Set(all.map((f) => f.path));
  let name = root?.name ?? vault.name;
  if (!root) {
    let suffix = 2;
    while (taken.has(name)) name = vault.name + " (" + suffix++ + ")";
  }
  const ensure = async (relative: string) => {
    let folder: NoteFolderRecord | undefined;
    for (const segment of [name, ...relative.split("/").filter(Boolean)]) {
      const path: string = folder ? folder.path + "/" + segment : segment;
      const found = index.get(path);
      if (found) folder = found;
      else {
        folder = {
          id: newId("nfld"), workspaceId: vault.workspaceId, parentId: folder?.id ?? null,
          name: segment, path, createdAt: Date.now(), obsidianVaultId: vault.id,
        };
        await db.noteFolders.add(folder);
        index.set(path, folder);
      }
    }
    return folder!;
  };
  return ensure;
}

const active = new Set<string>();

export async function importVault(scan: Scan, options: Options): Promise<ImportRun> {
  const sourceKey = await fingerprint(scan);
  const key = options.workspaceId + ":" + sourceKey;
  if (active.has(key)) throw new Error("Import already running");
  active.add(key);
  try {
    return await applyScan(scan, sourceKey, options);
  } finally {
    active.delete(key);
  }
}

async function applyScan(scan: Scan, sourceKey: string, options: Options): Promise<ImportRun> {
  const { workspaceId, linked, selection, refreshId, signal } = options;
  const existing = await db.obsidianVaults.where("[workspaceId+sourceKey]").equals([workspaceId, sourceKey]).first();
  if (linked && !scan.root) throw new Error("Select a desktop folder");
  if (refreshId ? !existing?.linked || existing.id !== refreshId : existing && (linked || existing.linked)) {
    throw new Error("Vault connection changed");
  }
  const vault: Vault = existing ?? {
    id: newId("ov"), workspaceId, sourceKey, selection, linked, name: scan.name,
    root: linked ? scan.root : null, lastSync: 0, missing: [],
  };
  const vaultId = vault.id;
  const previous = await db.obsidianRuns.where("vaultId").equals(vaultId)
    .filter((r) => r.status === "partial").last();
  const run: ImportRun = {
    id: previous?.id ?? newId("or"), workspaceId, vaultId, name: scan.name,
    startedAt: previous?.startedAt ?? Date.now(), status: "partial",
    added: previous?.added ?? [], updated: [], skipped: [], issues: [...scan.issues],
  };
  const persist = !refreshId || !!previous;
  if (!existing || persist) {
    await db.transaction("rw", [db.workspaces, db.obsidianVaults, db.obsidianRuns], async () => {
      if (!await db.workspaces.get(workspaceId)) throw new Error("Missing workspace");
      if (!existing) await db.obsidianVaults.add(vault);
      if (persist) await db.obsidianRuns.put(run);
    });
  }

  const ensureFolder = foldersFor(await db.noteFolders.where("workspaceId").equals(workspaceId).toArray(), vault);
  const notes = await vaultNotes(workspaceId, vaultId);
  const byPath = new Map(notes.map((n) => [n.obsidian!.path, n]));
  const assets = await db.obsidianAssets.where("vaultId").equals(vaultId).toArray();
  const byAsset = new Map(assets.map((a) => [a.path, a]));
  const seen = new Set(scan.files.map((f) => f.path));
  const missing = notes.filter((n) => !seen.has(n.obsidian!.path));
  const moves = new Map<string, NoteRecord | null>();
  for (const note of missing) {
    const { hash } = note.obsidian!;
    moves.set(hash, moves.has(hash) ? null : note);
  }
  const fresh = new Set<string>();
  for (const f of scan.files) {
    if (f.hash && !byPath.has(f.path)) {
      if (fresh.has(f.hash)) moves.set(f.hash, null);
      fresh.add(f.hash);
    }
  }
  const resumed = new Set(run.added);
  const skip = (path: string) => { if (!resumed.has(path)) run.skipped.push(path); };
  const tables = [db.obsidianVaults, db.obsidianRuns, db.notes, db.noteFolders, db.obsidianAssets];
  async function check() {
    signal?.throwIfAborted();
    const current = await db.obsidianVaults.get(vaultId);
    if (!current || current.linked !== linked || (persist && (await db.obsidianRuns.get(run.id))?.status !== "partial")) {
      throw new Error("Import cancelled");
    }
  }

  // Read attachments outside IndexedDB transactions. Limit both the number
  // of files and the bytes in flight, including on a slow removable drive.
  for (let i = 0; i < scan.files.length;) {
    await options.checkpoint?.(i);
    signal?.throwIfAborted();
    const batch: Scanned[] = [];
    const binaries: Asset[] = [];
    let bytes = 0;
    for (let j = 0; j < 48 && i < scan.files.length && bytes < 8 * 1024 ** 2; j++) {
      const f = scan.files[i++]!;
      const { path } = f;
      if (f.content !== undefined) {
        const old = byPath.get(path);
        if (old && (!linked || (old.obsidian!.hash === f.hash && !old.obsidian!.missing))) {
          if (old.obsidian!.hash !== f.hash) run.issues.push({ path, reason: "changed" });
          skip(path);
        } else batch.push(f);
        continue;
      }
      const old = byAsset.get(path);
      if (old && (!linked || (!old.missing && f.modified && old.modified === f.modified && old.blob.size === f.size))) {
        skip(path);
        continue;
      }
      try {
        const blob = await f.read();
        bytes += blob.size;
        binaries.push({
          id: old?.id ?? newId("oa"), workspaceId, vaultId, path, runId: old?.runId ?? run.id,
          modified: f.modified, blob: blob.slice(0, blob.size, f.mime),
        });
        (old ? run.updated : run.added).push(path);
      } catch {
        run.issues.push({ path, reason: "read" });
      }
    }

    await db.transaction("rw", tables, async () => {
      await check();
      const writes: NoteRecord[] = [];
      for (const file of batch) {
        const { path, aliases, refs, tags } = file;
        const old = byPath.get(path) ?? (linked ? moves.get(file.hash!) : undefined);
        const folder = await ensureFolder(parent(path));
        writes.push({
          ...old,
          id: old?.id ?? newId("note"), workspaceId, folderId: folder.id,
          title: base(path), path: folder.path + "/" + path.split("/").pop(),
          content: file.content!, tags, wikilinks: refs.map((r) => r.split("#")[0] ?? r),
          createdAt: file.created ?? old?.createdAt ?? (file.modified || run.startedAt),
          updatedAt: file.modified || run.startedAt,
          obsidian: { vaultId, runId: old?.obsidian?.runId ?? run.id, path, hash: file.hash!, aliases, refs, linked },
        });
        (old ? run.updated : run.added).push(path);
        if (old) seen.add(old.obsidian!.path);
      }
      if (writes.length) await db.notes.bulkPut(writes);
      if (binaries.length) await db.obsidianAssets.bulkPut(binaries);
      if (persist) await db.obsidianRuns.put(run);
    });
  }
  await db.transaction("rw", tables, async () => {
    await check();
    vault.missing = [];
    if (linked) {
      for (const n of missing) {
        if (seen.has(n.obsidian!.path)) continue;
        vault.missing.push(n.obsidian!.path);
        if (!n.obsidian!.missing) await db.notes.update(n.id, { "obsidian.missing": true });
      }
      for (const a of assets) {
        if (seen.has(a.path)) continue;
        vault.missing.push(a.path);
        if (!a.missing) await db.obsidianAssets.update(a.id, { missing: true });
      }
    }
    vault.selection = selection;
    vault.lastSync = Date.now();
    delete vault.problem;
    if (run.issues.some((issue) => issue.reason === "read")) vault.problem = "partial";
    await db.obsidianVaults.put(vault);
    run.status = "done";
    if (persist) await db.obsidianRuns.put(run);
  });
  return run;
}

export async function syncVault(vault: Vault, signal?: AbortSignal) {
  if (!vault.linked || !vault.root || active.has(vault.workspaceId + ":" + vault.sourceKey)) return;
  try {
    const folder = await desktopFolder(vault.root, signal, vault.selection);
    const scan = selectFiles(await scanFolder(folder, signal), vault.selection);
    await importVault(scan, {
      linked: true, workspaceId: vault.workspaceId, selection: vault.selection,
      refreshId: vault.id, ...(signal ? { signal } : {}),
    });
  } catch {
    if (!signal?.aborted) await db.obsidianVaults.where("id").equals(vault.id)
      .and((v) => v.linked).modify({ problem: "unavailable" });
  }
}

async function runScope(id: string) {
  const run = await db.obsidianRuns.get(id);
  if (!run || run.status === "undone") return null;
  const vault = await db.obsidianVaults.get(run.vaultId);
  if (!vault) return null;
  const all = await vaultNotes(run.workspaceId, run.vaultId);
  // A linked vault is one live mirror, so every note is part of the run being
  // undone. A one-off vault can be imported again; later runs keep their notes.
  const notes = vault.linked ? all : all.filter((n) => n.obsidian!.runId === id);
  const sources = new Set((await db.sources.where("workspaceId").equals(run.workspaceId).toArray()).map((s) => s.noteId));
  // Undo always keeps notes used as sources, so only the other edited notes
  // depend on the user's answer.
  const edited = notes.filter((n) => n.obsidian!.edited && !sources.has(n.id));
  return { run, vault, all, notes, sources, edited };
}

/** Notes edited after the import that undo removes only when asked to. */
export async function removableEditedNotes(id: string): Promise<NoteRecord[]> {
  return (await runScope(id))?.edited ?? [];
}

export type UndoOptions = {
  /** Disconnect a linked vault but keep every note as an editable copy. */
  keepCopies?: boolean;
  /** Also remove notes edited after the import. Source-backed notes stay. */
  removeEdited?: boolean;
};

export async function undoImport(id: string, { keepCopies = false, removeEdited = false }: UndoOptions = {}): Promise<void> {
  await db.transaction("rw", [db.obsidianVaults, db.obsidianRuns, db.notes, db.noteFolders, db.obsidianAssets, db.sources], async () => {
    const scope = await runScope(id);
    if (!scope) return;
    const { run: { vaultId, workspaceId }, vault, all, notes, sources, edited } = scope;
    const kept = new Set([...sources, ...(removeEdited ? [] : edited.map((n) => n.id))]);
    const remove: string[] = [];
    for (const n of notes) {
      const o = n.obsidian!;
      if (!keepCopies && !kept.has(n.id)) remove.push(n.id);
      else if (o.linked) await db.notes.update(n.id, { obsidian: { ...o, runId: id, linked: false, missing: false } });
    }
    await db.notes.bulkDelete(remove);
    const retained = all.length - remove.length;
    // Edited notes and later imports may still reference these attachments.
    if (!retained && !keepCopies) {
      await db.obsidianAssets.where("vaultId").equals(vaultId).delete();
      await db.obsidianVaults.delete(vaultId);
    } else {
      if (vault.linked && keepCopies) {
        await db.obsidianAssets.where("vaultId").equals(vaultId).modify({ runId: id, missing: false });
      }
      delete vault.problem;
      await db.obsidianVaults.put({ ...vault, root: null, linked: false, missing: [] });
    }
    const folders = await db.noteFolders.where("workspaceId").equals(workspaceId).toArray();
    const used = new Set((await db.notes.where("workspaceId").equals(workspaceId).toArray()).map((n) => n.folderId));
    for (const f of folders.sort((a,b) => b.path.length - a.path.length)) {
      if (f.obsidianVaultId === vaultId && !used.has(f.id)) await db.noteFolders.delete(f.id);
      else used.add(f.parentId);
    }
    await db.obsidianRuns.update(id, { status: keepCopies ? "done" : "undone" });
  });
}
