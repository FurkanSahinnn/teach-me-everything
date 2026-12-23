import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AUTO_BACKUP_PREFS } from "@/lib/backup/auto-backup-prefs";
import { usePrefs } from "@/stores/prefs";
import { AutoBackupSettings } from "./AutoBackupSettings";

const h = vi.hoisted(() => ({
  tauri: true,
  toast: vi.fn(),
  dialog: vi.fn(),
  check: vi.fn(),
  run: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock("@/hooks/useIsTauri", () => ({ useIsTauri: () => h.tauri }));
vi.mock("@/lib/vault/fs-adapter", () => ({ openDirectoryDialog: h.dialog }));
vi.mock("@/lib/backup/auto-backup-run", () => ({ runAutoBackupNow: h.run }));
vi.mock("@/lib/backup/auto-backup-folder", async (original) => ({
  ...(await original<typeof import("@/lib/backup/auto-backup-folder")>()),
  checkBackupFolder: h.check,
}));

const state = () => usePrefs.getState().autoBackup;
const toggle = () => screen.getByRole("switch", { name: "Automatic backup" });

beforeEach(() => {
  h.tauri = true;
  h.toast.mockReset();
  h.dialog.mockReset();
  h.check.mockReset().mockResolvedValue(null);
  h.run.mockReset().mockResolvedValue({ ok: true, fileName: "x.tmebak", patch: {} });
  usePrefs.setState({ autoBackup: { ...DEFAULT_AUTO_BACKUP_PREFS } });
});
afterEach(cleanup);

describe("AutoBackupSettings", () => {
  it("says on the web that the desktop app is needed", () => {
    h.tauri = false;
    render(<AutoBackupSettings />);
    expect(screen.getByText(/needs the desktop app/i)).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("stays off when choosing a folder is cancelled", async () => {
    h.dialog.mockResolvedValue(null);
    render(<AutoBackupSettings />);
    fireEvent.click(toggle());
    await waitFor(() => expect(h.dialog).toHaveBeenCalled());
    expect(state().enabled).toBe(false);
    expect(h.run).not.toHaveBeenCalled();
  });

  it("explains a folder that is not allowed and stays off", async () => {
    h.dialog.mockResolvedValue("E:\\x");
    h.check.mockResolvedValue("outside");
    render(<AutoBackupSettings />);
    fireEvent.click(toggle());
    expect((await screen.findByRole("alert")).textContent).toMatch(/Documents or Desktop/);
    expect(state()).toMatchObject({ enabled: false, folder: "" });
  });

  it("turns on with the chosen folder and makes a first backup", async () => {
    h.dialog.mockResolvedValue("C:\\Users\\a\\yedek");
    render(<AutoBackupSettings />);
    fireEvent.click(toggle());
    await waitFor(() => expect(h.run).toHaveBeenCalled());
    expect(state()).toMatchObject({ enabled: true, folder: "C:\\Users\\a\\yedek" });
    expect(state().enabledAt).toEqual(expect.any(Number));
  });

  it("starts a new list when the folder changes", async () => {
    usePrefs.setState({
      autoBackup: { ...DEFAULT_AUTO_BACKUP_PREFS, enabled: true, folder: "C:\\a", files: ["f"], lastRunAt: 1 },
    });
    h.dialog.mockResolvedValue("C:\\b");
    render(<AutoBackupSettings />);
    fireEvent.click(screen.getByRole("button", { name: "Change folder" }));
    await waitFor(() => expect(state().folder).toBe("C:\\b"));
    expect(state()).toMatchObject({ files: [], lastRunAt: null, enabled: true });
  });

  it("explains why a bigger older backup is being kept, with its date", () => {
    const name = "tme-auto-2026-03-05_10-00-00.tmebak";
    usePrefs.setState({
      autoBackup: { ...DEFAULT_AUTO_BACKUP_PREFS, enabled: true, folder: "C:\\a", files: [name], protectedFile: name },
    });
    render(<AutoBackupSettings />);
    expect(screen.getByRole("status").textContent).toMatch(/much smaller than in the backup of .*2026.*kept/);
  });

  it("says that imported Obsidian attachments are not in a backup", () => {
    render(<AutoBackupSettings />);
    expect(screen.getByText(/images and PDFs imported from Obsidian/)).toBeTruthy();
  });

  it("shows the last error in plain words and reports a failed manual backup", async () => {
    usePrefs.setState({
      autoBackup: { ...DEFAULT_AUTO_BACKUP_PREFS, enabled: true, folder: "C:\\a", lastError: "folder-missing" },
    });
    h.run.mockResolvedValue({ ok: false, patch: { lastError: "write-failed: disk full" } });
    render(<AutoBackupSettings />);
    expect(screen.getByRole("alert").textContent).toMatch(/folder could not be found/i);
    fireEvent.click(screen.getByRole("button", { name: /Back up now/ }));
    await waitFor(() => expect(h.toast).toHaveBeenCalled());
    expect(h.toast.mock.calls[0]![0]).toMatchObject({ variant: "error" });
    expect(h.toast.mock.calls[0]![0].description).toMatch(/disk full/);
  });
});
