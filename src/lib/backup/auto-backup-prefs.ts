// Settings and bookkeeping of the scheduled backup. Pure, so the prefs store
// can import it without pulling in the backup code.
export type AutoBackupPrefs = {
  enabled: boolean;
  /** Absolute path of the folder the user picked; empty until they pick one. */
  folder: string;
  intervalDays: number;
  /** How many of our own files to keep in the folder. */
  keep: number;
  /** Time of the last successful run. */
  lastRunAt: number | null;
  /** Reason of the last failed run; null after a success. */
  lastError: string | null;
  /**
   * File names this app wrote into `folder`, oldest first. Only these may ever
   * be deleted when old backups are pruned.
   */
  files: string[];
  /** A listed file kept beyond `keep` because the library has shrunk since. */
  protectedFile: string | null;
  /** When backup was switched on or the folder changed; counts until the first success. */
  enabledAt: number | null;
};

export const AUTO_BACKUP_INTERVALS = [1, 7, 30] as const;
export const AUTO_BACKUP_KEEP_MIN = 1;
export const AUTO_BACKUP_KEEP_MAX = 50;

export const DEFAULT_AUTO_BACKUP_PREFS: AutoBackupPrefs = {
  enabled: false,
  folder: "",
  intervalDays: 7,
  keep: 5,
  lastRunAt: null,
  lastError: null,
  files: [],
  protectedFile: null,
  enabledAt: null,
};

export function sanitizeAutoBackupPrefs(value: unknown): AutoBackupPrefs {
  const d = DEFAULT_AUTO_BACKUP_PREFS;
  const v = (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
  const folder = typeof v.folder === "string" ? v.folder : d.folder;
  return {
    enabled: v.enabled === true && folder !== "",
    folder,
    intervalDays: (AUTO_BACKUP_INTERVALS as readonly unknown[]).includes(v.intervalDays)
      ? (v.intervalDays as number)
      : d.intervalDays,
    keep:
      typeof v.keep === "number" && Number.isFinite(v.keep)
        ? Math.min(AUTO_BACKUP_KEEP_MAX, Math.max(AUTO_BACKUP_KEEP_MIN, Math.round(v.keep)))
        : d.keep,
    lastRunAt: typeof v.lastRunAt === "number" && Number.isFinite(v.lastRunAt) ? v.lastRunAt : null,
    lastError: typeof v.lastError === "string" ? v.lastError : null,
    files: Array.isArray(v.files) ? v.files.filter((f): f is string => typeof f === "string") : [],
    protectedFile: typeof v.protectedFile === "string" ? v.protectedFile : null,
    enabledAt: typeof v.enabledAt === "number" && Number.isFinite(v.enabledAt) ? v.enabledAt : null,
  };
}
