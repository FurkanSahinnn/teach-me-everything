import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CrossAnalysisError, type RunCrossAnalysisArgs } from "@/lib/ai/cross-analysis";
import { useCrossAnalysisRunner } from "./cross-analysis-runner";

const run = vi.hoisted(() => vi.fn());
const rows = vi.hoisted(() => new Map<string, Record<string, unknown>>());

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/cross-analysis", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/cross-analysis")>()),
  runCrossAnalysis: run,
}));
vi.mock("@/lib/db/cross-analyses", () => {
  const patch = async (id: string, next: Record<string, unknown>) => {
    rows.set(id, { ...rows.get(id), ...next });
  };
  return {
    createCrossAnalysis: async (input: Record<string, unknown>) => {
      const row = { id: "xan1", status: "generating", usage: { inputTokens: 0, outputTokens: 0 }, ...input };
      rows.set("xan1", row);
      return row;
    },
    updateCrossAnalysis: patch,
    setCrossAnalysisStatus: (id: string, status: string, extra: Record<string, unknown>) =>
      patch(id, { status, ...extra }),
    deleteCrossAnalysis: async (id: string) => {
      rows.delete(id);
    },
  };
});

const usage = { inputTokens: 5, outputTokens: 1, costUsd: 0.5 };
const draft = { payload: { missing: ["synthesis"] }, papers: [], usage };
const input = { workspaceId: "w", analysisIds: ["a", "b"], papers: [], title: "A ↔ B", targetLang: "en" as const };

beforeEach(() => {
  rows.clear();
  run.mockReset();
});
afterEach(cleanup);

// Saves a checkpoint, then waits until the caller cancels.
const untilAborted = async (args: RunCrossAnalysisArgs) => {
  await args.onDraft?.(draft as never);
  await new Promise((resolve) => args.signal?.addEventListener("abort", resolve));
  throw new CrossAnalysisError("aborted", "aborted");
};

describe("useCrossAnalysisRunner", () => {
  it("saves a finished comparison", async () => {
    run.mockResolvedValue({ ...draft, payload: { synthesis: "S" }, status: "ready" });
    const { result } = renderHook(() => useCrossAnalysisRunner());
    await act(() => result.current.start(input));
    expect(result.current.state).toMatchObject({ phase: "done", comparisonId: "xan1" });
    expect(rows.get("xan1")).toMatchObject({ status: "ready", payload: { synthesis: "S" }, usage });
  });

  it("keeps the saved part as a draft when the screen is left during a run", async () => {
    run.mockImplementation(untilAborted);
    const { result, unmount } = renderHook(() => useCrossAnalysisRunner());
    act(() => void result.current.start(input));
    await waitFor(() => expect(rows.get("xan1")).toMatchObject({ payload: draft.payload }));
    unmount();
    await waitFor(() => expect(rows.get("xan1")).toMatchObject({ status: "draft", payload: draft.payload }));
  });

  it("leaves no empty row behind when the run cannot start", async () => {
    run.mockRejectedValue(new CrossAnalysisError("no_credential", "no key"));
    const { result } = renderHook(() => useCrossAnalysisRunner());
    await act(() => result.current.start(input));
    expect(result.current.state.phase).toBe("error");
    expect(result.current.state.error).toContain("API key");
    expect(rows.size).toBe(0);
  });

  it("retries a draft on the same row and adds up the cost", async () => {
    const record = {
      id: "old", workspaceId: "w", analysisIds: ["a", "b"], targetLang: "en", status: "draft",
      payload: { missing: ["synthesis"] }, usage, modelSnapshot: { contradiction: "c", synthesis: "s" },
    };
    rows.set("old", record);
    run.mockResolvedValue({ payload: { synthesis: "S" }, papers: [], usage, status: "ready" });
    const { result } = renderHook(() => useCrossAnalysisRunner());
    await act(() => result.current.retry(record as never));
    expect(run.mock.calls[0]?.[0]).toMatchObject({ resume: record.payload, analysisIds: ["a", "b"] });
    expect(rows.get("old")).toMatchObject({ status: "ready", usage: { inputTokens: 10, costUsd: 1 } });
  });

  it("restores the draft when a retry cannot start", async () => {
    const record = {
      id: "old", workspaceId: "w", analysisIds: ["a", "b"], targetLang: "en", status: "draft",
      fallbackReason: "synthesis (boom)", payload: { missing: ["synthesis"] }, usage,
      modelSnapshot: { contradiction: "c", synthesis: "s" },
    };
    rows.set("old", record);
    run.mockRejectedValue(new CrossAnalysisError("missing_payload", "gone"));
    const { result } = renderHook(() => useCrossAnalysisRunner());
    await act(() => result.current.retry(record as never));
    expect(rows.get("old")).toMatchObject({ status: "draft", fallbackReason: "synthesis (boom)", payload: record.payload });
  });
});
