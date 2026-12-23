import type { ArticleAnalysisRecord } from "@/lib/article-analysis/types";
import type { ContradictionKind, CrossStage, MatrixFieldKey } from "@/lib/cross-analysis/types";

type Pair = readonly [string, string];

export const FIELD_LABELS: Record<MatrixFieldKey, Pair> = {
  paperType: ["Makale türü", "Paper type"],
  field: ["Alan", "Field"],
  subfield: ["Alt alan", "Subfield"],
  venueYear: ["Yayın yeri ve yılı", "Venue and year"],
  methodologyType: ["Yöntem", "Method"],
  dataSample: ["Veri ve örneklem", "Data and sample"],
  maturity: ["Olgunluk", "Maturity"],
  purpose: ["Amaç", "Purpose"],
  headlineFinding: ["Ana bulgu", "Main finding"],
};

export const KIND_LABELS: Record<ContradictionKind, Pair> = {
  direct: ["Doğrudan çelişki", "Direct contradiction"],
  methodological: ["Yöntem farkından", "Due to method"],
  scope: ["Kapsam farkından", "Due to scope"],
  terminological: ["Terim farkından", "Due to wording"],
};

export const PART_LABELS: Record<CrossStage, Pair> = {
  contradictions: ["çelişkiler", "contradictions"],
  synthesis: ["genel özet", "the overall summary"],
};

/** Analyses that have something to compare. */
export function comparableAnalyses(analyses: ArticleAnalysisRecord[]): ArticleAnalysisRecord[] {
  return analyses.filter((a) => a.payload && (a.status === "ready" || a.status === "draft"));
}

export function comparisonHref(workspaceId: string, comparisonId: string): string {
  return `/w/${workspaceId}/analysis?compare=${encodeURIComponent(comparisonId)}`;
}
