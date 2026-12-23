import { createNote, getNote } from "@/lib/db/notes";
import type { NoteRecord } from "@/lib/db/types";

/**
 * Keeps the version of a note that the open editor is about to overwrite as a
 * second note next to it, marked with `label` in its title.
 */
export async function keepConflictCopy(noteId: string, content: string, label: string): Promise<NoteRecord | null> {
  const note = await getNote(noteId);
  if (!note) return null;
  const titled = /^[ \t]*#[ \t]+.*$/m.test(content);
  return createNote({
    workspaceId: note.workspaceId,
    folderId: note.folderId,
    ...(note.readerSourceId ? { readerSourceId: note.readerSourceId } : {}),
    content: titled
      ? content.replace(/^[ \t]*#[ \t]+.*$/m, (heading) => `${heading.trimEnd()} (${label})`)
      : `# ${note.title} (${label})\n\n${content}`,
  });
}
