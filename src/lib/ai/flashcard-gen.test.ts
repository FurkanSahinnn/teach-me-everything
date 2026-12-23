import { beforeEach, describe, expect, it, vi } from "vitest";
import { reply, scriptedProvider } from "./test-fake-provider";

let provider = scriptedProvider([]);
vi.mock("./providers/registry", () => ({ getChatProvider: () => provider }));

const { runFlashcardGen } = await import("./flashcard-gen");

const run = () =>
  runFlashcardGen({
    modelId: "anthropic::claude-sonnet-4-6",
    apiKey: "k",
    source: { title: "S", type: "pdf" },
    chunks: [],
    locale: "en",
    count: 3,
    mode: "batch",
  } as unknown as Parameters<typeof runFlashcardGen>[0]);

beforeEach(() => {
  provider = scriptedProvider([]);
});

describe("runFlashcardGen with a cut-off answer", () => {
  it("keeps the complete cards, drops the half one and flags the result", async () => {
    provider = scriptedProvider([
      reply('{"cards":[{"question":"q1","answer":"a {1}"},{"question":"q2","answer":"a', "max_tokens"),
    ]);
    const result = await run();
    expect(result.cards.map((c) => c.question)).toEqual(["q1"]);
    expect(result.truncated).toBe(true);
  });

  it("reports the length limit when no card survived", async () => {
    provider = scriptedProvider([reply("", "max_tokens")]);
    await expect(run()).rejects.toMatchObject({ code: "truncated" });
  });
});
