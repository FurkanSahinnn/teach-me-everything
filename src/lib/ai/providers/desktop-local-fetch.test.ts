import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ProviderPreset } from "./types";
import { OpenAICompatEmbedProvider } from "./embed-openai-compat";
import { GeminiChatProvider } from "./gemini";
import { OpenAICompatChatProvider } from "./openai-compat";

// The desktop CSP cannot list LAN addresses, so a request made with the
// webview's own fetch to 192.168.x.x is blocked there.
const tauriFetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response("", { status: 400 }));
const webviewFetch = vi.fn(async () => new Response("", { status: 400 }));
vi.mock("@/lib/tauri/env", () => ({ isTauriEnv: () => true, isTauriEnvWithOverride: () => true }));
vi.mock("@/lib/tauri/fetch", () => ({
  tauriFetch: (url: string) => tauriFetch(url),
  smartFetch: (url: string) => tauriFetch(url),
}));

const preset = (family: ProviderPreset["family"]): ProviderPreset => ({
  id: "custom:lan",
  docsUrl: "",
  label: "LAN",
  family,
  kind: "chat",
  baseUrl: "http://192.168.1.20:8080/v1",
  auth: { kind: "bearer" },
  capabilities: { cacheControl: false, toolUse: "none", streaming: true, vision: false },
  defaultModels: { chat: "m" },
});
const request = { apiKey: "", model: "m", system: [], messages: [{ role: "user" as const, content: "hi" }] };

beforeEach(() => {
  tauriFetch.mockClear();
  webviewFetch.mockClear();
  vi.stubGlobal("fetch", webviewFetch);
});

describe("LAN endpoints on desktop", () => {
  it.each([
    ["chat", () => new OpenAICompatChatProvider({ preset: preset("openai-compat") }).streamChat(request)],
    ["gemini chat", () => new GeminiChatProvider({ preset: preset("gemini") }).streamChat(request)],
  ])("%s goes through the HTTP plugin", async (_name, start) => {
    for await (const _event of start().events) void _event;
    expect(tauriFetch.mock.calls[0]?.[0]).toContain("http://192.168.1.20:8080/v1");
    expect(webviewFetch).not.toHaveBeenCalled();
  });

  it("embedding goes through the HTTP plugin", async () => {
    vi.useFakeTimers();
    const run = new OpenAICompatEmbedProvider({ providerId: "ollama", baseUrl: "http://192.168.1.20:11434/v1", isLocal: true })
      .embed({ apiKey: "", model: "nomic-embed-text", inputs: ["x"] })
      .catch(() => undefined);
    await vi.runAllTimersAsync();
    await run;
    vi.useRealTimers();
    expect(tauriFetch).toHaveBeenCalled();
    expect(webviewFetch).not.toHaveBeenCalled();
  });
});
