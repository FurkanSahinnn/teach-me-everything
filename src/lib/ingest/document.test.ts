import { afterEach, expect, it, vi } from "vitest";
import { MAX_DOCUMENT_BYTES, parseDocument, type DocumentRequest, type DocumentResponse } from "./document";
import { ingestErrorText } from "./document-error";

const file = (size = 3): File => ({ size, arrayBuffer: async () => new ArrayBuffer(3) }) as unknown as File;

function stubWorker(answer: DocumentResponse[]): { sent: DocumentRequest[]; terminate: ReturnType<typeof vi.fn> } {
  const sent: DocumentRequest[] = [];
  const terminate = vi.fn();
  vi.stubGlobal("Worker", class {
    onmessage: ((event: { data: DocumentResponse }) => void) | null = null;
    terminate = terminate;
    postMessage(message: DocumentRequest): void {
      sent.push(message);
      queueMicrotask(() => answer.forEach((data) => this.onmessage?.({ data })));
    }
  });
  return { sent, terminate };
}

afterEach(() => vi.unstubAllGlobals());

it("passes on progress and the result, and stops the worker", async () => {
  const parsed = { meta: { byteSize: 3, contentHash: "h", pageCount: 2 }, chunks: [] };
  const { sent, terminate } = stubWorker([{ kind: "progress", pct: 40 }, { kind: "done", parsed }]);
  const onProgress = vi.fn();
  await expect(parseDocument("pptx", file(), { onProgress }).promise).resolves.toEqual(parsed);
  expect(onProgress).toHaveBeenCalledWith({ phase: "parsing", pct: 40 });
  expect(sent[0]).toMatchObject({ type: "pptx", labels: { slide: "Slayt", notes: "Konuşmacı notları" } });
  expect(terminate).toHaveBeenCalled();
});

it("fails with a message a person can read, in both languages", async () => {
  stubWorker([{ kind: "error", code: "document_drm" }]);
  const message = await parseDocument("epub", file()).promise.catch((error: Error) => error.message);
  expect(ingestErrorText(String(message), (tr) => tr)).toContain("kopya korumalı");
  expect(ingestErrorText(String(message), (_, en) => en)).toContain("copy protected");
  expect(ingestErrorText("HTTP 500", (tr) => tr)).toBe("HTTP 500");
});

it("refuses a huge file before reading it, and can be cancelled", async () => {
  const { sent } = stubWorker([]);
  await expect(parseDocument("epub", file(MAX_DOCUMENT_BYTES + 1)).promise).rejects.toMatchObject({ code: "document_too_large" });
  const handle = parseDocument("epub", file());
  handle.cancel();
  await expect(handle.promise).rejects.toThrow("cancelled");
  expect(sent).toEqual([]);
});
