import { afterEach, beforeEach, expect, it } from "vitest";
import type { ChunkRecord, HighlightRecord } from "@/lib/db/types";
import { db } from "@/lib/db/schema";
import { createHighlightsNote } from "./note";
import type { PlacedHighlight } from "./passages";

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(() => db.delete());

const tr = (text: string) => text;
const highlight = (text: string, userNote?: string): HighlightRecord => ({
  id: text, text, sourceId: "src", workspaceId: "ws", color: "c", spanStart: 0, spanEnd: 0, createdAt: 1, updatedAt: 1,
  ...(userNote ? { userNote } : {}),
});

it("writes the quotes in order with their place, the reader's notes and a link to the source", async () => {
  const placed: PlacedHighlight[] = [
    { highlight: highlight("Işık\nkırılır", " Sınavda çıkar "), section: "Işık", chunk: { page: 2 } as ChunkRecord },
    { highlight: highlight("Yeri bilinmeyen") },
  ];
  const note = await createHighlightsNote({ workspaceId: "ws", sourceId: "src", sourceTitle: "Optik\nI", sourceType: "pptx", placed, pick: tr });

  expect(await db.notes.get(note.id)).toMatchObject({
    title: "Optik I vurguları",
    readerSourceId: "src",
    wikilinks: ["src"],
    content: [
      "# Optik I vurguları",
      "> Işık\n> kırılır",
      "— Işık · slayt 2",
      "Sınavda çıkar",
      "> Yeri bilinmeyen",
      "Kaynak: [[source:src]]\n",
    ].join("\n\n"),
  });
});
