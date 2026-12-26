import { afterEach, beforeEach, expect, it } from "vitest";
import { bulkAddChunks, deleteChunksBySource } from "./chunks";
import { db } from "./schema";
import { findSourcePassage } from "./source-passage";
import { createSource } from "./sources";

let sourceId = "";
const add = (texts: string[], section?: string) => bulkAddChunks(texts.map((text, index) => ({
  sourceId, workspaceId: "ws", index, text, tokenCount: 1, ...(section ? { section } : {}),
})));

beforeEach(async () => {
  await db.delete();
  await db.open();
  sourceId = (await createSource({ workspaceId: "ws", type: "pdf", title: "Optik" })).id;
});
afterEach(() => db.delete());

it("finds the passage by id, also when only the passage was stored", async () => {
  const [, second] = await add(["bir", "iki"]);
  expect(await findSourcePassage({ sourceId, chunkRef: second!.id, madeAt: Date.now() }))
    .toMatchObject({ source: { id: sourceId }, chunk: { text: "iki" }, exact: true });
  expect(await findSourcePassage({ chunkRef: second!.id, madeAt: Date.now() }))
    .toMatchObject({ source: { id: sourceId }, chunk: { text: "iki" }, exact: true });
});

it("reads the number older cards and quizzes stored", async () => {
  await add(["bir", "iki"]);
  expect(await findSourcePassage({ sourceId, chunkRef: "#1", madeAt: Date.now() }))
    .toMatchObject({ chunk: { text: "iki" }, exact: true });
});

it("does not trust a stored number once the source was split again", async () => {
  const madeAt = Date.now() - 1000;
  await add(["başka", "metin"], "Giriş");
  expect(await findSourcePassage({ sourceId, chunkRef: "#1", madeAt })).toMatchObject({ source: { id: sourceId } });
  expect((await findSourcePassage({ sourceId, chunkRef: "#1", madeAt }))?.chunk).toBeUndefined();
  expect(await findSourcePassage({ sourceId, chunkRef: "#1", section: "Giriş", madeAt }))
    .toMatchObject({ chunk: { text: "başka" }, exact: false });
});

it("still names the source when the passage is gone, and nothing when the source is", async () => {
  const [first] = await add(["bir"]);
  await deleteChunksBySource(sourceId);
  expect(await findSourcePassage({ sourceId, chunkRef: first!.id, madeAt: 0 })).toMatchObject({ source: { title: "Optik" } });
  expect(await findSourcePassage({ chunkRef: first!.id, madeAt: 0 })).toBeNull();
  await db.sources.delete(sourceId);
  expect(await findSourcePassage({ sourceId, madeAt: 0 })).toBeNull();
});
