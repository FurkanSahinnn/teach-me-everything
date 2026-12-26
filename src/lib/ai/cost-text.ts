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

/** Expected output of one generated card or question. */
export const OUTPUT_TOKENS_PER_ITEM = 220;

/**
 * Rough token estimate: 1 token ≈ 4 chars for the source payload, +250 tokens
 * for system prompt overhead. Wrong by ±30% but enough to flag a $1 generation
 * before it runs.
 */
export function estimateInputTokens(chunks: readonly { text: string }[]): number {
  let chars = 0;
  for (const c of chunks) chars += c.text.length;
  return Math.ceil(chars / 4) + 250;
}
