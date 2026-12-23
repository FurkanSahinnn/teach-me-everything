// Shared handling for model output limits. Reasoning models spend part of
// `maxTokens` on thinking, so small caps come back empty or cut off.

/** Floor for short structured answers. A cap costs nothing unless it is used. */
export const MIN_OUTPUT_TOKENS = 4_000;
/** For long single-document answers. Kept at 8192: some providers reject more. */
export const LONG_OUTPUT_TOKENS = 8_192;

/** True when the provider stopped because it hit the output limit. */
export function isOutputTruncated(stopReason: string | null | undefined): boolean {
  // Adapters normalise to "max_tokens"; the others are the raw upstream values.
  return stopReason === "max_tokens" || stopReason === "length" || stopReason === "MAX_TOKENS";
}

export function truncatedOutputMessage(locale: "tr" | "en"): string {
  return locale === "tr"
    ? "Model yanıtı yarıda kesildi (çıktı sınırına ulaşıldı). Daha az içerik iste ya da başka bir model seç."
    : "The model's answer was cut off (output limit reached). Ask for less or pick another model.";
}
