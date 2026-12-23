import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnkiCard } from "@/lib/anki/types";
import { importAnkiCards } from "./anki-import";
import { createDeck, createFlashcard, listDecksByWorkspace, listFlashcardsByWorkspace } from "./flashcards";
import { db } from "./schema";

const basic = (question: string, deck = "Ana::Alt", extra: Partial<AnkiCard> = {}): AnkiCard =>
  ({ deck, question, answer: "c", tags: ["t"], ...extra });
const cloze = (index: number): AnkiCard => ({
  deck: "Ana::Alt", question: `q${index}`, answer: `a${index}`, tags: [],
  cloze: { text: "{{c1::a}} {{c2::b}}", index, noteKey: "n1" },
});
const run = (cards: AnkiCard[], extra: Partial<Parameters<typeof importAnkiCards>[0]> = {}) =>
  importAnkiCards({ workspaceId: "ws", color: "var(--color-accent)", cards, keepProgress: false, ...extra });
const PROGRESS = { ease: 2.1, interval: 9, repetitions: 3, lapses: 1, reviews: 5, dueAt: 123_456 };

describe("importAnkiCards", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await db.flashcards.clear();
    await db.decks.clear();
  });

  it("creates decks, reuses existing ones and groups cloze siblings", async () => {
    const existing = await createDeck({ workspaceId: "ws", name: "Ana / Alt", color: "x" });
    const result = await run([basic("bir"), basic("iki", "Yeni"), cloze(1), cloze(2)]);

    expect(result).toMatchObject({ imported: 4, duplicates: 0, decksCreated: 1 });
    const decks = await listDecksByWorkspace("ws");
    expect(decks.map((deck) => deck.name).sort()).toEqual(["Ana / Alt", "Yeni"]);
    const cards = await listFlashcardsByWorkspace("ws");
    expect(cards.find((card) => card.question === "bir")).toMatchObject({
      deckId: existing.id, tags: ["t"], reviewCount: 0, generatedFrom: { kind: "import" },
    });
    const groups = cards.filter((card) => card.cloze).map((card) => card.cloze!);
    expect(new Set(groups.map((entry) => entry.groupId)).size).toBe(1);
    expect(groups.map((entry) => entry.index).sort()).toEqual([1, 2]);
  });

  it("does not double cards on a second import and keeps the sibling group", async () => {
    await createFlashcard({ workspaceId: "ws", question: "elle   yazılan", answer: "c" });
    await run([basic("bir"), cloze(1)]);
    const again = await run([basic("bir "), basic("elle yazılan"), cloze(1), cloze(2), basic("yeni"), basic("yeni")]);

    expect(again).toMatchObject({ imported: 2, duplicates: 4 });
    const cards = await listFlashcardsByWorkspace("ws");
    expect(cards).toHaveLength(5);
    expect(new Set(cards.filter((card) => card.cloze).map((card) => card.cloze!.groupId)).size).toBe(1);
  });

  it("keeps progress only when asked", async () => {
    await run([basic("ilerlemeli", "D", { progress: PROGRESS })], { keepProgress: true });
    await run([basic("sıfırdan", "D", { progress: PROGRESS })]);
    const cards = await listFlashcardsByWorkspace("ws");

    expect(cards.find((card) => card.question === "ilerlemeli")).toMatchObject({
      ease: 2.1, interval: 9, repetitions: 3, lapses: 1, againCount: 1, successCount: 4, reviewCount: 5, dueAt: 123_456,
    });
    expect(cards.find((card) => card.question === "sıfırdan")).toMatchObject({ ease: 2.5, interval: 0, reviewCount: 0 });
  });

  it.each(["cancel", "error"])("leaves nothing behind after %s", async (reason) => {
    const controller = new AbortController();
    const cards = Array.from({ length: 450 }, (_, index) => basic(`soru ${index}`));
    const onProgress = vi.fn(() => {
      if (reason === "cancel") controller.abort();
      else throw new Error("disk full");
    });

    await expect(run(cards, { signal: controller.signal, onProgress })).rejects.toThrow(reason === "cancel" ? "cancelled" : "disk full");
    expect(onProgress).toHaveBeenCalledTimes(1);
    expect(await db.flashcards.count()).toBe(0);
    expect(await db.decks.count()).toBe(0);
  });
});

it("keeps the extra note of a cloze card and still recognises it on a second import", async () => {
  const noted: AnkiCard = { ...cloze(1), answer: "a1\n\nek", cloze: { text: "{{c1::a}} {{c2::b}}", index: 1, noteKey: "n1", extra: "ek" } };
  await run([noted]);
  expect((await listFlashcardsByWorkspace("ws")).find((card) => card.cloze)?.cloze?.extra).toBe("ek");
  expect(await run([noted])).toMatchObject({ imported: 0, duplicates: 1 });
  await db.flashcards.clear();
  await db.decks.clear();
});
