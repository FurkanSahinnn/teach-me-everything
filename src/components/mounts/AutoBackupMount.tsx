"use client";

// Runs the scheduled backup (desktop only): once a while after launch, then
// checked every hour while the app is open.

import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { isDue } from "@/lib/backup/auto-backup";
import { describeAutoBackupError } from "@/lib/backup/auto-backup-messages";
import { runAutoBackupNow } from "@/lib/backup/auto-backup-run";
import { isTauriEnvWithOverride } from "@/lib/tauri/env";
import { usePrefs } from "@/stores/prefs";

const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 3_600_000;
const DAY_MS = 86_400_000;
// Remembers across launches which error was announced, and when.
const SHOWN_KEY = "tme-auto-backup-error-shown";

// The export is one long synchronous stretch; wait for a quiet moment.
function whenIdle(work: () => void): void {
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(work, { timeout: 60_000 });
  else work();
}

export function AutoBackupMount(): null {
  const pick = useLocalePick();
  const { toast } = useToast();
  const latest = useRef({ toast, pick });
  useEffect(() => {
    latest.current = { toast, pick };
  }, [toast, pick]);
  useEffect(() => {
    if (!isTauriEnvWithOverride()) return;

    const announce = (): void => {
      const { folder, lastError, lastRunAt, enabledAt, intervalDays } = usePrefs.getState().autoBackup;
      if (lastError === null) {
        localStorage.removeItem(SHOWN_KEY);
        return;
      }
      // Without the detail: it can name a different temporary file every time.
      const key = `${lastError.split(":")[0]}|${folder}`;
      const now = Date.now();
      const since = lastRunAt ?? enabledAt;
      // One message is easy to miss; repeat daily once backups are clearly overdue.
      const overdue = since != null && now - since > 2 * intervalDays * DAY_MS;
      const [shownKey, shownAt] = (localStorage.getItem(SHOWN_KEY) ?? "").split("\n");
      if (shownKey === key && !(overdue && Math.abs(now - Number(shownAt)) >= DAY_MS)) return;
      localStorage.setItem(SHOWN_KEY, `${key}\n${now}`);
      const { toast, pick } = latest.current;
      toast({
        variant: "error",
        title: pick("Otomatik yedekte sorun var", "Problem with the automatic backup"),
        description: describeAutoBackupError(lastError, pick),
      });
    };

    const check = async (): Promise<void> => {
      const { autoBackup: prefs, setAutoBackup } = usePrefs.getState();
      if (!prefs.enabled) return;
      // Settings saved before this was recorded start counting now.
      if (prefs.lastRunAt === null && prefs.enabledAt == null) setAutoBackup({ enabledAt: Date.now() });
      // A failed run leaves the backup due, so every hourly check retries it.
      if (isDue(prefs, Date.now())) await runAutoBackupNow();
      announce();
    };

    const schedule = (): void =>
      whenIdle(() => {
        check().catch((error: unknown) => {
          latest.current.toast({
            variant: "error",
            title: latest.current.pick("Otomatik yedek çalıştırılamadı", "The automatic backup could not run"),
            description: error instanceof Error ? error.message : String(error),
          });
        });
      });

    const first = window.setTimeout(schedule, FIRST_CHECK_MS);
    const hourly = window.setInterval(schedule, CHECK_EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(hourly);
    };
  }, []);

  return null;
}
