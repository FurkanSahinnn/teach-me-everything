import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupSection } from "./BackupSection";

const h = vi.hoisted(() => ({
  toast: vi.fn(),
  tauri: false,
  save: vi.fn(),
  writeTextFile: vi.fn(),
  downloadBlob: vi.fn(),
}));

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({
  useLocalePick: () => (_tr: string, en: string) => en,
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock("@/lib/tauri/env", () => ({ isTauriEnvWithOverride: () => h.tauri }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: h.save }));
vi.mock("@tauri-apps/plugin-fs", () => ({ writeTextFile: h.writeTextFile }));
vi.mock("@/lib/storage/file-handle", () => ({
  downloadBlob: h.downloadBlob,
  pickFile: async () => new File(["{}"], "b.tmebak"),
}));
vi.mock("@/lib/backup/export", () => ({
  defaultBackupFilename: () => "b.tmebak",
  // jsdom Blob has no text(); the component only needs that.
  exportBackup: async () => ({ text: async () => "{}" }),
}));
vi.mock("@/lib/backup/import", () => ({
  BackupIntegrityError: class extends Error {},
  BackupParseError: class extends Error {},
  BackupSchemaError: class extends Error {},
  previewImport: async () => ({
    workspaceCount: 1,
    sourceCount: 1,
    flashcardCount: 0,
    conflictingWorkspaceIds: [],
    schemaVersion: 11,
  }),
  importBackup: async () => ({ imported: 2, remapped: 0 }),
}));

beforeEach(() => {
  h.tauri = false;
  h.toast.mockReset();
  h.save.mockReset();
  h.writeTextFile.mockReset();
  h.downloadBlob.mockReset();
});
afterEach(cleanup);

const variants = (): string[] => h.toast.mock.calls.map((c) => c[0].variant);
const clickExport = (): void => {
  fireEvent.click(screen.getByRole("button", { name: /export_cta/ }));
};

describe("BackupSection", () => {
  it("says before export that original files and audio are not included", () => {
    render(<BackupSection />);
    expect(screen.getByText(/does not include original PDF\/DOCX\/PPTX\/EPUB files, images and PDFs imported from Obsidian, or podcast audio/i)).toBeTruthy();
  });

  it("says after a restore what has to be added again", async () => {
    render(<BackupSection />);
    fireEvent.click(screen.getByRole("button", { name: /restore_cta/ }));
    fireEvent.click(await screen.findByRole("button", { name: /confirm_import/ }));
    expect(await screen.findByText(/Upload the PDF\/DOCX\/PPTX\/EPUB files again/i)).toBeTruthy();
  });

  it("does not report success when the desktop save dialog is cancelled", async () => {
    h.tauri = true;
    h.save.mockResolvedValue(null);
    render(<BackupSection />);
    clickExport();
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(variants()).toEqual([]);
    expect(h.writeTextFile).not.toHaveBeenCalled();
  });

  it("reports a failed desktop write as an error", async () => {
    h.tauri = true;
    h.save.mockResolvedValue("C:/x/b.tmebak");
    h.writeTextFile.mockRejectedValue("disk full");
    render(<BackupSection />);
    clickExport();
    await waitFor(() => expect(variants()).toEqual(["error"]));
    expect(h.toast.mock.calls[0]![0].description).toBe("disk full");
  });

  it("reports success only after the desktop write finished", async () => {
    h.tauri = true;
    h.save.mockResolvedValue("C:/x/b.tmebak");
    h.writeTextFile.mockResolvedValue(undefined);
    render(<BackupSection />);
    clickExport();
    await waitFor(() => expect(variants()).toEqual(["success"]));
    expect(h.writeTextFile).toHaveBeenCalledWith("C:/x/b.tmebak", "{}");
    expect(h.downloadBlob).not.toHaveBeenCalled();
  });
});
