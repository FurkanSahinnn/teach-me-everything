import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  dedupeRawConcepts,
  extractConcepts,
  mergeRawEdges,
  type DedupedConcept,
} from "./concept-extraction";
import type { RawConcept, RawEdge } from "./prompts/concept-extract";
import { reply, scriptedProvider } from "./test-fake-provider";
import type { StreamEvent } from "./providers/types";

let provider = scriptedProvider([]);
vi.mock("./providers/registry", () => ({ getChatProvider: () => provider }));
const replaceGraph = vi.fn(async () => undefined);
const mergeGraph = vi.fn(async (_ws: string, concepts: unknown[], edges: unknown[]) => ({ concepts, edges }));
vi.mock("@/lib/db/concepts", () => ({
  replaceWorkspaceGraph: (...a: unknown[]) => replaceGraph(...(a as [])),
  mergeWorkspaceGraph: (...a: [string, unknown[], unknown[]]) => mergeGraph(...a),
}));
// 70 chunks make three batches.
vi.mock("@/lib/db/chunks", () => ({
  listChunksBySource: async () =>
    Array.from({ length: 70 }, (_, i) => ({ id: "ck" + i, sourceId: "s", index: i, text: "t" })),
}));

describe("dedupeRawConcepts", () => {
  it("returns an empty list for empty input", () => {
    expect(dedupeRawConcepts([])).toEqual([]);
  });

  it("collapses synonyms by normalized label and unions chunkRefs", () => {
    const raw: RawConcept[] = [
      { label: "Entropy", kind: "concept", chunkRefs: ["#0"] },
      { label: "ENTROPY!", kind: "concept", chunkRefs: ["#3"] },
      { label: "entropy", kind: "concept", chunkRefs: ["#0", "#5"] },
    ];
    const out = dedupeRawConcepts(raw);
    expect(out).toHaveLength(1);
    expect(out[0]?.label).toBe("Entropy"); // first display label wins
    expect(out[0]?.chunkRefs).toEqual(["#0", "#3", "#5"]); // dedup + order
  });

  it("upgrades generic 'concept' kind when a later record specializes it", () => {
    const raw: RawConcept[] = [
      { label: "Carnot", kind: "concept", chunkRefs: ["#0"] },
      { label: "Carnot", kind: "person", chunkRefs: ["#2"] },
    ];
    const out = dedupeRawConcepts(raw);
    expect(out[0]?.kind).toBe("person");
  });

  it("keeps the first non-empty definition wins", () => {
    const raw: RawConcept[] = [
      { label: "Heat", kind: "concept", chunkRefs: ["#0"] },
      {
        label: "heat",
        kind: "concept",
        chunkRefs: ["#1"],
        definition: "Energy in transit.",
      },
      {
        label: "Heat",
        kind: "concept",
        chunkRefs: ["#2"],
        definition: "Different definition.",
      },
    ];
    const out = dedupeRawConcepts(raw);
    expect(out[0]?.definition).toBe("Energy in transit.");
  });

  it("skips entries whose normalized label is empty", () => {
    const raw: RawConcept[] = [
      { label: "  !!!  ", kind: "concept", chunkRefs: ["#0"] },
      { label: "Real", kind: "concept", chunkRefs: ["#1"] },
    ];
    const out = dedupeRawConcepts(raw);
    expect(out).toHaveLength(1);
    expect(out[0]?.label).toBe("Real");
  });

  it("is order-preserving for distinct concepts", () => {
    const raw: RawConcept[] = [
      { label: "B", kind: "concept", chunkRefs: ["#0"] },
      { label: "A", kind: "concept", chunkRefs: ["#1"] },
      { label: "C", kind: "concept", chunkRefs: ["#2"] },
    ];
    const out = dedupeRawConcepts(raw);
    expect(out.map((c) => c.label)).toEqual(["B", "A", "C"]);
  });
});

describe("mergeRawEdges", () => {
  function concept(id: string, label: string): DedupedConcept {
    return {
      id,
      label,
      labelNorm: label.toLowerCase(),
      kind: "concept",
      chunkRefs: [],
    };
  }

  it("drops edges whose endpoint isn't in the deduped concept map", () => {
    const concepts = [concept("c1", "A"), concept("c2", "B")];
    const raw: RawEdge[] = [
      { from: "A", to: "Ghost", kind: "is-a" },
      { from: "Ghost", to: "B", kind: "related" },
      { from: "A", to: "B", kind: "is-a" },
    ];
    const out = mergeRawEdges(raw, concepts);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ fromId: "c1", toId: "c2", kind: "is-a" });
  });

  it("merges duplicate triples and unions evidence", () => {
    const concepts = [concept("c1", "A"), concept("c2", "B")];
    const raw: RawEdge[] = [
      { from: "A", to: "B", kind: "is-a", evidence: ["#0"] },
      { from: "A", to: "B", kind: "is-a", evidence: ["#1", "#0"] },
      { from: "A", to: "B", kind: "is-a", evidence: ["#3"] },
    ];
    const out = mergeRawEdges(raw, concepts);
    expect(out).toHaveLength(1);
    expect(out[0]?.evidenceChunkIds).toEqual(["#0", "#1", "#3"]);
  });

  it("keeps edges with the same endpoints but different kinds separate", () => {
    const concepts = [concept("c1", "A"), concept("c2", "B")];
    const raw: RawEdge[] = [
      { from: "A", to: "B", kind: "is-a" },
      { from: "A", to: "B", kind: "related" },
    ];
    const out = mergeRawEdges(raw, concepts);
    expect(out).toHaveLength(2);
    expect(out.map((e) => e.kind).sort()).toEqual(["is-a", "related"]);
  });

  it("drops self-loops even when endpoints resolve to the same id", () => {
    const concepts = [concept("c1", "A")];
    const raw: RawEdge[] = [{ from: "A", to: "a", kind: "related" }];
    const out = mergeRawEdges(raw, concepts);
    expect(out).toEqual([]);
  });
});

describe("extractConcepts under rate limits", () => {
  const ok = (label: string) =>
    reply(JSON.stringify({ concepts: [{ label, kind: "concept", chunkRefs: ["#0"] }], edges: [] }));
  const limited: StreamEvent[] = [{ kind: "error", status: 429, message: "rate_limited" }];
  const run = (extra: Partial<Parameters<typeof extractConcepts>[0]> = {}) =>
    extractConcepts({
      workspaceId: "ws",
      modelId: "anthropic::claude-sonnet-4-6",
      apiKey: "k",
      locale: "en",
      sources: [{ id: "s", title: "S", type: "pdf" }],
      retryDelaysMs: [0, 0],
      ...extra,
    });

  beforeEach(() => {
    replaceGraph.mockClear();
    mergeGraph.mockClear();
  });

  it("retries a 429 and finishes", async () => {
    provider = scriptedProvider([ok("A"), limited, ok("B"), ok("C")]);
    const result = await run();
    expect(result.concepts).toHaveLength(3);
    expect(result.partial).toBe(false);
    expect(replaceGraph).toHaveBeenCalled();
  });

  it("keeps finished batches and merges them without replacing the old graph", async () => {
    provider = scriptedProvider([ok("A"), limited]);
    const result = await run();
    expect(result.concepts).toHaveLength(1);
    expect(result).toMatchObject({ partial: true, completedBatches: 1, totalBatches: 3 });
    expect(replaceGraph).not.toHaveBeenCalled();
    expect(mergeGraph).toHaveBeenCalled();
  });

  it("still fails when no batch succeeded", async () => {
    provider = scriptedProvider([limited]);
    await expect(run()).rejects.toMatchObject({ code: "stream_error" });
  });

  it("treats an abort during the backoff as an abort", async () => {
    const controller = new AbortController();
    provider = scriptedProvider([ok("A"), limited]);
    const pending = run({ retryDelaysMs: [60_000], signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toMatchObject({ code: "aborted" });
    expect(mergeGraph).not.toHaveBeenCalled();
    expect(replaceGraph).not.toHaveBeenCalled();
  });
});
