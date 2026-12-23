// Which folders the scheduled backup may use. A folder picked in the dialog
// outside the app's file scope works only until the next restart, so it is
// refused at selection time instead of failing silently weeks later.

export type FolderProblem = "outside" | "hidden" | "inside-vault";

function normalize(path: string): string {
  const slashed = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return /^([a-z]:|\/\/)/i.test(slashed) ? slashed.toLowerCase() : slashed;
}

export function sameFolder(a: string, b: string): boolean {
  return normalize(a) === normalize(b);
}

export function isInsideVault(folder: string, vaultRoot: string | null): boolean {
  if (!vaultRoot) return false;
  const root = normalize(vaultRoot);
  const path = normalize(folder);
  return path === root || path.startsWith(`${root}/`);
}

export function folderProblem(
  folder: string,
  allowedRoots: readonly string[],
  vaultRoot: string | null,
): FolderProblem | null {
  const path = normalize(folder);
  // Strictly inside: the scope patterns (`$HOME/**`) do not match the root itself.
  const root = allowedRoots.map(normalize).find((r) => r !== "" && path.startsWith(`${r}/`));
  const below = root === undefined ? [] : path.slice(root.length + 1).split("/");
  if (root === undefined || below.includes("..")) return "outside";
  // AppData is a hidden folder on Windows, and uninstalling can empty it.
  if (below.some((s) => s.startsWith(".") || s.toLowerCase() === "appdata")) return "hidden";
  return isInsideVault(folder, vaultRoot) ? "inside-vault" : null;
}

export async function checkBackupFolder(folder: string, vaultRoot: string | null): Promise<FolderProblem | null> {
  const { homeDir, documentDir, desktopDir } = await import("@tauri-apps/api/path");
  // Some Linux setups have no Documents or Desktop folder.
  const found = await Promise.allSettled([homeDir(), documentDir(), desktopDir()]);
  const roots = found.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  return folderProblem(folder, roots, vaultRoot);
}
