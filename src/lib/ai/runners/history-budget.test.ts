import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/lib/ai/providers/types";
import { trimHistory } from "./history-budget";

const turns: ChatMessage[] = [
  { role: "user", content: "a".repeat(3000) },
  { role: "assistant", content: "b".repeat(3000) },
  { role: "user", content: "short" },
  { role: "assistant", content: "reply" },
];
const request = { modelId: "unknown-model", system: [], current: "q", maxOutputTokens: 4096 };

describe("trimHistory", () => {
  it("keeps everything that fits", () => {
    expect(trimHistory(turns, request)).toEqual(turns);
  });

  it("drops the oldest turn whole, never only its question", () => {
    const system = [{ type: "text" as const, text: "s".repeat(72_000) }];
    expect(trimHistory(turns, { ...request, system })).toEqual(turns.slice(2));
  });

  it("assumes a modest window for a local endpoint's unnamed model", () => {
    const system = [{ type: "text" as const, text: "s".repeat(72_000) }];
    expect(trimHistory(turns, { ...request, modelId: "local-model", system })).toEqual(turns.slice(2));
  });

  it("does not give a local model the cloud window of its family", () => {
    const system = [{ type: "text" as const, text: "s".repeat(72_000) }];
    const local = { ...request, modelId: "qwen2.5:14b", system };
    expect(trimHistory(turns, local)).toEqual(turns);
    expect(trimHistory(turns, { ...local, selfHosted: true })).toEqual(turns.slice(2));
  });

  it("sends no history when the prompt alone fills the window", () => {
    const system = [{ type: "text" as const, text: "s".repeat(200_000) }];
    expect(trimHistory(turns, { ...request, system })).toEqual([]);
  });
});
