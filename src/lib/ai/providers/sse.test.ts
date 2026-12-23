import { describe, expect, it } from "vitest";
import { parseSSE } from "./sse";

function chunked(...chunks: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(ctrl) {
      for (const c of chunks) ctrl.enqueue(enc.encode(c));
      ctrl.close();
    },
  });
}

async function frames(...chunks: string[]): Promise<Array<{ event: string; data: string }>> {
  const out: Array<{ event: string; data: string }> = [];
  for await (const f of parseSSE(chunked(...chunks))) out.push(f);
  return out;
}

describe("parseSSE", () => {
  it("reads LF and CRLF separated frames", async () => {
    const expected = [{ event: "a", data: "1" }, { event: "message", data: "2" }];
    expect(await frames("event: a\ndata: 1\n\ndata: 2\n\n")).toEqual(expected);
    expect(await frames("event: a\r\ndata: 1\r\n\r\ndata: 2\r\n\r\n")).toEqual(expected);
  });

  it("handles a CRLF separator split between network chunks", async () => {
    const expected = [{ event: "message", data: "1" }, { event: "message", data: "2" }];
    for (const [a, b] of [["data: 1\r", "\n\r\n"], ["data: 1\r\n", "\r\n"], ["data: 1\r\n\r", "\n"]]) {
      expect(await frames(a!, b!, "data: 2\r\n\r\n")).toEqual(expected);
    }
  });

  it("keeps a final frame that has no trailing blank line", async () => {
    expect(await frames("data: [DONE]\n")).toEqual([{ event: "message", data: "[DONE]" }]);
  });
});
