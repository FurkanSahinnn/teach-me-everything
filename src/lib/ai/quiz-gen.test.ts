import { beforeEach, describe, expect, it, vi } from "vitest";
import { reply, scriptedProvider } from "./test-fake-provider";

let provider = scriptedProvider([]);
vi.mock("./providers/registry", () => ({ getChatProvider: () => provider }));

const { runQuizGen } = await import("./quiz-gen");

const item = (q: string) =>
  JSON.stringify({ kind: "mcq", q, choices: ["a", "b", "c", "d"], correctIndex: 0 });
const run = () =>
  runQuizGen({
    modelId: "anthropic::claude-sonnet-4-6",
    apiKey: "k",
    source: { title: "S", type: "pdf" },
    chunks: [],
    locale: "tr",
    count: 3,
  } as unknown as Parameters<typeof runQuizGen>[0]);

beforeEach(() => {
  provider = scriptedProvider([]);
});

describe("runQuizGen with a cut-off answer", () => {
  it("keeps the complete items, drops the half one and flags the result", async () => {
    provider = scriptedProvider([
      reply(`{"items":[${item("one")},${item("two")},{"kind":"mcq","q":"thr`, "max_tokens"),
    ]);
    const result = await run();
    expect(result.items.map((i) => i.q)).toEqual(["one", "two"]);
    expect(result.truncated).toBe(true);
  });

  it("reports the length limit when no item survived", async () => {
    provider = scriptedProvider([reply('{"items":[{"kind":"mcq","q":"on', "max_tokens")]);
    await expect(run()).rejects.toMatchObject({
      code: "truncated",
      message: expect.stringContaining("yarıda kesildi"),
    });
  });

  it("leaves room for reasoning tokens", async () => {
    provider = scriptedProvider([reply(`{"items":[${item("one")}]}`)]);
    const result = await run();
    expect(result.truncated).toBeUndefined();
    expect(provider.requests[0]?.maxTokens).toBeGreaterThanOrEqual(4000);
  });
});
