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

describe("runFlashcardGen with fill-in-the-blank cards", () => {
  const runCloze = () =>
    runFlashcardGen({
      modelId: "anthropic::claude-sonnet-4-6", apiKey: "k", source: { title: "S", type: "pdf" },
      chunks: [], locale: "en", count: 3, mode: "batch", cardType: "cloze",
    } as unknown as Parameters<typeof runFlashcardGen>[0]);

  it("returns the marked sentences and how many were dropped", async () => {
    provider = scriptedProvider([
      reply('{"cards":[{"text":"A {{c1::b}} c"},{"text":"A {{c1::d}} c"},{"text":"nothing hidden"}]}', "end_turn"),
    ]);
    const result = await runCloze();
    expect(result.cards.map((c) => c.cloze)).toEqual(["A {{c1::b}} c", "A {{c1::d}} c"]);
    expect(result.dropped).toBe(1);
  });

  it("says so when no sentence was usable", async () => {
    provider = scriptedProvider([reply('{"cards":[{"text":"nothing hidden"}]}', "end_turn")]);
    await expect(runCloze()).rejects.toMatchObject({ code: "invalid_cards" });
  });
});
