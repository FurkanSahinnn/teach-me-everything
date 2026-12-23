// Provider and network errors often quote the request back, including the key.
// Anything shown to the user passes through here first.
const PATTERNS: readonly [RegExp, string][] = [
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 •••"],
  [/([?&](?:key|api[_-]?key|access_token|token)=)[^&\s"']+/gi, "$1•••"],
  [/((?:x-api-key|x-goog-api-key|api[_-]?key)["']?\s*[:=]\s*["']?)[A-Za-z0-9._-]{8,}/gi, "$1•••"],
  [/\b(?:sk|pplx|xai|tvly|csk|jina|pa)-[A-Za-z0-9_-]{8,}/g, "•••"],
  [/\b(?:gsk|hf|fc)[_-][A-Za-z0-9]{8,}/g, "•••"],
  [/\bAIza[A-Za-z0-9_-]{20,}/g, "•••"],
];

/** `knownKey` covers providers whose keys have no recognisable shape. */
export function redactSecrets(text: string, knownKey?: string): string {
  const known = knownKey?.trim();
  return PATTERNS.reduce(
    (out, [pattern, replacement]) => out.replace(pattern, replacement),
    known ? text.replaceAll(known, "•••") : text,
  );
}
