"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { SettingsGroup, SettingsRow } from "@/components/settings/layout/SettingsPrimitives";
import { Button } from "@/components/ui/Button";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/components/ui/Toast";
import { useIsTauri } from "@/hooks/useIsTauri";
import { useLocalePick } from "@/i18n/IntlProvider";
import { checkBackupFolder, sameFolder, type FolderProblem } from "@/lib/backup/auto-backup-folder";
import { describeAutoBackupError } from "@/lib/backup/auto-backup-messages";
import { runAutoBackupNow } from "@/lib/backup/auto-backup-run";
import { openDirectoryDialog } from "@/lib/vault/fs-adapter";
import { usePrefs } from "@/stores/prefs";

const KEEP_CHOICES = [1, 3, 5, 10, 20, 50];

export function AutoBackupSettings() {
  const t = useTranslations("backup");
  const pick = useLocalePick();
  const { toast } = useToast();
  const desktop = useIsTauri();
  const prefs = usePrefs((s) => s.autoBackup);
  const setAutoBackup = usePrefs((s) => s.setAutoBackup);
  const [busy, setBusy] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  const title = pick("Otomatik yedek", "Automatic backup");

  if (!desktop) {
    return (
      <SettingsGroup>
        <SettingsRow
          title={title}
          description={pick(
            "Belirli aralıklarla bir klasöre yedek almak için masaüstü uygulaması gerekir.",
            "Scheduled backups to a folder needs the desktop app.",
          )}
        />
      </SettingsGroup>
    );
  }

  const problemText: Record<FolderProblem, string> = {
    outside: pick(
      "Bu klasör kullanılamıyor. Kullanıcı klasörünün, Belgeler'in veya Masaüstü'nün içinde bir klasör seç.",
      "This folder cannot be used. Choose a folder inside your user folder, Documents or Desktop.",
    ),
    hidden: pick("Gizli klasörler kullanılamıyor. Görünen bir klasör seç.", "Hidden folders cannot be used. Choose a visible folder."),
    "inside-vault": pick(
      "Bu klasör notlarının eşitlendiği klasörün içinde; yedekler notlarına karışır. Başka bir klasör seç.",
      "This folder is inside your synced notes folder, so backups would mix with your notes. Choose another one.",
    ),
  };

  const backUp = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await runAutoBackupNow();
      const error = result.patch.lastError;
      toast({
        variant: !result.ok ? "error" : error ? "info" : "success",
        title: result.ok ? pick("Yedek alındı", "Backup made") : pick("Yedek alınamadı", "Backup failed"),
        description: error ? describeAutoBackupError(error, pick) : result.ok ? result.fileName : "",
      });
    } catch (err) {
      toast({
        variant: "error",
        title: pick("Yedek alınamadı", "Backup failed"),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const chooseFolder = async (enable: boolean): Promise<void> => {
    setFolderError(null);
    try {
      const picked = await openDirectoryDialog({
        title: pick("Yedek klasörünü seç", "Choose the backup folder"),
        ...(prefs.folder ? { defaultPath: prefs.folder } : {}),
      });
      if (picked === null) return;
      const problem = await checkBackupFolder(picked, usePrefs.getState().vault.rootPath);
      if (problem) {
        setFolderError(problemText[problem]);
        return;
      }
      const changed = !sameFolder(picked, usePrefs.getState().autoBackup.folder);
      setAutoBackup({
        ...(enable ? { enabled: true } : {}),
        ...(enable || changed ? { enabledAt: Date.now() } : {}),
        // A new list: files in the old folder stay where they are, untouched.
        ...(changed ? { folder: picked, files: [], lastRunAt: null, lastError: null, protectedFile: null } : {}),
      });
      // Right away, so a problem with the folder shows while the user is here.
      if (usePrefs.getState().autoBackup.enabled && (enable || changed)) await backUp();
    } catch (err) {
      setFolderError(err instanceof Error ? err.message : String(err));
    }
  };

  const keepChoices = [...new Set([...KEEP_CHOICES, prefs.keep])].sort((a, b) => a - b);
  const error = folderError ?? (prefs.lastError ? describeAutoBackupError(prefs.lastError, pick) : null);

  // The date is read from the name this app gave the file.
  const kept = prefs.protectedFile && prefs.files.includes(prefs.protectedFile) ? prefs.protectedFile : null;
  const keptDay = kept?.match(/(\d{4})-(\d{2})-(\d{2})_/);
  const keptDate = keptDay
    ? new Date(Number(keptDay[1]), Number(keptDay[2]) - 1, Number(keptDay[3])).toLocaleDateString(
        pick("tr-TR", "en-US"),
        { day: "numeric", month: "long", year: "numeric" },
      )
    : null;

  return (
    <SettingsGroup>
      <SettingsRow
        title={title}
        description={pick(
          "Uygulama açıkken yedekler seçtiğin klasöre kendiliğinden alınır.",
          "While the app is open, backups are saved to your folder on their own.",
        )}
        control={
          <Switch
            checked={prefs.enabled}
            disabled={busy}
            ariaLabel={title}
            onCheckedChange={(on) => {
              if (on) void chooseFolder(true);
              else setAutoBackup({ enabled: false });
            }}
          />
        }
      >
        <p className="text-[12.5px] text-ink-2">
          {pick(
            "Yedek, asıl PDF/DOCX/PPTX/EPUB dosyalarını, Obsidian’dan aktardığın görsel ve PDF eklerini ve podcast sesini içermez. Metinler, notlar, kartlar ve senaryolar yedeklenir; asıl dosyaları ayrıca sakla.",
            "A backup does not include original PDF/DOCX/PPTX/EPUB files, images and PDFs imported from Obsidian, or podcast audio. Text, notes, cards and scripts are backed up; keep the original files separately.",
          )}{" "}
          {t("keys_excluded_desc")}
        </p>
        {error ? (
          <p role="alert" className="mt-2 text-[12.5px] text-err">
            {error}
          </p>
        ) : null}
        {keptDate ? (
          <p role="status" className="mt-2 text-[12.5px] text-warn">
            {pick(
              `Kitaplığın, ${keptDate} tarihli yedekteki hâlinden çok daha küçük. Bu yüzden o yedek silinmeden saklanıyor.`,
              `Your library is much smaller than in the backup of ${keptDate}, so that backup is being kept.`,
            )}
          </p>
        ) : null}
      </SettingsRow>

      {prefs.folder ? (
        <>
          <SettingsRow
            title={pick("Klasör", "Folder")}
            description={<span className="break-all font-mono">{prefs.folder}</span>}
            control={
              <Button disabled={busy} onClick={() => void chooseFolder(false)}>
                {pick("Klasörü değiştir", "Change folder")}
              </Button>
            }
          />
          <SettingsRow
            title={pick("Sıklık", "How often")}
            control={
              <SegmentedControl
                ariaLabel={pick("Sıklık", "How often")}
                value={String(prefs.intervalDays)}
                onChange={(value) => setAutoBackup({ intervalDays: Number(value) })}
                options={[
                  { value: "1", label: pick("Günlük", "Daily") },
                  { value: "7", label: pick("Haftalık", "Weekly") },
                  { value: "30", label: pick("Aylık", "Monthly") },
                ]}
              />
            }
          />
          <SettingsRow
            title={pick("Saklanacak yedek sayısı", "Backups to keep")}
            htmlFor="auto-backup-keep"
            description={pick(
              "Sayı aşılınca bu uygulamanın aldığı en eski yedek silinir. Klasördeki başka dosyalara dokunulmaz.",
              "Above this number, the oldest backup made by this app is deleted. Other files in the folder are left alone.",
            )}
            control={
              <select
                id="auto-backup-keep"
                className="h-10 rounded-sm border border-rule bg-paper px-2 text-ink"
                value={prefs.keep}
                onChange={(e) => setAutoBackup({ keep: Number(e.target.value) })}
              >
                {keepChoices.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            }
          />
          <SettingsRow
            title={pick("Son başarılı yedek", "Last successful backup")}
            description={
              prefs.lastRunAt === null
                ? pick("Henüz yedek alınmadı.", "No backup yet.")
                : new Date(prefs.lastRunAt).toLocaleString(pick("tr-TR", "en-US"))
            }
            control={
              <Button variant="primary" loading={busy} onClick={() => void backUp()}>
                {pick("Şimdi yedekle", "Back up now")}
              </Button>
            }
          />
        </>
      ) : null}
    </SettingsGroup>
  );
}
