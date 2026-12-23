import { describe, expect, it } from "vitest";
import { DEFAULT_AUTO_BACKUP_PREFS, sanitizeAutoBackupPrefs, type AutoBackupPrefs } from "@/lib/backup/auto-backup-prefs";
import { migratePrefs, usePrefs } from "./prefs";

type MigratedShape = { autoBackup: AutoBackupPrefs; noteEditor: unknown; modelBindings?: unknown };

describe("prefs v27 migration — autoBackup", () => {
  it("adds the switched-off defaults for a v26 user and keeps the other fields", () => {
    const noteEditor = { editorWidth: 900 };
    const next = migratePrefs({ theme: "github", noteEditor }, 26) as unknown as MigratedShape;
    expect(next.autoBackup).toEqual(DEFAULT_AUTO_BACKUP_PREFS);
    expect(next.autoBackup.enabled).toBe(false);
    expect(next.noteEditor).toEqual(noteEditor);
  });

  it("keeps valid values and repairs the rest", () => {
    const next = migratePrefs(
      { autoBackup: { enabled: true, folder: "D:\\Yedek", intervalDays: -3, keep: 999, files: ["a.tmebak", 7] } },
      26,
    ) as unknown as MigratedShape;
    expect(next.autoBackup).toEqual({
      ...DEFAULT_AUTO_BACKUP_PREFS,
      enabled: true,
      folder: "D:\\Yedek",
      keep: 50,
      files: ["a.tmebak"],
    });
  });

  it("fills fields that older saved settings lack, without a version bump", () => {
    const older: Partial<AutoBackupPrefs> = { ...DEFAULT_AUTO_BACKUP_PREFS, folder: "D:\\Yedek" };
    delete older.protectedFile;
    delete older.enabledAt;
    expect(sanitizeAutoBackupPrefs(older)).toMatchObject({ protectedFile: null, enabledAt: null, folder: "D:\\Yedek" });
    // Version 27 data is loaded as it is; the next change repairs it.
    usePrefs.setState({ autoBackup: older as AutoBackupPrefs });
    usePrefs.getState().setAutoBackup({ keep: 3 });
    expect(usePrefs.getState().autoBackup).toMatchObject({ protectedFile: null, enabledAt: null, keep: 3 });
  });

  it("does not stay enabled without a folder", () => {
    const next = migratePrefs({ autoBackup: { enabled: true } }, 26) as unknown as MigratedShape;
    expect(next.autoBackup.enabled).toBe(false);
  });
});
