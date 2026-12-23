/**
 * Whether loading or opening `url` would leave this app and contact another
 * host: `http(s)`, `ftp`, `ws(s)` and protocol-relative `//host` URLs.
 * Relative paths, `data:`, `blob:` and Tauri's asset protocol are local.
 * Rendering remote content without a click leaks to that host, and imported or
 * model-written text is untrusted.
 */
export function isRemoteUrl(url: string): boolean {
  const clean = asBrowserReads(url);
  if (!clean.startsWith("//") && !/^(?:https?|ftp|wss?):/i.test(clean)) return false;
  // On Windows the asset protocol is served as http://asset.localhost.
  return !/^https?:\/\/asset\.localhost(?::\d+)?(?:[/?#]|$)/i.test(clean);
}

/** The host a remote URL contacts, for showing the reader; "" if unreadable. */
export function remoteHost(url: string): string {
  try {
    return new URL(asBrowserReads(url), "https://invalid.invalid").host;
  } catch {
    return "";
  }
}

// URL parsers drop tabs and newlines anywhere, ignore leading blanks and read
// `\` as `/`, so `\\host` and `h\ttps://host` are remote too.
function asBrowserReads(url: string): string {
  return url.replace(/[\t\n\r]/g, "").replace(/^[\u0000-\u0020]+/, "").replace(/\\/g, "/");
}
