import { describe, expect, it } from "vitest";
import {
  folderSegments, isIgnored, noteFileName, pathKey, safeSegment, toAbsolute, toRelative,
} from "./layout";
import type { NoteFolderRecord } from "@/lib/db/types";

const folder = (id: string, path: string): NoteFolderRecord => ({
  id, workspaceId: "w", parentId: null, name: path, path, createdAt: 0,
});

describe("layout", () => {
  it("never lets a folder or title climb out of the root", () => {
    for (const name of ["..", ".", "...", " .. ", ".git"]) {
      expect(safeSegment(name)).not.toMatch(/^\./);
    }
    const folders = new Map([["f", folder("f", "../..")]]);
    expect(folderSegments({ title: "T", folderId: "f" }, folders)).toEqual(["untitled", "untitled"]);
  });

  it("refuses to build a path that leaves the root", () => {
    expect(() => toAbsolute("/v", "a/../b.md")).toThrow();
    expect(() => toAbsolute("/v", "/etc/passwd")).toThrow();
    expect(toAbsolute("/v/", "W/a.md")).toBe("/v/W/a.md");
    expect(toAbsolute("C:\\v", "W/a.md")).toBe("C:\\v\\W\\a.md");
  });

  it("reads watcher paths back, ignoring case and separators", () => {
    expect(toRelative("C:\\Vault", "c:\\vault\\W\\A.md")).toBe("W/A.md");
    expect(toRelative("/v", "/vault/a.md")).toBeNull();
    expect(toRelative("/v", "/v/a/../../x.md")).toBeNull();
    expect(toRelative("/v", "/v")).toBeNull();
  });

  it("keys paths the way NTFS and APFS compare them", () => {
    expect(pathKey("W/Ö.md")).toBe(pathKey("w/o\u0308.MD"));
  });

  it("numbers same-name files", () => {
    expect(noteFileName("/v/W", "Ders", "note_abcdef", 1)).toBe("Ders.md");
    expect(noteFileName("/v/W", "Ders", "note_abcdef", 2)).toBe("Ders (2).md");
  });

  it("ignores dot folders, temp files and the lock", () => {
    for (const rel of ["W/.trash/a.md", ".obsidian/a.md", "a.md.tmp.x1", ".tme-lock"]) {
      expect(isIgnored(rel), rel).toBe(true);
    }
    expect(isIgnored("W/a.md")).toBe(false);
  });
});
