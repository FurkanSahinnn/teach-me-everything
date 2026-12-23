import { downloadBlob } from "@/lib/storage/file-handle";
import { isTauriEnvWithOverride } from "@/lib/tauri/env";

/** "started": a browser download cannot tell whether the user kept the file. */
export type SaveOutcome = "saved" | "started" | "cancelled";

export async function saveExport(data: Uint8Array | string, filename: string): Promise<SaveOutcome> {
  if (!isTauriEnvWithOverride()) {
    downloadBlob(new Blob([data as BlobPart], { type: "application/octet-stream" }), filename);
    return "started";
  }
  const { save } = await import("@tauri-apps/plugin-dialog");
  const extension = filename.split(".").pop()!;
  const path = await save({ defaultPath: filename, filters: [{ name: "Anki", extensions: [extension] }] });
  if (!path) return "cancelled";
  const fs = await import("@tauri-apps/plugin-fs");
  if (typeof data === "string") await fs.writeTextFile(path, data);
  else await fs.writeFile(path, data);
  return "saved";
}
