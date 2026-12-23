import { describe, expect, it, vi } from "vitest";

type Posted = { kind: string; code?: string; result?: { cards: unknown[] } };

describe("anki worker", () => {
  it("reads a file without DOM APIs and reports failures by code", async () => {
    let listener: (event: { data: unknown }) => void = () => {};
    const posted: Posted[] = [];
    vi.stubGlobal("self", {
      addEventListener: (_: string, fn: (event: { data: unknown }) => void) => {
        listener = fn;
      },
      postMessage: (message: Posted) => posted.push(message),
    });
    await import("./worker");
    const labels = { image: "görsel", sound: "ses" };
    listener({ data: { fileName: "a.txt", buffer: new TextEncoder().encode("<b>a</b>\tb").buffer, labels } });
    listener({ data: { fileName: "a.pdf", buffer: new ArrayBuffer(1), labels } });
    await vi.waitFor(() => expect(posted).toHaveLength(2));
    expect(posted.find((entry) => entry.kind === "done")!.result!.cards).toHaveLength(1);
    expect(posted.find((entry) => entry.kind === "error")!.code).toBe("unsupported");
    vi.unstubAllGlobals();
  });
});
