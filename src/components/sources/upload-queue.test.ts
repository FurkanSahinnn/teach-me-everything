import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import { dismissUpload, enqueueUploads, getUploads, retryUploads } from "./upload-queue";

const h = vi.hoisted(() => ({ parseText: vi.fn(), embed: vi.fn() }));

vi.mock("@/lib/ingest/pdf", () => ({ parsePlainText: h.parseText, parsePdf: vi.fn() }));
vi.mock("@/lib/ingest/docx", () => ({ parseDocx: vi.fn() }));
vi.mock("@/lib/db/source-blobs", () => ({ saveSourceBlob: async () => undefined }));
vi.mock("@/lib/db/api-keys-repo", () => ({ getApiKey: async () => "key" }));
vi.mock("@/lib/ingest/embed", () => ({ embedSourceChunks: h.embed }));

const parsed = {
  meta: { pageCount: 1, byteSize: 1, contentHash: "h" },
  chunks: [{ index: 0, text: "a", tokenCount: 1 }],
};
const txt = (): File => new File(["x"], "a.txt", { type: "text/plain" });

/** An embedding request that stays open; `cancel` rejects it like the real one. */
function holdEmbedding(): { cancel: ReturnType<typeof vi.fn> } {
  let reject: (err: Error) => void = () => {};
  const cancel = vi.fn(() => reject(new Error("cancelled")));
  h.embed.mockImplementation(() => ({
    promise: new Promise((_, r) => {
      reject = r;
    }),
    cancel,
  }));
  return { cancel };
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50));

async function highlightOn(sourceId: string): Promise<void> {
  await db.highlights.add({ id: "hl", sourceId, workspaceId: "ws" } as never);
}

beforeEach(async () => {
  for (const item of getUploads()) dismissUpload(item.id);
  await db.delete();
  await db.open();
  h.parseText.mockReset().mockResolvedValue(parsed);
  h.embed.mockReset();
});

afterEach(async () => {
  await db.delete();
});

it("keeps a readable source when its row is dismissed during embedding", async () => {
  const { cancel } = holdEmbedding();
  enqueueUploads("ws", [txt()]);
  await vi.waitFor(() => expect(h.embed).toHaveBeenCalled());
  const source = (await db.sources.toArray())[0]!;
  await highlightOn(source.id);

  dismissUpload(getUploads()[0]!.id);
  await settle();

  expect(cancel).toHaveBeenCalled();
  expect(await db.sources.get(source.id)).toMatchObject({
    ingestStatus: "ready",
    embeddingStatus: "missing",
  });
  expect(await db.chunks.count()).toBe(1);
  expect(await db.highlights.count()).toBe(1);
});

it("applies the same rule to a dismissed retry of an existing source", async () => {
  h.parseText.mockRejectedValueOnce(new Error("boom"));
  holdEmbedding();
  enqueueUploads("ws", [txt()]);
  await vi.waitFor(() => expect(getUploads()[0]?.status).toBe("error"));

  retryUploads(() => true);
  await vi.waitFor(() => expect(h.embed).toHaveBeenCalled());
  dismissUpload(getUploads()[0]!.id);
  await settle();

  const rows = await db.sources.toArray();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ ingestStatus: "ready", embeddingStatus: "missing" });
});

it("leaves a finished embedding ready when the row is dismissed while vectors are stored", async () => {
  h.embed.mockImplementation((input: { chunks: { id: string }[] }) => ({
    cancel: () => {},
    promise: Promise.resolve().then(() => {
      // Lands after the last abort check, in the middle of the writes.
      queueMicrotask(() => queueMicrotask(() => dismissUpload(getUploads()[0]!.id)));
      return {
        model: "m",
        providerId: "openai",
        dim: 2,
        embeddings: input.chunks.map((c) => ({ id: c.id, vector: new Float32Array(2) })),
      };
    }),
  }));
  enqueueUploads("ws", [txt()]);
  await vi.waitFor(() => expect(getUploads()).toHaveLength(0));
  await settle();

  expect((await db.sources.toArray())[0]).toMatchObject({ embeddingStatus: "ready" });
});
