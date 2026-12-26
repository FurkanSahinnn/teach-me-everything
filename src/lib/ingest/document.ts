// Main-thread side of the slide deck and e-book import, shaped like the PDF and
// DOCX parsers: one worker per file, a {promise, cancel} handle.

import { usePrefs } from "@/stores/prefs";
import type { ChunkerOutput } from "./chunker";
import { DocumentError, type DocumentErrorCode } from "./document-error";
import type { SlideLabels } from "./pptx";

export type DocumentType = "pptx" | "epub";

export type ParsedDocument = {
  meta: {
    byteSize: number;
    contentHash: string;
    /** Slides. An e-book has no fixed pages, so it has no count. */
    pageCount?: number;
    title?: string;
    author?: string;
    language?: string;
  };
  chunks: ChunkerOutput;
};

export type DocumentRequest = { type: DocumentType; buffer: ArrayBuffer; labels: SlideLabels };

export type DocumentResponse =
  | { kind: "progress"; pct: number }
  | { kind: "done"; parsed: ParsedDocument }
  | { kind: "error"; code?: DocumentErrorCode; message?: string };

export type DocumentParseHandle = { promise: Promise<ParsedDocument>; cancel: () => void };

/** Decks and picture books are mostly images, which are stored but never unpacked. */
export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;

const LABELS: Record<"tr" | "en", SlideLabels> = {
  tr: { slide: "Slayt", notes: "Konuşmacı notları" },
  en: { slide: "Slide", notes: "Speaker notes" },
};

export function parseDocument(
  type: DocumentType,
  file: File,
  options?: { onProgress?: (p: { phase: "parsing"; pct: number }) => void },
): DocumentParseHandle {
  let worker: Worker | null = null;
  let cancelled = false;
  let fail: (error: Error) => void = () => {};

  const promise = new Promise<ParsedDocument>((resolve, reject) => {
    fail = reject;
    // Before reading it: a huge file would fill the memory first.
    if (file.size > MAX_DOCUMENT_BYTES) {
      reject(new DocumentError("document_too_large"));
      return;
    }
    file.arrayBuffer().then((buffer) => {
      if (cancelled) return;
      worker = new Worker(new URL("./document-worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<DocumentResponse>) => {
        const message = event.data;
        if (message.kind === "progress") {
          options?.onProgress?.({ phase: "parsing", pct: message.pct });
          return;
        }
        worker?.terminate();
        if (message.kind === "done") resolve(message.parsed);
        else reject(message.code ? new DocumentError(message.code) : new Error(message.message));
      };
      worker.onerror = (event) => {
        worker?.terminate();
        reject(new Error(event.message || "document_worker_error"));
      };
      const request: DocumentRequest = { type, buffer, labels: LABELS[usePrefs.getState().locale] };
      worker.postMessage(request, [buffer]);
    }).catch(reject);
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
      worker?.terminate();
      fail(new Error("cancelled"));
    },
  };
}
