import { createNote, listNotesByWorkspace, updateNote } from "@/lib/db/notes";
import { blockquote } from "@/lib/notes/blockquote";

/** Appends `quote` to the document's newest note, creating one if needed. */
export async function addQuoteToDocumentNote(input: {
  workspaceId: string;
  sourceId: string;
  title: string;
  quote: string;
}): Promise<void> {
  const block = blockquote(input.quote);
  const notes = await listNotesByWorkspace(input.workspaceId);
  // Linked vault notes are read-only; writing to one would silently do nothing.
  const note = notes.find((n) => n.readerSourceId === input.sourceId && !n.obsidian?.linked);
  if (note) {
    await updateNote(note.id, { content: `${note.content.trimEnd()}\n\n${block}\n` });
    return;
  }
  await createNote({
    workspaceId: input.workspaceId,
    readerSourceId: input.sourceId,
    content: `# ${input.title}\n\n${block}\n`,
  });
}
