import { afterEach, describe, expect, it, vi } from "vitest";
import { parseAnkiFile } from "./parse";

class FakeWorker {
  static last: FakeWorker;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  terminate = vi.fn();
  posted: { fileName: string } | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(message: { fileName: string }): void {
    this.posted = message;
  }
}

const file = (size = 3) => ({ name: "d.apkg", size, arrayBuffer: async () => new ArrayBuffer(3) }) as File;
const labels = { image: "görsel", sound: "ses" };
const started = () => vi.waitFor(() => expect(FakeWorker.last?.posted).toBeTruthy());

describe("parseAnkiFile", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("hands the file to a worker and returns its cards", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const handle = parseAnkiFile(file(), labels);
    await started();
    FakeWorker.last.onmessage!({ data: { kind: "done", result: { cards: [] } } });
    await expect(handle.promise).resolves.toEqual({ cards: [] });
    expect(FakeWorker.last.terminate).toHaveBeenCalled();
  });

  it("passes on the reason, stops on cancel and refuses a huge file unread", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const failing = parseAnkiFile(file(), labels);
    await started();
    FakeWorker.last.onmessage!({ data: { kind: "error", code: "encrypted" } });
    await expect(failing.promise).rejects.toMatchObject({ code: "encrypted" });

    const cancelled = parseAnkiFile(file(), labels);
    cancelled.cancel();
    await expect(cancelled.promise).rejects.toThrow("cancelled");

    await expect(parseAnkiFile(file(1e9), labels).promise).rejects.toMatchObject({ code: "too_large" });
  });
});
