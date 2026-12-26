import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import { detectSourceType, dismissUpload, enqueueUploads, getUploads, retryUploads } from "./upload-queue";

const h = vi.hoisted(() => ({ parseText: vi.fn(), parseDocument: vi.fn(), embed: vi.fn() }));

vi.mock("@/lib/ingest/pdf", () => ({ parsePlainText: h.parseText, parsePdf: vi.fn() }));
vi.mock("@/lib/ingest/docx", () => ({ parseDocx: vi.fn() }));
vi.mock("@/lib/ingest/document", () => ({ parseDocument: h.parseDocument }));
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

it("takes slide decks and e-books, but not old .ppt files", () => {
  const type = (name: string, mime = "") => detectSourceType(new File(["x"], name, { type: mime }));
  expect([type("Ders.PPTX"), type("kitap.epub"), type("kitap", "application/epub+zip"), type("eski.ppt")]).toEqual(["pptx", "epub", "epub", null]);
});

it("names a book after its metadata and leaves the page count out", async () => {
  holdEmbedding();
  h.parseDocument.mockReturnValue({
    cancel: () => {},
    promise: Promise.resolve({ meta: { byteSize: 1, contentHash: "h", title: "Işık", author: "A. Yılmaz", language: "tr" }, chunks: parsed.chunks }),
  });
  enqueueUploads("ws", [new File(["x"], "k-01.epub")]);
  await vi.waitFor(() => expect(h.embed).toHaveBeenCalled());
  dismissUpload(getUploads()[0]!.id);
  await settle();
  const [source] = await db.sources.toArray();
  expect(source).toMatchObject({ type: "epub", ingestStatus: "ready", title: "Işık", author: "A. Yılmaz", meta: { language: "tr" } });
  expect(source?.pageCount).toBeUndefined();
});

it("does not show a file without text as ready", async () => {
  h.parseDocument.mockImplementation(() => ({ cancel: () => {}, promise: Promise.reject(new Error("document_no_text")) }));
  enqueueUploads("ws", [new File(["x"], "resimler.pptx")]);
  await vi.waitFor(() => expect(getUploads()[0]?.status).toBe("error"));
  expect((await db.sources.toArray())[0]).toMatchObject({ ingestStatus: "error", errorMessage: "document_no_text" });
});
