import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ArticleAnalysisPayload } from "@/lib/article-analysis/types";
import { runCrossAnalysis, type RunCrossAnalysisArgs } from "./cross-analysis";

const callStage = vi.hoisted(() => vi.fn());

vi.mock("@/lib/ai/stage-runner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/stage-runner")>()),
  callStage,
  resolveModelBindings: async () => ({
    critique: { presetId: "anthropic", modelId: "critic", apiKey: "k" },
    synthesize: { presetId: "anthropic", modelId: "writer", apiKey: "k" },
  }),
}));

const payload = (text: string) =>
  ({
    ataGlance: { paperType: "Empirical", field: "Physics" },
    keyResults: [{ text, citations: [{ quote: "q", chunkId: "c1" }] }],
  }) as unknown as ArticleAnalysisPayload;

vi.mock("@/lib/db/article-analyses", () => ({
  getAnalysis: async (id: string) => ({ id, sourceId: `src-${id}`, title: id, payload: payload(`claim ${id}`) }),
}));

const contradictions = {
  value: { contradictions: [{ aRef: "p0.kr0", bRef: "p1.kr0", kind: "direct", explanation: "why" }] },
  usage: { input_tokens: 10, output_tokens: 1 },
  model: "critic",
};
const synthesis = {
  value: { consensus: ["c"], divergences: [], readingOrder: [], synthesis: "S" },
  usage: { input_tokens: 20, output_tokens: 2 },
  model: "writer",
};
const isSynthesis = (model: { modelId: string }) => model.modelId === "writer";

const args: RunCrossAnalysisArgs = {
  workspaceId: "w",
  analysisIds: ["a", "b"],
  targetLang: "en",
  models: { critique: "x", synthesize: "y" },
};

beforeEach(() => {
  callStage.mockReset();
  callStage.mockImplementation(async (model: { modelId: string }) => (isSynthesis(model) ? synthesis : contradictions));
});

describe("runCrossAnalysis", () => {
  it("names the part a failed stage left out", async () => {
    callStage.mockImplementation(async (model: { modelId: string }) => {
      if (isSynthesis(model)) throw new Error("boom");
      return contradictions;
    });
    const result = await runCrossAnalysis(args);
    expect(result.status).toBe("draft");
    expect(result.payload.missing).toEqual(["synthesis"]);
    expect(result.payload.contradictions).toHaveLength(1);
  });

  it("does not report a clean result when every contradiction of the model was unusable", async () => {
    const invented = { ...contradictions, value: { contradictions: [{ aRef: "p0.kr9", bRef: "p1.kr9", kind: "direct", explanation: "x" }] } };
    callStage.mockImplementation(async (model: { modelId: string }) => (isSynthesis(model) ? synthesis : invented));
    const result = await runCrossAnalysis(args);
    expect(result.status).toBe("draft");
    expect(result.payload.missing).toEqual(["contradictions"]);
    // The call was paid for, so it still counts.
    expect(result.usage.inputTokens).toBe(30);
  });

  it("leaves no missing marker on a complete result", async () => {
    const result = await runCrossAnalysis(args);
    expect(result.status).toBe("ready");
    expect(result.payload.missing).toBeUndefined();
  });

  it("hands over the table first and then each finished part, so paid work can be saved", async () => {
    const drafts: { missing: unknown; input: number }[] = [];
    const parts: string[] = [];
    await runCrossAnalysis({
      ...args,
      onDraft: (draft) => {
        drafts.push({ missing: draft.payload.missing, input: draft.usage.inputTokens });
      },
      onStage: (ev) => {
        if (ev.stage === "part") parts.push(`${ev.part}:${ev.ok}`);
      },
    });
    expect(drafts).toEqual([
      { missing: ["contradictions", "synthesis"], input: 0 },
      { missing: ["synthesis"], input: 10 },
      { missing: undefined, input: 30 },
    ]);
    expect(parts).toEqual(["contradictions:true", "synthesis:true"]);
  });

  it("keeps the finished part when the run is cancelled during the other one", async () => {
    const controller = new AbortController();
    callStage.mockImplementation(async (model: { modelId: string }) => {
      if (!isSynthesis(model)) return contradictions;
      await new Promise((resolve) => setTimeout(resolve, 5));
      controller.abort();
      throw new Error("socket closed");
    });
    let saved: unknown;
    await expect(
      runCrossAnalysis({ ...args, signal: controller.signal, onDraft: (d) => { saved = d.payload; } }),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(saved).toMatchObject({ missing: ["synthesis"], contradictions: [{ explanation: "why" }] });
  });

  it("runs only the missing part when resuming a draft", async () => {
    callStage.mockImplementationOnce(async () => contradictions).mockImplementationOnce(async () => {
      throw new Error("boom");
    });
    const first = await runCrossAnalysis(args);
    callStage.mockClear();
    const second = await runCrossAnalysis({ ...args, resume: first.payload });
    expect(callStage).toHaveBeenCalledTimes(1);
    expect(second.status).toBe("ready");
    expect(second.payload.contradictions).toEqual(first.payload.contradictions);
    expect(second.payload.synthesis).toBe("S");
    expect(second.payload.missing).toBeUndefined();
    expect(second.usage.inputTokens).toBe(20);
  });
});
