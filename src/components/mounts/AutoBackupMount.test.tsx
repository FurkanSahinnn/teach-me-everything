import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_AUTO_BACKUP_PREFS } from "@/lib/backup/auto-backup-prefs";
import { usePrefs } from "@/stores/prefs";
import { AutoBackupMount } from "./AutoBackupMount";

const h = vi.hoisted(() => ({ tauri: true, toast: vi.fn(), run: vi.fn() }));
const toastApi = { toast: h.toast };
const pick = (_tr: string, en: string): string => en;

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => pick }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => toastApi }));
vi.mock("@/lib/tauri/env", () => ({ isTauriEnvWithOverride: () => h.tauri }));
vi.mock("@/lib/backup/auto-backup-run", () => ({ runAutoBackupNow: h.run }));

const HOUR = 3_600_000;
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const set = (patch: object) => usePrefs.getState().setAutoBackup(patch);

function failWith(lastError: string): void {
  h.run.mockImplementation(async () => {
    set({ lastError });
    return { ok: false, patch: { lastError } };
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  h.tauri = true;
  h.toast.mockReset();
  h.run.mockReset().mockImplementation(async () => {
    set({ lastRunAt: Date.now(), lastError: null });
    return { ok: true, fileName: "x", patch: {} };
  });
  usePrefs.setState({ autoBackup: { ...DEFAULT_AUTO_BACKUP_PREFS, enabled: true, folder: "C:\\a", intervalDays: 1 } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AutoBackupMount", () => {
  it("waits after launch, then checks hourly and runs only when due", async () => {
    render(<AutoBackupMount />);
    await advance(5_000);
    expect(h.run).not.toHaveBeenCalled();
    await advance(60_000);
    expect(h.run).toHaveBeenCalledTimes(1);
    await advance(2 * HOUR);
    expect(h.run).toHaveBeenCalledTimes(1);
    await advance(24 * HOUR);
    expect(h.run).toHaveBeenCalledTimes(2);
  });

  it("does nothing on the web or when switched off", async () => {
    h.tauri = false;
    render(<AutoBackupMount />);
    await advance(2 * HOUR);
    cleanup();
    h.tauri = true;
    set({ enabled: false });
    render(<AutoBackupMount />);
    await advance(2 * HOUR);
    expect(h.run).not.toHaveBeenCalled();
  });

  it("retries every hour and after a restart without repeating the message", async () => {
    set({ lastRunAt: Date.now() - 25 * HOUR });
    failWith("write-failed: disk full");
    render(<AutoBackupMount />);
    await advance(3 * HOUR);
    expect(h.run.mock.calls.length).toBeGreaterThan(2);
    expect(h.toast).toHaveBeenCalledTimes(1);
    cleanup();
    render(<AutoBackupMount />);
    await advance(60_000);
    expect(h.toast).toHaveBeenCalledTimes(1);
  });

  it("says it again once a day while the last success is older than two intervals", async () => {
    set({ lastRunAt: Date.now() - 25 * HOUR });
    failWith("folder-missing");
    render(<AutoBackupMount />);
    await advance(20 * HOUR);
    expect(h.toast).toHaveBeenCalledTimes(1);
    // Two days after the last success.
    await advance(5 * HOUR);
    expect(h.toast).toHaveBeenCalledTimes(2);
    await advance(20 * HOUR);
    expect(h.toast).toHaveBeenCalledTimes(2);
    await advance(5 * HOUR);
    expect(h.toast).toHaveBeenCalledTimes(3);
  });

  it("counts from the moment it was switched on when there never was a backup", async () => {
    failWith("folder-missing");
    render(<AutoBackupMount />);
    await advance(47 * HOUR);
    expect(h.toast).toHaveBeenCalledTimes(1);
    expect(usePrefs.getState().autoBackup.enabledAt).toEqual(expect.any(Number));
    await advance(3 * HOUR);
    expect(h.toast).toHaveBeenCalledTimes(2);
  });

  it("tells again when a different error appears", async () => {
    failWith("write-failed: disk full");
    render(<AutoBackupMount />);
    await advance(60_000);
    cleanup();
    failWith("folder-missing");
    render(<AutoBackupMount />);
    await advance(60_000);
    expect(h.toast).toHaveBeenCalledTimes(2);
  });
});
