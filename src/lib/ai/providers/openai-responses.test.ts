import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIResponsesChatProvider } from "./openai-responses";
import type { StreamEvent } from "./types";

async function run(sse: string): Promise<StreamEvent[]> {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(sse, { headers: { "content-type": "text/event-stream" } })),
  );
  const handle = new OpenAIResponsesChatProvider().streamChat({
    apiKey: "k",
    model: "gpt-5",
    system: [],
    messages: [{ role: "user", content: "q" }],
  });
  const out: StreamEvent[] = [];
  for await (const e of handle.events) if (e.kind !== "raw") out.push(e);
  return out;
}

const frame = (event: string, data: unknown): string =>
  `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const text = frame("response.output_text.delta", { delta: "half" });

afterEach(() => vi.unstubAllGlobals());

describe("OpenAIResponsesChatProvider stream endings", () => {
  it("parses a CRLF stream", async () => {
    const events = await run((text + frame("response.completed", {})).replace(/\n/g, "\r\n"));
    expect(events).toContainEqual({ kind: "text", delta: "half" });
    expect(events.at(-1)).toEqual({ kind: "stop" });
  });

  it("reports a stream that ends without an end event", async () => {
    const events = await run(text);
    expect(events).toContainEqual({ kind: "text", delta: "half" });
    expect(events.at(-1)).toMatchObject({ kind: "error", message: expect.stringMatching(/^incomplete_stream:/) });
  });

  it("reports response.incomplete as a truncated turn with its usage", async () => {
    const events = await run(
      text +
        frame("response.incomplete", {
          response: {
            incomplete_details: { reason: "max_output_tokens" },
            usage: { input_tokens: 5, output_tokens: 9 },
          },
        }),
    );
    expect(events.at(-2)).toEqual({
      kind: "delta",
      stopReason: "max_tokens",
      usage: { input_tokens: 5, output_tokens: 9 },
    });
    expect(events.at(-1)).toEqual({ kind: "stop" });
  });

  it("reports response.failed with the upstream reason", async () => {
    const events = await run(
      text + frame("response.failed", { response: { error: { message: "server exploded" } } }),
    );
    expect(events.at(-1)).toMatchObject({ kind: "error", message: "server exploded" });
  });
});
