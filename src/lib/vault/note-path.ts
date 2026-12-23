// The path older versions exported a note to (directly under the root). Sync
// needs it to adopt those files where they are; new paths come from `layout.ts`.

import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import { buildMarkdownFilename, slugifyFilename } from "./filename";
import { joinPath, splitFolderPath } from "./paths";
import { resolveNoteFolderPath } from "./serialize";

export type BuildNoteAbsolutePathInput = {
  note: Pick<NoteRecord, "id" | "title" | "folderId">;
  foldersById: Map<string, NoteFolderRecord>;
  vaultRoot: string;
};

export type BuildNoteAbsolutePathResult = {
  /** The fully-resolved `{vaultRoot}/{folderPath}/{filename}` path. */
  absPath: string;
  /** Folder path in POSIX form ("Parent/Child" or "") — matches Dexie folder.path. */
  folderPath: string;
  /** Parent dir on disk: `vaultRoot` for root notes, else `vaultRoot/folderPath`. */
  parentDir: string;
  /** The bare `{slug}.md` filename (with Windows MAX_PATH truncation suffix when needed). */
  filename: string;
};

/**
 * Compute the absolute filesystem path a note serialises to. Pure: callers
 * pass in the pre-loaded `foldersById` map and a vault root string; this
 * function does no I/O.
 */
export function buildNoteAbsolutePath(
  input: BuildNoteAbsolutePathInput,
): BuildNoteAbsolutePathResult {
  const folderPath = resolveNoteFolderPath(input.note, input.foldersById);
  const parentDir =
    folderPath.length > 0
      ? joinPath(input.vaultRoot, ...splitFolderPath(folderPath))
      : input.vaultRoot;
  const slug = slugifyFilename(input.note.title);
  // Mirror export.ts: last 6 chars of the ULID-ish id are the collision
  // breaker when the slug needs to be truncated for Windows MAX_PATH.
  const suffix = input.note.id.slice(-6);
  const filename = buildMarkdownFilename(parentDir, slug, suffix);
  const absPath = joinPath(parentDir, filename);
  return { absPath, folderPath, parentDir, filename };
}
