import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "./schema";
import { createNote, deleteNote } from "./notes";
import { createWorkspace, deleteWorkspace } from "./workspaces";
import { getVaultFile, listVaultFiles, putVaultFile, putVaultWorkspace } from "./vault-files";
import type { VaultFileRecord } from "./types";

const link = (noteId: string, workspaceId: string, root = "/v"): VaultFileRecord => ({
  noteId, workspaceId, root, relPath: "W/a.md", pathKey: "w/a.md", baseHash: "h",
  diskMtimeMs: 1, diskSize: 1, syncedAt: 1, state: "linked", want: "W/a.md",
});

beforeEach(async () => { await db.delete(); await db.open(); });
afterEach(async () => { await db.delete(); });

describe("vault file links", () => {
  it("opens a version 31 database with its notes unchanged", async () => {
    await db.delete();
    const old = new Dexie(db.name);
    old.version(31).stores({ notes: "id, workspaceId, [workspaceId+updatedAt]" });
    await old.open();
    const note = { id: "n1", workspaceId: "w", folderId: null, title: "T", content: "c", tags: [], wikilinks: [], path: "T.md", createdAt: 1, updatedAt: 1 };
    await old.table("notes").add(note);
    old.close();

    await db.open();
    expect(await db.notes.get("n1")).toEqual(note);
    expect(await db.vaultFiles.count()).toBe(0);
  });

  it("lists only the links of one root", async () => {
    await putVaultFile(link("a", "w"));
    await putVaultFile(link("b", "w", "/other"));
    expect((await listVaultFiles("/v")).map((l) => l.noteId)).toEqual(["a"]);
  });

  it("marks the link when the user deletes the note", async () => {
    const note = await createNote({ workspaceId: "w", content: "x" });
    await putVaultFile(link(note.id, "w"));
    await deleteNote(note.id);
    expect((await getVaultFile(note.id))?.deletedAt).toBeTypeOf("number");
  });

  it("drops links and folder choices with their workspace", async () => {
    const ws = await createWorkspace({ name: "W", color: "#000", initials: "W" });
    await putVaultFile(link("a", ws.id));
    await putVaultWorkspace({ workspaceId: ws.id, root: "/v", folder: "W" });
    await deleteWorkspace(ws.id);
    expect(await db.vaultFiles.count()).toBe(0);
    expect(await db.vaultWorkspaces.count()).toBe(0);
  });
});
