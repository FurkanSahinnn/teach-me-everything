import { describe, expect, it, vi } from "vitest";
import { reply, scriptedProvider } from "./test-fake-provider";

const provider = scriptedProvider([reply('{"verdict":"corr', "max_tokens")]);
vi.mock("./providers/registry", () => ({ getChatProvider: () => provider }));

const { runQuizEval } = await import("./quiz-eval");

describe("runQuizEval", () => {
  it("reports the length limit instead of a parse error", async () => {
    await expect(
      runQuizEval({
        modelId: "anthropic::claude-sonnet-4-6",
        apiKey: "k",
        question: "q",
        rubric: "r",
        userAnswer: "a",
        locale: "en",
      }),
    ).rejects.toMatchObject({ code: "truncated", message: expect.stringContaining("cut off") });
    expect(provider.requests[0]?.maxTokens).toBeGreaterThanOrEqual(4000);
  });
});
