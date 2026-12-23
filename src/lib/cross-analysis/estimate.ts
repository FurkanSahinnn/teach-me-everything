import { computeCostUsd } from "@/lib/ai/pricing";
import type { ArticleAnalysisPayload } from "@/lib/article-analysis/types";
import { renderClaimTable } from "./refs";
import { CROSS_STAGES, type CrossAnalysisModelSnapshot, type CrossStage } from "./types";

// Same 4-chars-per-token heuristic as the other pre-flight estimates.
const CHARS_PER_TOKEN = 4;
const INSTRUCTION_TOKENS = 700;
// Typical answer size, well under the 8192 cap each stage may use.
const OUTPUT_TOKENS = 2500;

/**
 * Rough price of a comparison before it starts, ignoring prompt caching.
 * 0 means no price is known for the chosen models.
 */
export function estimateComparisonCostUsd(
  payloads: ArticleAnalysisPayload[],
  titles: string[],
  modelIds: CrossAnalysisModelSnapshot,
  stages: readonly CrossStage[] = CROSS_STAGES,
): number {
  const input_tokens =
    Math.ceil(renderClaimTable(payloads, titles).length / CHARS_PER_TOKEN) + INSTRUCTION_TOKENS;
  return stages.reduce(
    (sum, stage) =>
      sum +
      computeCostUsd(stage === "contradictions" ? modelIds.contradiction : modelIds.synthesis, {
        input_tokens,
        output_tokens: OUTPUT_TOKENS,
      }),
    0,
  );
}
