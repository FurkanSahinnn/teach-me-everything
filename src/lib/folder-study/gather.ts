// Reads a notes folder for study-material generation. Everything is read
// fresh from Dexie at call time, so the review screen and the send both see
// the notes as they are now (a linked vault may have synced in between).

import { getNoteFolder, listFoldersByWorkspace } from "@/lib/db/note-folders";
import { listNotesByWorkspace } from "@/lib/db/notes";
import { estimateTokenCount } from "@/lib/notes/source-sync";
import { folderSubtree } from "@/lib/notes/tree";
import { notePassages } from "@/lib/obsidian/search";
import { sha256Hex } from "@/lib/vault/hash";
import type { ExcludedNote, FolderMaterial, GatheredNote } from "./types";

/** Prompt overhead per passage: the `---chunk #N · section: <path>---` header. */
const PASSAGE_HEADER_TOKENS = 12;

/**
 * The notes of a folder and all its subfolders, cut into passages without
 * their properties block. Notes missing on disk or without text are listed
 * in `excluded` with the reason. Null when the folder is not in the workspace.
 */
export async function gatherFolder(
  workspaceId: string,
  folderId: string,
): Promise<FolderMaterial | null> {
  const folder = await getNoteFolder(folderId);
  if (!folder || folder.workspaceId !== workspaceId) return null;
  const subtree = folderSubtree(folderId, await listFoldersByWorkspace(workspaceId));
  const inFolder = (await listNotesByWorkspace(workspaceId))
    .filter((n) => n.folderId !== null && subtree.has(n.folderId))
    .map((n) => ({ note: n, path: n.obsidian?.path ?? n.path }))
    .sort((a, b) => a.path.localeCompare(b.path));

  const notes: GatheredNote[] = [];
  const excluded: ExcludedNote[] = [];
  for (const { note, path } of inFolder) {
    if (note.obsidian?.missing) {
      excluded.push({ id: note.id, path, reason: "missing" });
      continue;
    }
    const passages = notePassages(note, { skipFrontmatter: true });
    if (passages.length === 0) {
      excluded.push({ id: note.id, path, reason: "empty" });
      continue;
    }
    const tokens = passages.reduce((sum, p) => sum + estimateTokenCount(p.text) + PASSAGE_HEADER_TOKENS, 0);
    notes.push({ id: note.id, path, title: note.title, tokens, passages });
  }
  return { workspaceId, folderId, folderName: folder.name, folderPath: folder.path, notes, excluded };
}

/** Fingerprint of exactly what would be sent for these notes from this folder. */
export async function selectionDigest(
  folderId: string,
  notes: ReadonlyArray<GatheredNote>,
): Promise<string> {
  return sha256Hex(JSON.stringify([
    folderId,
    notes.map((n) => [n.id, n.path, n.passages.map((p) => [p.line, p.text])]),
  ]));
}
