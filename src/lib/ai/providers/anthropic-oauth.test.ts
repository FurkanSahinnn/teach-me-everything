import { afterEach, describe, expect, it, vi } from "vitest";
import { AnthropicOAuthChatProvider } from "./anthropic-oauth";

const tauriFetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response("", { status: 500 }));
vi.mock("@/lib/tauri/env", () => ({ isTauriEnvWithOverride: () => true }));
vi.mock("@/lib/tauri/fetch", () => ({
  tauriFetch: (url: string, init: RequestInit) => tauriFetch(url, init),
}));

afterEach(() => tauriFetch.mockClear());

describe("AnthropicOAuthChatProvider on desktop", () => {
  it("sends the tools and tool choice upstream", async () => {
    const tool = { name: "add", description: "d", input_schema: { type: "object" as const, properties: {} } };
    const handle = new AnthropicOAuthChatProvider().streamChat({
      apiKey: "t",
      model: "m",
      system: [],
      messages: [],
      tools: [tool],
      tool_choice: { type: "auto" },
    });
    for await (const _event of handle.events) void _event;
    const body = JSON.parse(String(tauriFetch.mock.calls[0]?.[1].body)) as Record<string, unknown>;
    expect(body.tools).toEqual([tool]);
    expect(body.tool_choice).toEqual({ type: "auto" });
  });

  it("answers without tools when the subscription token may not use them", async () => {
    const stream = 'data: {"type":"message_start","message":{"model":"m","usage":{}}}\n\n'
      + 'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hi"}}\n\n'
      + 'data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{}}\n\ndata: {"type":"message_stop"}\n\n';
    tauriFetch
      .mockResolvedValueOnce(new Response("{}", { status: 400 }))
      .mockResolvedValueOnce(new Response(stream, { status: 200, headers: { "content-type": "text/event-stream" } }));
    const handle = new AnthropicOAuthChatProvider().streamChat({
      apiKey: "t",
      model: "m",
      system: [],
      messages: [],
      tools: [{ name: "add", description: "d", input_schema: { type: "object" as const, properties: {} } }],
      tool_choice: { type: "auto" },
    });
    const events = [];
    for await (const event of handle.events) events.push(event);
    const retry = JSON.parse(String(tauriFetch.mock.calls[1]?.[1].body)) as Record<string, unknown>;
    expect(retry).not.toHaveProperty("tools");
    expect(retry).not.toHaveProperty("tool_choice");
    expect(events).toContainEqual({ kind: "text", delta: "hi" });
  });

  it("does not retry other failures", async () => {
    tauriFetch.mockResolvedValueOnce(new Response("{}", { status: 429 }));
    const handle = new AnthropicOAuthChatProvider().streamChat({
      apiKey: "t",
      model: "m",
      system: [],
      messages: [],
      tools: [{ name: "add", description: "d", input_schema: { type: "object" as const, properties: {} } }],
    });
    for await (const _event of handle.events) void _event;
    expect(tauriFetch).toHaveBeenCalledTimes(1);
  });
});
