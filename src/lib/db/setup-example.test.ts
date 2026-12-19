// @vitest-environment node
// Use native Blob structured cloning for the IndexedDB round trip.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "./schema";
import { addSetupExample } from "./setup-example";
import { createWorkspace, deleteWorkspace } from "./workspaces";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe("setup example", () => {
  it.each(["tr", "en"] as const)("creates one readable source and five linked cards in %s", async (locale) => {
    await addSetupExample(locale);
    expect(await db.workspaces.count()).toBe(1);
    const workspace = await db.workspaces.toCollection().first();
    const sources = await db.sources.toArray();
    expect(sources).toHaveLength(1);
    const source = sources[0]!;
    expect(source).toMatchObject({
      workspaceId: workspace?.id, type: "txt", ingestStatus: "ready", embeddingStatus: "missing",
    });
    const blob = await db.sourceBlobs.get(source.id);
    const chunks = await db.chunks.toArray();
    const text = chunks.map((chunk) => chunk.text).join("\n\n");
    expect(text).toContain(locale === "en" ? "photon" : "foton");
    expect(await blob?.blob.text()).toEqual(text);
    expect(source.byteSize).toBe(blob?.blob.size);
    expect(await db.decks.count()).toBe(1);
    const deck = await db.decks.toCollection().first();
    const cards = await db.flashcards.toArray();
    expect(cards).toHaveLength(5);
    expect(new Set(cards.map((card) => card.question)).size).toBe(5);
    for (const card of cards) {
      expect(card).toMatchObject({
        sourceId: source.id, workspaceId: workspace?.id, deckId: deck?.id, repetitions: 0,
      });
      expect(chunks.find((chunk) => chunk.id === card.chunkId)?.text).toContain(card.answer);
      expect(card.dueAt).toBeLessThanOrEqual(Date.now());
    }
  });

  it("does not overwrite existing work or duplicate the example, even on concurrent clicks", async () => {
    const original = await createWorkspace({ id: "qft", name: "Mine", initials: "M", color: "#333" });
    await Promise.all([addSetupExample("tr"), addSetupExample("tr")]);
    expect(await db.workspaces.count()).toBe(2);
    expect(await db.workspaces.get(original.id)).toEqual(original);
    const [example] = (await db.workspaces.toArray()).filter((workspace) => workspace.id !== original.id);
    await db.workspaces.update(example!.id, { name: "My notes" });
    await addSetupExample("en");
    expect((await db.workspaces.get(example!.id))?.name).toBe("My notes");
    expect(await db.flashcards.count()).toBe(5);
    await deleteWorkspace(example!.id);
    await addSetupExample("en");
    expect(await db.workspaces.count()).toBe(2);
    expect(await db.sources.count()).toBe(1);
    expect(await db.flashcards.count()).toBe(5);
  });
});
