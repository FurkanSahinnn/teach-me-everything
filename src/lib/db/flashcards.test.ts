import { afterEach, describe, expect, it } from "vitest";
import { listFlashcardsByWorkspace, saveGeneratedFlashcards } from "./flashcards";
import { db } from "./schema";

describe("saveGeneratedFlashcards", () => {
  afterEach(async () => {
    await db.flashcards.clear();
    await db.decks.clear();
  });

  it("keeps the note passages and the notes origin of cards made from a folder", async () => {
    const notePassages = [{ id: "note-1", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi" }];
    const notes = { folderId: "f", folderPath: "Kasa/Fizik", noteIds: ["note-1"], presetId: "anthropic" };

    await saveGeneratedFlashcards(
      { workspaceId: "ws", name: "Fizik", nameEn: "Fizik", color: "var(--color-accent)" },
      undefined,
      [{
        question: "Foton enerjisi neye bağlı?",
        answer: "Frekansa",
        notePassages,
        generatedFrom: { kind: "notes", notes, model: "m", generatedAt: 1 },
      }],
    );

    const [card] = await listFlashcardsByWorkspace("ws");
    expect(card?.notePassages).toEqual(notePassages);
    expect(card?.generatedFrom).toEqual({ kind: "notes", notes, model: "m", generatedAt: 1 });
    expect(card?.sourceId).toBeUndefined();
  });
});
