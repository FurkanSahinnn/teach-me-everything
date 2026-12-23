import { afterEach, describe, expect, it, vi } from "vitest";
import { consumeGeminiStream, GeminiChatProvider } from "./gemini";
import { PROVIDER_PRESETS } from "./presets";
import type { StreamEvent } from "./types";

function makeBody(...frames: string[]): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  return new ReadableStream({
    start(ctrl) {
      for (const f of frames) ctrl.enqueue(enc.encode(`data: ${f}\n\n`));
      ctrl.close();
    },
  });
}

async function collect(
  stream: AsyncIterable<StreamEvent>,
): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const ev of stream) out.push(ev);
  return out;
}

describe("consumeGeminiStream", () => {
  it("emits start and text deltas for plain text frames", async () => {
    const body = makeBody(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: "hello" }] } }],
      }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal, {
        fallbackModel: "gemini-2.5-flash",
      }),
    );
    const start = events.find((e) => e.kind === "start");
    expect(start).toBeDefined();
    const text = events
      .filter((e) => e.kind === "text")
      .map((e) => (e as { delta: string }).delta)
      .join("");
    expect(text).toBe("hello");
  });

  it("translates functionCall part into tool_start/tool_input_delta/tool_stop", async () => {
    const body = makeBody(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [{ functionCall: { name: "add", args: { q: "hi" } } }],
            },
          },
        ],
      }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal),
    );
    const toolStart = events.find((e) => e.kind === "tool_start") as
      | { kind: "tool_start"; id: string; name: string; index: number }
      | undefined;
    expect(toolStart?.name).toBe("add");
    expect(toolStart?.id).toMatch(/^gemini-/);
    const partial = events.find((e) => e.kind === "tool_input_delta") as
      | { kind: "tool_input_delta"; partial: string }
      | undefined;
    expect(partial?.partial).toBe('{"q":"hi"}');
    expect(events.find((e) => e.kind === "tool_stop")).toBeDefined();
  });

  it("exposes preset id and capabilities on GeminiChatProvider", () => {
    const preset = PROVIDER_PRESETS["google-gemini"]!;
    const provider = new GeminiChatProvider({ preset });
    expect(provider.id).toBe("google-gemini");
    expect(provider.capabilities).toEqual(preset.capabilities);
  });

  it("consumes only the first candidate when multiple are present", async () => {
    const body = makeBody(
      JSON.stringify({
        candidates: [
          { content: { parts: [{ text: "first" }] } },
          { content: { parts: [{ text: "second" }] } },
        ],
      }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal),
    );
    const text = events
      .filter((e) => e.kind === "text")
      .map((e) => (e as { delta: string }).delta)
      .join("");
    expect(text).toBe("first");
    expect(text).not.toContain("second");
  });

  it("ignores safetyRatings field and continues normal flow", async () => {
    const body = makeBody(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }],
        safetyRatings: [{ category: "HARM_CATEGORY_HARASSMENT", probability: "LOW" }],
      }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal),
    );
    expect(events.some((e) => e.kind === "error")).toBe(false);
    expect(events.some((e) => e.kind === "text")).toBe(true);
    expect(events.some((e) => e.kind === "stop")).toBe(true);
  });

  it("normalizes finishReason values", async () => {
    const cases: Array<[string | undefined, string | null]> = [
      ["STOP", "end_turn"],
      ["MAX_TOKENS", "max_tokens"],
      ["TOOL_USE", "tool_use"],
      ["SAFETY", "content_filter"],
      ["RECITATION", "content_filter"],
      [undefined, null],
    ];
    for (const [input, expected] of cases) {
      const candidate: Record<string, unknown> = {
        content: { parts: [{ text: "x" }] },
      };
      if (input !== undefined) candidate.finishReason = input;
      const body = makeBody(JSON.stringify({ candidates: [candidate] }));
      const events = await collect(
        consumeGeminiStream(body, new AbortController().signal),
      );
      const delta = events.find((e) => e.kind === "delta") as
        | { kind: "delta"; stopReason: string | null }
        | undefined;
      expect(delta?.stopReason).toBe(expected);
    }
  });

  it("emits error and returns when promptFeedback.blockReason is set", async () => {
    const body = makeBody(
      JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal),
    );
    const err = events.find((e) => e.kind === "error") as
      | { kind: "error"; status: number; message: string }
      | undefined;
    expect(err?.status).toBe(400);
    expect(err?.message).toBe("safety_block: SAFETY");
    expect(events.some((e) => e.kind === "stop")).toBe(false);
  });

  it("propagates usageMetadata into the final delta event", async () => {
    const body = makeBody(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: "hi" }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
      }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal),
    );
    const delta = events.find((e) => e.kind === "delta") as
      | { kind: "delta"; usage: { input_tokens?: number; output_tokens?: number } }
      | undefined;
    expect(delta?.usage.input_tokens).toBe(10);
    expect(delta?.usage.output_tokens).toBe(20);
  });

  it("yields start exactly once across multiple frames", async () => {
    const body = makeBody(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "a" }] } }] }),
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "b" }] } }] }),
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "c" }] } }] }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal),
    );
    const startCount = events.filter((e) => e.kind === "start").length;
    expect(startCount).toBe(1);
  });

  it("emits a final delta and stop event when the body closes", async () => {
    const body = makeBody(
      JSON.stringify({
        candidates: [
          { content: { parts: [{ text: "done" }] }, finishReason: "STOP" },
        ],
      }),
    );
    const events = await collect(
      consumeGeminiStream(body, new AbortController().signal),
    );
    const delta = events.find((e) => e.kind === "delta") as
      | { kind: "delta"; stopReason: string | null }
      | undefined;
    expect(delta?.stopReason).toBe("end_turn");
    expect(events[events.length - 1]?.kind).toBe("stop");
  });
});

describe("consumeGeminiStream truncation and CRLF", () => {
  it("reports an incomplete stream but keeps the text", async () => {
    const body = makeBody(JSON.stringify({ candidates: [{ content: { parts: [{ text: "half" }] } }] }));
    const events = await collect(consumeGeminiStream(body, new AbortController().signal));
    expect(events).toContainEqual({ kind: "text", delta: "half" });
    expect(events.at(-1)).toMatchObject({ kind: "error", message: expect.stringMatching(/^incomplete_stream:/) });
    expect(events.some((e) => e.kind === "stop")).toBe(false);
  });

  it("parses a CRLF stream", async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(enc.encode('data: {"candidates":[{"content":{"parts":[{"text":"ok"}]},"finishReason":"STOP"}]}\r\n\r\n'));
        ctrl.close();
      },
    });
    const events = await collect(consumeGeminiStream(body, new AbortController().signal));
    expect(events).toContainEqual({ kind: "text", delta: "ok" });
  });
});

describe("GeminiChatProvider custom endpoints", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("calls the endpoint's own URL with its key", async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("", { headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiChatProvider({
      preset: { ...PROVIDER_PRESETS["google-gemini"]!, id: "custom:g", baseUrl: "http://localhost:9100/v1beta", auth: { kind: "bearer" } },
    });
    await collect(provider.streamChat({ apiKey: "k", model: "m", system: [], messages: [] }).events);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("http://localhost:9100/v1beta/models/m:streamGenerateContent?alt=sse");
    expect(fetchMock.mock.calls[0]?.[1].headers).toMatchObject({ authorization: "Bearer k" });
  });
});

describe("Gemini thinking models", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("counts thinking tokens as output", async () => {
    const body = makeBody(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: "x" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, thoughtsTokenCount: 10 },
      }),
    );
    const events = await collect(consumeGeminiStream(body, new AbortController().signal));
    expect(events.find((e) => e.kind === "delta")).toMatchObject({ usage: { input_tokens: 3, output_tokens: 14 } });
  });

  it("returns a tool call's thoughtSignature on the follow-up request", async () => {
    const call = {
      candidates: [{ content: { parts: [{ functionCall: { name: "add", args: {} }, thoughtSignature: "sig-1" }] }, finishReason: "STOP" }],
    };
    const events = await collect(consumeGeminiStream(makeBody(JSON.stringify(call)), new AbortController().signal));
    const started = events.find((e) => e.kind === "tool_start") as { id: string };
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("", { headers: { "content-type": "text/event-stream" } }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new GeminiChatProvider({ preset: PROVIDER_PRESETS["google-gemini"]! });
    await collect(provider.streamChat({
      apiKey: "k",
      model: "m",
      system: [],
      messages: [{ role: "assistant", content: [{ type: "tool_use", id: started.id, name: "add", input: {} }] }],
    }).events);
    const sent = JSON.parse(String(fetchMock.mock.calls[0]?.[1].body)) as { contents: Array<{ parts: unknown[] }> };
    expect(sent.contents[0]?.parts[0]).toEqual({ functionCall: { name: "add", args: {} }, thoughtSignature: "sig-1" });
  });
});
