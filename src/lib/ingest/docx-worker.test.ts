// Runs the worker module in the plain node environment, where (as in a real
// Web Worker) there is no DOMParser. jsdom-based tests cannot catch this.

import { describe, expect, it, vi } from "vitest";

vi.mock("mammoth/mammoth.browser.min.js", () => ({
  default: {
    convertToHtml: async () => ({
      value: "<h1>Title</h1><p>Body text.</p>",
      messages: [],
    }),
  },
}));

type Posted = { kind: string; message?: string; html?: string };

describe("docx-worker", () => {
  it("returns mammoth's HTML without touching DOM APIs", async () => {
    expect(typeof (globalThis as { DOMParser?: unknown }).DOMParser).toBe("undefined");
    let listener: ((e: { data: unknown }) => void) | null = null;
    const posted: Posted[] = [];
    vi.stubGlobal("self", {
      addEventListener: (_: string, fn: (e: { data: unknown }) => void) => {
        listener = fn;
      },
      postMessage: (m: Posted) => posted.push(m),
    });
    await import("./docx-worker");
    listener!({ data: { kind: "parse", id: "j1", buffer: new ArrayBuffer(4), byteSize: 4 } });
    await vi.waitFor(() =>
      expect(posted.some((m) => m.kind === "done" || m.kind === "error")).toBe(true),
    );
    const last = posted[posted.length - 1]!;
    expect(last.message).toBeUndefined();
    expect(last.kind).toBe("done");
    expect(last.html).toContain("<h1>Title</h1>");
    vi.unstubAllGlobals();
  });
});
