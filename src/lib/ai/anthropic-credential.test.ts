import { describe, expect, it, vi } from "vitest";

// Importing the module pulls Dexie (api-keys-repo) and zustand-persist (prefs),
// neither of which the node test environment provides. presetIsKeyless itself
// touches neither.
vi.mock("@/lib/db/api-keys-repo", () => ({ getApiKey: vi.fn() }));
vi.mock("@/stores/prefs", () => ({
  usePrefs: {
    getState: () => ({
      preferredAnthropicAuth: "oauth",
      strictAnthropicAuth: false,
      customEndpoints: [
        { id: "home", baseUrl: "http://localhost:9000/v1", family: "openai-compat" },
        { id: "cloud", baseUrl: "https://llm.example.com/v1", family: "openai-compat" },
      ],
    }),
  },
}));

import { getApiKey } from "@/lib/db/api-keys-repo";
import {
  presetIsKeyless,
  resolveChatCredentialForPreset,
  resolvePresetEndpoint,
} from "./anthropic-credential";

describe("presetIsKeyless", () => {
  it("clears a provider that authenticates outside the app", () => {
    // The regression this exists for: the local CLI has no URL at all, so the
    // old `isLocalUrl(baseUrl)` check returned false and every chat entry point
    // demanded an API key that can never exist.
    expect(presetIsKeyless("claude-cli", "")).toBe(true);
  });

  it("still clears self-hosted endpoints on the user's machine", () => {
    expect(presetIsKeyless("ollama", "http://localhost:11434/v1")).toBe(true);
    expect(presetIsKeyless("lm-studio", "http://127.0.0.1:1234/v1")).toBe(true);
  });

  it("keeps demanding a key for cloud providers", () => {
    expect(presetIsKeyless("anthropic", "https://api.anthropic.com")).toBe(false);
    expect(presetIsKeyless("openai", "https://api.openai.com/v1")).toBe(false);
  });

  it("treats an unknown preset with no URL as needing a key", () => {
    // Fail closed: an empty baseUrl is only safe to wave through when the
    // preset explicitly declares external auth.
    expect(presetIsKeyless("custom:whatever", "")).toBe(false);
  });
});

describe("resolveChatCredentialForPreset for keyless providers", () => {
  it.each(["ollama", "lm-studio", "llama-cpp", "custom:home"] as const)(
    "resolves %s without a stored key",
    async (id) => {
      vi.mocked(getApiKey).mockResolvedValue(null);
      expect(await resolveChatCredentialForPreset(id)).toEqual({ apiKey: "" });
    },
  );

  it("still sends a stored key to a local server that wants one", async () => {
    vi.mocked(getApiKey).mockResolvedValue("secret");
    expect(await resolveChatCredentialForPreset("custom:home")).toEqual({ apiKey: "secret" });
  });

  it("returns null for a cloud preset or cloud custom endpoint without a key", async () => {
    vi.mocked(getApiKey).mockResolvedValue(null);
    expect(await resolveChatCredentialForPreset("openai")).toBeNull();
    expect(await resolveChatCredentialForPreset("custom:cloud")).toBeNull();
  });
});

describe("resolvePresetEndpoint", () => {
  it("accepts both the prefixed and the stored custom endpoint id", () => {
    const expected = { baseUrl: "http://localhost:9000/v1", keyless: true };
    expect(resolvePresetEndpoint("custom:home")).toEqual(expected);
    expect(resolvePresetEndpoint("home")).toEqual(expected);
  });

  it("covers built-in presets and unknown ids", () => {
    expect(resolvePresetEndpoint("openai")).toEqual({ baseUrl: "https://api.openai.com/v1", keyless: false });
    expect(resolvePresetEndpoint("claude-cli")).toEqual({ baseUrl: "", keyless: true });
    expect(resolvePresetEndpoint("custom:gone")).toEqual({ baseUrl: "", keyless: false });
  });
});
