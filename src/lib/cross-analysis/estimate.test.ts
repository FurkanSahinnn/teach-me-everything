import { describe, expect, it } from "vitest";
import type { ArticleAnalysisPayload } from "@/lib/article-analysis/types";
import { estimateComparisonCostUsd } from "./estimate";

const payload = (claims: number) =>
  ({
    keyResults: Array.from({ length: claims }, (_, i) => ({ text: `a measured finding number ${i} `.repeat(8) })),
  }) as unknown as ArticleAnalysisPayload;

const models = { contradiction: "claude-sonnet-4-6", synthesis: "claude-sonnet-4-6" };

describe("estimateComparisonCostUsd", () => {
  it("grows with the number of claims and drops when only one part runs", () => {
    const small = estimateComparisonCostUsd([payload(2), payload(2)], ["a", "b"], models);
    const large = estimateComparisonCostUsd([payload(30), payload(30)], ["a", "b"], models);
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
    expect(estimateComparisonCostUsd([payload(30), payload(30)], ["a", "b"], models, ["synthesis"])).toBeLessThan(large);
  });

  it("is zero for a model without a known price", () => {
    expect(estimateComparisonCostUsd([payload(2), payload(2)], ["a", "b"], { contradiction: "local-x", synthesis: "local-x" })).toBe(0);
  });
});
