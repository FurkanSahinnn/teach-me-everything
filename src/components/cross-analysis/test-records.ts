import type { ArticleAnalysisRecord } from "@/lib/article-analysis/types";
import type { CrossAnalysisRecord } from "@/lib/cross-analysis/types";

// Records shared by the comparison component tests.
export function analysisRecord(id: string, title: string): ArticleAnalysisRecord {
  return {
    id, workspaceId: "ws", sourceId: `src-${id}`, title, targetLang: "en", status: "ready",
    modelSnapshot: { extract: "m", synthesize: "m", critique: "m" },
    usage: { inputTokens: 0, outputTokens: 0 }, createdAt: 1, updatedAt: 1,
    payload: { keyResults: [{ text: `finding of ${title}` }] } as never,
  };
}

const papers = [
  { analysisId: "a", sourceId: "src-a", title: "Alpha paper" },
  { analysisId: "b", sourceId: "src-b", title: "Beta paper" },
];

export function comparisonRecord(patch: Partial<CrossAnalysisRecord> = {}): CrossAnalysisRecord {
  return {
    id: "xan1", workspaceId: "ws", title: "Alpha ↔ Beta", targetLang: "en", status: "ready",
    analysisIds: ["a", "b"], papers,
    modelSnapshot: { contradiction: "m", synthesis: "m" },
    usage: { inputTokens: 1, outputTokens: 1, costUsd: 0.012 }, createdAt: 1, updatedAt: 1,
    payload: {
      matrix: {
        papers,
        rows: [
          { key: "methodologyType", values: ["Survey", "Experiment"], uniform: false },
          { key: "field", values: ["Physics", "Physics"], uniform: true },
        ],
      },
      contradictions: [{
        kind: "direct", explanation: "They report opposite effects.", grounded: true,
        a: { paperIndex: 0, ref: "p0.kr0", text: "It rises.", citation: { quote: "it rises", chunkId: "c1", verification: "exact" } },
        b: { paperIndex: 1, ref: "p1.kr0", text: "It falls.", citation: { quote: "it falls", chunkId: "c2", verification: "fuzzy" } },
      }],
      consensus: ["Both study the effect."],
      divergences: ["They use different scales."],
      readingOrder: [{ analysisId: "b", why: "Sets the basics." }, { analysisId: "a", why: "Builds on it." }],
      synthesis: "Together they leave the cause open.",
    },
    ...patch,
  };
}
