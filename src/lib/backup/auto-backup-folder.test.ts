import { describe, expect, it, vi } from "vitest";
import { checkBackupFolder, folderProblem, sameFolder } from "./auto-backup-folder";

vi.mock("@tauri-apps/api/path", () => ({
  homeDir: async () => "C:\\Users\\a\\",
  documentDir: async () => "D:\\Docs",
  desktopDir: async () => {
    throw new Error("unknown");
  },
}));

const ROOTS = ["C:\\Users\\a", "D:\\Docs"];

describe("folderProblem", () => {
  it.each([
    ["C:\\Users\\a\\Yedek", null],
    ["c:/users/A/Yedek/", null],
    ["D:\\Docs\\x", null],
    ["E:\\Yedek", "outside"],
    ["C:\\Users\\ab\\Yedek", "outside"],
    ["C:\\Users\\a", "outside"],
    ["C:\\Users\\a\\..\\b", "outside"],
    ["C:\\Users\\a\\.gizli\\x", "hidden"],
    ["C:\\Users\\a\\AppData\\Local", "hidden"],
    ["C:\\Users\\a\\Notlar", "inside-vault"],
    ["C:\\Users\\a\\notlar\\yedek", "inside-vault"],
    ["C:\\Users\\a\\Notlar2", null],
  ])("%s -> %s", (folder, expected) => {
    expect(folderProblem(folder, ROOTS, "C:\\Users\\a\\Notlar")).toBe(expected);
  });

  it("compares folders regardless of separators and case on Windows only", () => {
    expect(sameFolder("C:\\A\\b\\", "c:/a/B")).toBe(true);
    expect(sameFolder("/home/A", "/home/a")).toBe(false);
  });

  it("asks the system for the allowed folders and skips the ones it lacks", async () => {
    expect(await checkBackupFolder("D:\\Docs\\yedek", null)).toBeNull();
    expect(await checkBackupFolder("E:\\yedek", null)).toBe("outside");
  });
});
