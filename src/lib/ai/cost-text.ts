import { resolvePresetEndpoint } from "@/lib/ai/anthropic-credential";

/**
 * A cost estimate in words. 0 also comes out for a model without a price entry
 * (custom endpoint, new model), so "free" is only said when the preset needs no
 * key: a local server or a command-line subscription.
 */
export function estimatedCostText(
  usd: number,
  presetId: string | undefined,
  pick: (tr: string, en: string) => string,
): string {
  if (usd >= 0.001) return `~$${usd.toFixed(3)}`;
  if (usd > 0) return "<$0.001";
  return presetId && resolvePresetEndpoint(presetId).keyless
    ? pick("ücretsiz", "free")
    : pick("fiyatı bilinmiyor", "price unknown");
}
