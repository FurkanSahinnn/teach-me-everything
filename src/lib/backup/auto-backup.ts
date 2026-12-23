// Engine of the scheduled backup. The backups are the user's last safety net,
// so it deletes only what it wrote itself, and only after a newer copy has been
// read back and checked. All I/O is injected; `auto-backup-run.ts` wires it up.

import {
  lstatPath,
  readDirectory,
  readTextFile,
  removeFile,
  renameFile,
  writeTextFile,
  type VaultFileStat,
} from "@/lib/vault/fs-adapter";
import { detectSeparator } from "@/lib/vault/paths";
import { redactSecrets } from "@/lib/utils/redact-secrets";
import type { AutoBackupPrefs } from "./auto-backup-prefs";
import { previewImport } from "./import";

const DAY_MS = 86_400_000;
// Only names of this shape are ever deleted, even if the stored list is wrong.
const OWN_NAME = /^tme-auto-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}(-\d+)?\.tmebak$/;
// A temporary file of ours, left behind when the app died while writing.
const OWN_PART = /^tme-auto-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.tmebak\.part-[a-z0-9]{1,6}$/;
// Younger ones could belong to a run that is still writing.
const PART_MIN_AGE_MS = 3_600_000;

export type AutoBackupErrorCode =
  | "folder-missing"
  | "inside-vault"
  | "export-failed"
  | "write-failed"
  | "verify-failed"
  | "empty-library"
  | "prune-failed";

export type AutoBackupFs = {
  /** The entry itself; null only when it does not exist, throws when unknown. */
  stat: (path: string) => Promise<VaultFileStat | null>;
  /** Names of the entries directly in a folder. */
  readDir: (path: string) => Promise<string[]>;
  writeTextFile: (path: string, content: string) => Promise<void>;
  readTextFile: (path: string) => Promise<string>;
  rename: (from: string, to: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
};

export const tauriAutoBackupFs: AutoBackupFs = {
  stat: lstatPath,
  readDir: async (path) => (await readDirectory(path)).map((entry) => entry.name),
  writeTextFile,
  readTextFile,
  rename: renameFile,
  remove: (path) => removeFile(path),
};

export type AutoBackupDeps = {
  fs: AutoBackupFs;
  now: number;
  exportBackup: () => Promise<Blob>;
  prefs: AutoBackupPrefs;
  /** Parses and integrity-checks a written file. */
  verify?: (file: File) => Promise<{ workspaceCount: number }>;
};

export type AutoBackupResult =
  | { ok: true; fileName: string; patch: Partial<AutoBackupPrefs> }
  | { ok: false; patch: Partial<AutoBackupPrefs> & { lastError: string } };

export function isDue(prefs: AutoBackupPrefs, now: number): boolean {
  if (!prefs.enabled || !prefs.folder) return false;
  const last = prefs.lastRunAt;
  // A time in the future means the clock moved back; waiting could take years.
  return last === null || last > now || now - last >= prefs.intervalDays * DAY_MS;
}

class AutoBackupError extends Error {
  constructor(
    readonly code: AutoBackupErrorCode,
    readonly detail = "",
  ) {
    super(code);
  }
}

function reason(error: unknown): string {
  // The fs adapter keeps the real cause (disk full, file in use) one level down.
  const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
  return cause instanceof Error ? cause.message : String(cause);
}

export function formatAutoBackupError(code: AutoBackupErrorCode, detail = ""): string {
  return redactSecrets(detail ? `${code}: ${detail}` : code);
}

async function step<T>(code: AutoBackupErrorCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw error instanceof AutoBackupError ? error : new AutoBackupError(code, reason(error));
  }
}

function fileName(now: number, attempt: number): string {
  const d = new Date(now);
  const two = (n: number): string => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const time = `${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
  return `tme-auto-${date}_${time}${attempt > 1 ? `-${attempt}` : ""}.tmebak`;
}

// Rename replaces an existing file, so the name has to be free beforehand.
async function freeName(fs: AutoBackupFs, join: (n: string) => string, now: number): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    const name = fileName(now, attempt);
    if ((await fs.stat(join(name))) === null) return name;
  }
}

// Null when the size cannot be told; such a file is never deleted.
function knownSize(size: unknown): number | null {
  return typeof size === "number" && Number.isFinite(size) ? size : null;
}

type Backup = { name: string; size: number | null };

/** Listed backups that are still there as plain files, oldest first. */
async function presentBackups(
  fs: AutoBackupFs,
  join: (n: string) => string,
  listed: readonly string[],
): Promise<Backup[]> {
  const present: Backup[] = [];
  for (const name of listed) {
    if (!OWN_NAME.test(name)) continue;
    try {
      const info = await fs.stat(join(name));
      if (info?.isFile) present.push({ name, size: knownSize(info.size) });
    } catch {
      // It may well be there (locked, say): keep it listed and leave it alone.
      present.push({ name, size: null });
    }
  }
  return present;
}

async function removeLeftovers(fs: AutoBackupFs, folder: string, join: (n: string) => string, now: number): Promise<void> {
  try {
    for (const name of await fs.readDir(folder)) {
      if (!OWN_PART.test(name)) continue;
      const info = await fs.stat(join(name));
      if (info?.isFile && info.mtimeMs !== null && now - info.mtimeMs > PART_MIN_AGE_MS) await fs.remove(join(name));
    }
  } catch {
    // Housekeeping only. It must not stop a backup, and the next run tries again.
  }
}

/**
 * The older backup to protect when the new one is less than half as large: a
 * library that lost most of its data must not push the full copy out. Of the
 * full copies the newest counts; one written halfway through the loss does not.
 */
async function muchLargerBackup(
  fs: AutoBackupFs,
  path: string,
  older: readonly Backup[],
): Promise<string | null | undefined> {
  const size = await fs.stat(path).then(
    (info) => knownSize(info?.size),
    () => null,
  );
  // Undefined: the new size is unknown, so nothing can be compared.
  if (size === null) return undefined;
  const largest = Math.max(0, ...older.map((b) => b.size ?? 0));
  if (largest <= 2 * size) return null;
  return [...older].reverse().find((b) => b.size !== null && b.size > largest / 2)?.name ?? null;
}

/** Writes under a temporary name, checks what is on disk, then renames. */
async function writeVerified(
  { fs, now, exportBackup, verify = previewImport }: AutoBackupDeps,
  join: (n: string) => string,
  hasOlder: boolean,
): Promise<string> {
  const content = await step("export-failed", async () => (await exportBackup()).text());
  // No leading dot: the desktop file scope would not match such a name.
  const temp = join(`${fileName(now, 1)}.part-${Math.random().toString(36).slice(2, 8)}`);
  try {
    await step("write-failed", () => fs.writeTextFile(temp, content));
    const preview = await step("verify-failed", async () => {
      const stored = await fs.readTextFile(temp);
      if (stored !== content) throw new Error("the file on disk differs from what was written");
      return verify(new File([stored], "check.tmebak"));
    });
    if (preview.workspaceCount === 0 && hasOlder) throw new AutoBackupError("empty-library");
    return await step("write-failed", async () => {
      const name = await freeName(fs, join, now);
      await fs.rename(temp, join(name));
      return name;
    });
  } catch (error) {
    // Only the file this run created. The original failure is what gets reported.
    await fs.remove(temp).catch(() => undefined);
    throw error;
  }
}

export async function runAutoBackup(deps: AutoBackupDeps): Promise<AutoBackupResult> {
  const { fs, now, prefs } = deps;
  const root = prefs.folder.replace(/[\\/]+$/, "");
  const join = (name: string): string => `${root}${detectSeparator(prefs.folder)}${name}`;
  try {
    const older = await step("folder-missing", async () => {
      const folder = await fs.stat(prefs.folder);
      if (!folder || !(folder.isDirectory || folder.isSymlink)) throw new AutoBackupError("folder-missing");
      await removeLeftovers(fs, prefs.folder, join, now);
      return presentBackups(fs, join, prefs.files);
    });
    const name = await writeVerified(deps, join, older.length > 0);

    const others = older.filter((b) => b.name !== name);
    const larger = await muchLargerBackup(fs, join(name), others);
    let files = [...others.map((b) => b.name), name];
    let lastError: string | null = null;
    const excess = larger === undefined ? [] : others.slice(0, Math.max(0, files.length - Math.max(1, prefs.keep)));
    for (const backup of excess) {
      if (backup.size === null || backup.name === larger) continue;
      try {
        await fs.remove(join(backup.name));
      } catch (error) {
        // Stops here: the file stays listed and is retried next time.
        lastError = formatAutoBackupError("prune-failed", reason(error));
        break;
      }
      files = files.filter((f) => f !== backup.name);
    }
    const protection = larger === undefined ? {} : { protectedFile: larger };
    return { ok: true, fileName: name, patch: { lastRunAt: now, lastError, files, ...protection } };
  } catch (error) {
    const failure = error instanceof AutoBackupError ? error : new AutoBackupError("write-failed", reason(error));
    return { ok: false, patch: { lastError: formatAutoBackupError(failure.code, failure.detail) } };
  }
}
