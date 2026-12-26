import { createNote } from "@/lib/db/notes";
import type { NoteRecord, SourceType } from "@/lib/db/types";
import { blockquote } from "@/lib/notes/blockquote";
import { placeLabel, type PlacedHighlight } from "./passages";

/** A new note with the highlights as quotes and the reader's notes under them. No AI call. */
export async function createHighlightsNote(input: {
  workspaceId: string;
  sourceId: string;
  sourceTitle: string;
  sourceType: SourceType;
  placed: readonly PlacedHighlight[];
  pick: (tr: string, en: string) => string;
}): Promise<NoteRecord> {
  const { workspaceId, sourceId, placed, pick } = input;
  const sourceTitle = input.sourceTitle.replace(/\s+/g, " ").trim();
  const quotes = placed.flatMap((item) => {
    const place = placeLabel(item, input.sourceType, pick);
    const note = item.highlight.userNote?.trim();
    return [blockquote(item.highlight.text), ...(place ? [`— ${place}`] : []), ...(note ? [note] : [])];
  });
  return createNote({
    workspaceId,
    // Shows the note in the reader's own notes tab too.
    readerSourceId: sourceId,
    content: [
      `# ${pick(`${sourceTitle} vurguları`, `Highlights from ${sourceTitle}`)}`,
      ...quotes,
      `${pick("Kaynak", "Source")}: [[source:${sourceId}]]\n`,
    ].join("\n\n"),
  });
}
