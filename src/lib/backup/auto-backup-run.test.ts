import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePrefs } from "@/stores/prefs";
import { DEFAULT_AUTO_BACKUP_PREFS } from "./auto-backup-prefs";
import { runAutoBackupNow } from "./auto-backup-run";

const engine = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("./auto-backup", async (original) => ({
  ...(await original<typeof import("./auto-backup")>()),
  runAutoBackup: engine.run,
}));

const done = { ok: true, fileName: "x", patch: { lastRunAt: 5, lastError: null, files: ["x"] } };

beforeEach(() => {
  engine.run.mockReset().mockResolvedValue(done);
  usePrefs.setState((s) => ({
    autoBackup: { ...DEFAULT_AUTO_BACKUP_PREFS, enabled: true, folder: "C:\\Users\\a\\yedek" },
    vault: { ...s.vault, rootPath: null },
  }));
});

describe("runAutoBackupNow", () => {
  it("stores the result", async () => {
    await runAutoBackupNow();
    expect(usePrefs.getState().autoBackup).toMatchObject({ lastRunAt: 5, files: ["x"] });
  });

  it("runs one backup at a time", async () => {
    await Promise.all([runAutoBackupNow(), runAutoBackupNow()]);
    expect(engine.run).toHaveBeenCalledTimes(1);
    await runAutoBackupNow();
    expect(engine.run).toHaveBeenCalledTimes(2);
  });

  it("backs up the newly chosen folder after the running job, not instead of it", async () => {
    const folders: string[] = [];
    engine.run.mockImplementation(async ({ prefs }: { prefs: { folder: string } }) => {
      folders.push(prefs.folder);
      return done;
    });
    const first = runAutoBackupNow();
    usePrefs.getState().setAutoBackup({ folder: "C:\\Users\\a\\other", files: [] });
    await Promise.all([first, runAutoBackupNow()]);
    expect(folders).toEqual(["C:\\Users\\a\\yedek", "C:\\Users\\a\\other"]);
    expect(usePrefs.getState().autoBackup.files).toEqual(["x"]);
  });

  it("does not record into a folder chosen during the run", async () => {
    engine.run.mockImplementation(async () => {
      usePrefs.getState().setAutoBackup({ folder: "C:\\Users\\a\\other", files: [] });
      return done;
    });
    await runAutoBackupNow();
    expect(usePrefs.getState().autoBackup).toMatchObject({ lastRunAt: null, files: [] });
  });

  it("refuses a folder that ended up among the synced notes", async () => {
    usePrefs.setState((s) => ({ vault: { ...s.vault, rootPath: "C:\\Users\\a" } }));
    const result = await runAutoBackupNow();
    expect(result.ok).toBe(false);
    expect(engine.run).not.toHaveBeenCalled();
    expect(usePrefs.getState().autoBackup.lastError).toBe("inside-vault");
  });
});
