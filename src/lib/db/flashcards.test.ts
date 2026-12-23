import { afterEach, describe, expect, it } from "vitest";
import {
  applyReview,
  createClozeCards,
  listFlashcardsByWorkspace,
  saveGeneratedFlashcards,
  updateClozeGroup,
} from "./flashcards";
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

describe("fill-in-the-blank card groups", () => {
  afterEach(async () => {
    await db.flashcards.clear();
    await db.reviewLogs.clear();
  });

  const TEXT = "{{c1::Işık}} bir {{c2::dalga}} olarak yayılır.";
  const make = () => createClozeCards({ workspaceId: "ws", text: TEXT, tags: ["fizik"], sourceId: "s1" });
  const byIndex = async (workspaceId = "ws") =>
    new Map((await listFlashcardsByWorkspace(workspaceId)).map((card) => [card.cloze!.index, card]));

  it("creates one card per number, sharing a group id", async () => {
    const created = await make();
    const cards = await byIndex();

    expect(created).toHaveLength(2);
    expect(cards.get(1)).toMatchObject({ question: "[...] bir dalga olarak yayılır.", answer: "Işık", sourceId: "s1" });
    expect(cards.get(2)).toMatchObject({ question: "Işık bir [...] olarak yayılır.", answer: "dalga" });
    expect(cards.get(1)!.cloze!.groupId).toBe(cards.get(2)!.cloze!.groupId);
  });

  it("refuses an invalid text without writing anything", async () => {
    await expect(createClozeCards({ workspaceId: "ws", text: "{{c1::açık" })).rejects.toThrow();
    expect(await db.flashcards.count()).toBe(0);
  });

  it("keeps the history of numbers that stay, adds new ones and deletes the missing ones", async () => {
    await make();
    const before = await byIndex();
    const groupId = before.get(1)!.cloze!.groupId;
    const next = { ease: 2.6, interval: 6, repetitions: 2, dueAt: Date.now() + 1000 };
    await applyReview(before.get(1)!.id, "good", next);
    await applyReview(before.get(2)!.id, "good", next);

    const result = await updateClozeGroup({
      workspaceId: "ws", groupId,
      text: "{{c1::Ses}} bir dalga olarak {{c3::yayılır}}.",
      patch: { tags: ["ses"] },
    });

    const after = await byIndex();
    expect(result).toEqual({ updated: 1, created: 1, deleted: 1 });
    expect([...after.keys()].sort()).toEqual([1, 3]);
    expect(after.get(1)).toMatchObject({ id: before.get(1)!.id, answer: "Ses", interval: 6, reviewCount: 1, tags: ["ses"] });
    expect(after.get(3)).toMatchObject({ answer: "yayılır", reviewCount: 0, sourceId: "s1", tags: ["ses"] });
    expect(after.get(3)!.cloze!.groupId).toBe(groupId);
    expect(await db.reviewLogs.where("flashcardId").equals(before.get(2)!.id).count()).toBe(0);
  });

  it("leaves a copy of the group in another workspace alone", async () => {
    await make();
    const [original] = await listFlashcardsByWorkspace("ws");
    await db.flashcards.add({ ...original!, id: "copy", workspaceId: "other" });

    await updateClozeGroup({ workspaceId: "ws", groupId: original!.cloze!.groupId, text: "{{c1::Ses}}" });

    expect(await db.flashcards.get("copy")).toEqual({ ...original!, id: "copy", workspaceId: "other" });
  });

  it("changes nothing when the group no longer exists", async () => {
    await expect(updateClozeGroup({ workspaceId: "ws", groupId: "gone", text: TEXT })).rejects.toThrow();
    expect(await db.flashcards.count()).toBe(0);
  });
});

it("keeps the extra note below the hidden words when the sentence is edited", async () => {
  const [card] = await createClozeCards({ workspaceId: "ws-extra", text: "{{c1::a}} b", extra: "**ek**" });
  expect(card).toMatchObject({ answer: "a\n\n**ek**", cloze: { extra: "**ek**" } });
  const edit = { workspaceId: "ws-extra", groupId: card!.cloze!.groupId };

  await updateClozeGroup({ ...edit, text: "{{c1::x}} b {{c2::y}}" });
  const cards = await listFlashcardsByWorkspace("ws-extra");
  expect(cards.map((entry) => entry.answer).sort()).toEqual(["x\n\n**ek**", "y\n\n**ek**"]);

  await updateClozeGroup({ ...edit, text: "{{c1::x}} b", extra: "" });
  const [after] = await listFlashcardsByWorkspace("ws-extra");
  expect(after!.answer).toBe("x");
  expect(after!.cloze).not.toHaveProperty("extra");
  await db.flashcards.clear();
});
