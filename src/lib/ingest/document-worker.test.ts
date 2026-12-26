// Runs the worker module in the plain node environment, where (as in a real
// Web Worker) there is no DOMParser. jsdom-based tests cannot catch this.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { DocumentRequest, DocumentResponse } from "./document";
import { sampleEpub, samplePptx } from "./document-fixtures.test-helpers";

let listener: (event: { data: DocumentRequest }) => void;
let posted: DocumentResponse[] = [];

async function send(type: DocumentRequest["type"], bytes: Uint8Array<ArrayBuffer>): Promise<DocumentResponse> {
  posted = [];
  listener({ data: { type, buffer: bytes.buffer, labels: { slide: "Slayt", notes: "Notlar" } } });
  await vi.waitFor(() => expect(posted.some((message) => message.kind !== "progress")).toBe(true));
  return posted[posted.length - 1]!;
}

beforeAll(async () => {
  vi.stubGlobal("self", {
    addEventListener: (_: string, fn: typeof listener) => {
      listener = fn;
    },
    postMessage: (message: DocumentResponse) => posted.push(message),
  });
  await import("./document-worker");
});
afterAll(() => vi.unstubAllGlobals());

describe("document-worker", () => {
  it("reads both formats without DOM APIs", async () => {
    expect(typeof (globalThis as { DOMParser?: unknown }).DOMParser).toBe("undefined");
    expect(await send("pptx", samplePptx())).toMatchObject({
      kind: "done",
      parsed: {
        meta: { pageCount: 1, byteSize: samplePptx().length, contentHash: expect.stringMatching(/^[\da-f]{64}$/) },
        chunks: [{ page: 1, section: "Hücre", text: "## Hücre\n\n- Zar\n- Çekirdek" }],
      },
    });
    const book = await send("epub", sampleEpub());
    expect(book).toMatchObject({ kind: "done", parsed: { meta: { title: "Işığın Öyküsü", author: "Ayşe Yılmaz", language: "tr" } } });
    expect(posted[0]).toMatchObject({ kind: "progress" });
  });

  it("reports why a file cannot be read", async () => {
    expect(await send("epub", new Uint8Array(100))).toEqual({ kind: "error", code: "document_broken" });
  });
});
