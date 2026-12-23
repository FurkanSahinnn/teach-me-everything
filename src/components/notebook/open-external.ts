import { isTauriEnvWithOverride } from "@/lib/tauri/env";

/** Opens a web page in the user's browser; `window.open` does nothing on desktop. */
export async function openExternal(url: string): Promise<void> {
  // Search results are untrusted: never hand another scheme to the OS.
  if (!/^https?:\/\//i.test(url)) throw new Error("Only web addresses can be opened.");
  if (isTauriEnvWithOverride()) {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
