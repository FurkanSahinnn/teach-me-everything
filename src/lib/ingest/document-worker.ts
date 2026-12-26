/// <reference lib="webworker" />

// Web Worker: unpacks a slide deck or e-book and splits it into chunks. The
// whole job runs here because the readers need no DOM.

import { DocumentError } from "./document-error";
import type { DocumentRequest, DocumentResponse } from "./document";
import { readEpub } from "./epub";
import { readPptx } from "./pptx";

declare const self: DedicatedWorkerGlobalScope;

const post = (message: DocumentResponse): void => self.postMessage(message);

self.addEventListener("message", (event: MessageEvent<DocumentRequest>) => {
  void run(event.data);
});

async function run({ type, buffer, labels }: DocumentRequest): Promise<void> {
  try {
    let shown = 0;
    const onProgress = (fraction: number): void => {
      const pct = 10 + Math.floor(fraction * 85);
      if (pct > shown) post({ kind: "progress", pct });
      shown = Math.max(shown, pct);
    };
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    const contentHash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const bytes = new Uint8Array(buffer);
    const meta = { byteSize: bytes.length, contentHash };
    if (type === "pptx") {
      const { slideCount, chunks } = readPptx(bytes, { labels, onProgress });
      post({ kind: "done", parsed: { meta: { ...meta, pageCount: slideCount }, chunks } });
    } else {
      const { chunks, ...book } = readEpub(bytes, { onProgress });
      post({ kind: "done", parsed: { meta: { ...meta, ...book }, chunks } });
    }
  } catch (error) {
    if (error instanceof DocumentError) post({ kind: "error", code: error.code });
    else post({ kind: "error", message: error instanceof Error ? error.message : String(error) });
  }
}
