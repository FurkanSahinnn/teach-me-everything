import { describe, expect, it } from "vitest";
import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import { buildNoteAbsolutePath } from "./note-path";

function note(over: Partial<NoteRecord>): NoteRecord {
  return {
    id: "n0123456789abcdef",
    workspaceId: "w1",
    folderId: null,
    title: "My Note",
    content: "# My Note\n\nbody",
    tags: [],
    wikilinks: [],
    path: "My Note.md",
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

function folder(over: Partial<NoteFolderRecord>): NoteFolderRecord {
  return {
    id: "f1",
    workspaceId: "w1",
    parentId: null,
    name: "Folder",
    path: "Folder",
    createdAt: 0,
    ...over,
  };
}

describe("vault/note-path buildNoteAbsolutePath", () => {
  it("places root notes directly under the vault root with POSIX separator", () => {
    const result = buildNoteAbsolutePath({
      note: note({ title: "Topic" }),
      foldersById: new Map(),
      vaultRoot: "/vault",
    });
    expect(result.absPath).toBe("/vault/Topic.md");
    expect(result.folderPath).toBe("");
    expect(result.parentDir).toBe("/vault");
    expect(result.filename).toBe("Topic.md");
  });

  it("places folder notes under the folder hierarchy", () => {
    const f = folder({ id: "f1", path: "Parent" });
    const result = buildNoteAbsolutePath({
      note: note({ title: "Child", folderId: "f1" }),
      foldersById: new Map([["f1", f]]),
      vaultRoot: "/vault",
    });
    expect(result.absPath).toBe("/vault/Parent/Child.md");
    expect(result.folderPath).toBe("Parent");
    expect(result.parentDir).toBe("/vault/Parent");
  });

  it("daily notes route to Daily/ regardless of the in-Dexie folder name", () => {
    const f = folder({ id: "f1", path: "Günlük" });
    const result = buildNoteAbsolutePath({
      note: note({ title: "Daily-2026-05-17", folderId: "f1" }),
      foldersById: new Map([["f1", f]]),
      vaultRoot: "/vault",
    });
    expect(result.absPath).toBe("/vault/Daily/Daily-2026-05-17.md");
    expect(result.folderPath).toBe("Daily");
  });

  it("preserves Windows-style separator when vault root uses backslashes", () => {
    const result = buildNoteAbsolutePath({
      note: note({ title: "Hello" }),
      foldersById: new Map(),
      vaultRoot: "C:\\vault",
    });
    expect(result.absPath).toBe("C:\\vault\\Hello.md");
  });

  it("walks deep folder paths splitting on POSIX `/`", () => {
    const f = folder({ id: "f1", path: "A/B/C" });
    const result = buildNoteAbsolutePath({
      note: note({ title: "Leaf", folderId: "f1" }),
      foldersById: new Map([["f1", f]]),
      vaultRoot: "/vault",
    });
    expect(result.absPath).toBe("/vault/A/B/C/Leaf.md");
  });

  it("strips NTFS-forbidden chars from the title before joining", () => {
    const result = buildNoteAbsolutePath({
      note: note({ title: "A:B?C" }),
      foldersById: new Map(),
      vaultRoot: "/vault",
    });
    expect(result.absPath).toBe("/vault/A-B-C.md");
  });
});
