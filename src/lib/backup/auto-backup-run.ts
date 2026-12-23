// The one place a backup is started from, for both the schedule and the button.

import { usePrefs } from "@/stores/prefs";
import { formatAutoBackupError, runAutoBackup, tauriAutoBackupFs, type AutoBackupResult } from "./auto-backup";
import { isInsideVault } from "./auto-backup-folder";
import { exportBackup } from "./export";

let inFlight: { folder: string; result: Promise<AutoBackupResult> } | null = null;

async function run(): Promise<AutoBackupResult> {
  const { autoBackup, vault } = usePrefs.getState();
  // Folder sync may have been pointed here after the backup folder was chosen.
  const result: AutoBackupResult = isInsideVault(autoBackup.folder, vault.rootPath)
    ? { ok: false, patch: { lastError: formatAutoBackupError("inside-vault") } }
    : await runAutoBackup({ fs: tauriAutoBackupFs, now: Date.now(), exportBackup, prefs: autoBackup });
  // The file list belongs to the folder; drop it if another one was chosen meanwhile.
  const store = usePrefs.getState();
  if (store.autoBackup.folder === autoBackup.folder) store.setAutoBackup(result.patch);
  return result;
}

export function runAutoBackupNow(): Promise<AutoBackupResult> {
  const { folder } = usePrefs.getState().autoBackup;
  if (inFlight?.folder === folder) return inFlight.result;
  // A job for another folder is let finish; its outcome says nothing about this one.
  const result = inFlight ? inFlight.result.then(run, run) : run();
  const job = { folder, result };
  inFlight = job;
  const clear = (): void => {
    if (inFlight === job) inFlight = null;
  };
  result.then(clear, clear);
  return result;
}
