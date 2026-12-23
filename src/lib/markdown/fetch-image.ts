import { smartFetch } from "@/lib/tauri/fetch";

/**
 * Fetches an image the reader asked for and returns it as a `blob:` URL. The
 * page policy forbids remote images outright, so `<img src="https://…">` would
 * stay blank even after a click.
 */
export async function fetchImageUrl(src: string): Promise<string> {
  // Protocol-relative URLs have no meaning on the app's own `tauri:` origin.
  const res = await smartFetch(new URL(src, "https://invalid.invalid").href, { credentials: "omit" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get("content-type") ?? "";
  if (!type.startsWith("image/")) throw new Error(`Not an image: ${type}`);
  // plugin-http sets the headers on the response afterwards, so `res.blob()`
  // would come back without a type.
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
}
