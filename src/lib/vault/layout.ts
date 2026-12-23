// Where things live under the chosen root:
// `{workspace folder}/{note folders}/{title}.md`. Pure; all paths here are
// POSIX and relative to the root unless said otherwise.

import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import { buildMarkdownFilename, slugifyFilename } from "./filename";
import { detectSeparator, splitFolderPath } from "./paths";
import { resolveNoteFolderPath } from "./serialize";

/** One path segment. Leading dots go: `..` would escape, `.x` would be hidden. */
export function safeSegment(name: string): string {
  const slug = slugifyFilename(name).replace(/^[.\s]+/, "").replace(/[.\s]+$/, "");
  return slug.length > 0 ? slug : "untitled";
}

export function folderSegments(
  note: Pick<NoteRecord, "title" | "folderId">,
  foldersById: Map<string, NoteFolderRecord>,
): string[] {
  return splitFolderPath(resolveNoteFolderPath(note, foldersById)).map(safeSegment);
}

export function pathKey(relPath: string): string {
  return relPath.normalize("NFC").toLowerCase();
}

export function toAbsolute(root: string, relPath: string): string {
  const segments = relPath.split("/");
  if (segments.some((s) => s === "" || s === "." || s === ".." || s.includes("\\"))) {
    throw new Error(`Path leaves the vault folder: ${relPath}`);
  }
  const sep = detectSeparator(root);
  return `${root.replace(/[\\/]+$/, "")}${sep}${segments.join(sep)}`;
}

/** null when the path is not below the root. */
export function toRelative(root: string, absPath: string): string | null {
  const slashed = (p: string): string => p.replace(/[\\/]+/g, "/").replace(/\/+$/, "").normalize("NFC");
  const base = `${slashed(root)}/`;
  const path = slashed(absPath);
  if (!path.toLowerCase().startsWith(base.toLowerCase())) return null;
  const rel = path.slice(base.length);
  if (rel === "" || rel.split("/").some((s) => s === "." || s === "..")) return null;
  return rel;
}

export function isIgnored(relPath: string): boolean {
  return relPath.split("/").some((s) => s.startsWith(".")) || /\.tmp\.[^/]+$/i.test(relPath);
}

/** File name for a note; `n` above 1 is used when the plain name is taken. */
export function noteFileName(dirAbs: string, title: string, noteId: string, n: number): string {
  const slug = safeSegment(title);
  return buildMarkdownFilename(dirAbs, n > 1 ? `${slug} (${n})` : slug, noteId.slice(-6));
}
