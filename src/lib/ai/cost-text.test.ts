import { describe, expect, it, vi } from "vitest";
import { estimatedCostText } from "./cost-text";

vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolvePresetEndpoint: (presetId: string) => ({ baseUrl: "", keyless: presetId === "ollama" }),
}));

const en = (_tr: string, english: string) => english;

describe("estimatedCostText", () => {
  it.each([
    [0.0123, "openai", "~$0.012"],
    [0.0001, "openai", "<$0.001"],
    [0, "ollama", "free"],
    [0, "openai", "price unknown"],
    [0, undefined, "price unknown"],
  ])("%s with %s reads %s", (usd, presetId, text) => {
    expect(estimatedCostText(usd, presetId, en)).toBe(text);
  });
});
