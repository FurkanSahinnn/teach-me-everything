// Main-thread side of the Anki import, shaped like the PDF and DOCX parsers:
// one worker per file, a {promise, cancel} handle.
import { ANKI_LIMITS, AnkiError, type AnkiErrorCode, type MediaLabels, type ReadResult } from "./types";

type Outgoing =
  | { kind: "done"; result: ReadResult }
  | { kind: "error"; code?: AnkiErrorCode; message?: string };

export type AnkiParseHandle = { promise: Promise<ReadResult>; cancel: () => void };

export function parseAnkiFile(file: File, labels: MediaLabels): AnkiParseHandle {
  let worker: Worker | null = null;
  let cancelled = false;
  let fail: (error: Error) => void = () => {};

  const promise = new Promise<ReadResult>((resolve, reject) => {
    fail = reject;
    // Before reading it: a huge file would fill the memory first.
    if (file.size > ANKI_LIMITS.maxFileBytes) {
      reject(new AnkiError("too_large"));
      return;
    }
    file.arrayBuffer().then((buffer) => {
      if (cancelled) return;
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<Outgoing>) => {
        worker?.terminate();
        const data = event.data;
        if (data.kind === "done") resolve(data.result);
        else reject(data.code ? new AnkiError(data.code) : new Error(data.message));
      };
      worker.onerror = (event) => {
        worker?.terminate();
        reject(new Error(event.message || "anki_worker_error"));
      };
      worker.postMessage({ fileName: file.name, buffer, labels }, [buffer]);
    }, reject);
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
