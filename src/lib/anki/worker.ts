/// <reference lib="webworker" />

// Web Worker: unpacking and reading an Anki file can take seconds.
import { readAnkiFile } from "./read";
import { AnkiError, type MediaLabels } from "./types";

declare const self: DedicatedWorkerGlobalScope;

type Incoming = { fileName: string; buffer: ArrayBuffer; labels: MediaLabels };

self.addEventListener("message", (event: MessageEvent<Incoming>) => {
  const { fileName, buffer, labels } = event.data;
  readAnkiFile(new Uint8Array(buffer), fileName, { labels }).then(
    (result) => self.postMessage({ kind: "done", result }),
    (error: unknown) => self.postMessage(error instanceof AnkiError
      ? { kind: "error", code: error.code }
      : { kind: "error", message: error instanceof Error ? error.message : String(error) }),
  );
});
