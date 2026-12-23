import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db/schema";
import { createNoteFolder } from "@/lib/db/note-folders";
import { createNote, deleteNote, getNote, listNotesByWorkspace, updateNote } from "@/lib/db/notes";
import { createWorkspace, deleteWorkspace } from "@/lib/db/workspaces";
import { getVaultFile } from "@/lib/db/vault-files";
import { _setVaultFsForTests, VaultUnreachableError } from "./fs-adapter";
import { createFakeFs } from "./fake-fs";
import { createVaultSync } from "./engine";
import type { ConflictPolicy } from "./conflict-policy";

let fs: ReturnType<typeof createFakeFs>;

beforeEach(async () => {
  await db.delete();
  await db.open();
  fs = createFakeFs();
  _setVaultFsForTests(fs.impl);
});
afterEach(async () => {
  _setVaultFsForTests(null);
  await db.delete();
});

const workspace = async (name = "Ders") => (await createWorkspace({ name, color: "#000", initials: "D" })).id;
const sync = (workspaceId: string, policy: ConflictPolicy = "lww", root = "/v") =>
  createVaultSync({ workspaceId, root, getPolicy: () => policy, conflictLabel: () => "conflict" });
const note = (workspaceId: string, content: string, folderId: string | null = null) =>
  createNote({ workspaceId, folderId, content });
const contents = async (workspaceId: string) =>
  (await listNotesByWorkspace(workspaceId)).map((n) => n.content.trim()).sort();

describe("layout on disk", () => {
  it("writes each note into its workspace folder once", async () => {
    const ws = await workspace();
    await note(ws, "# A\nbody");
    const first = await sync(ws).fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/A.md"]);
    expect(fs.read("/v/Ders/A.md")).toBe("# A\nbody\n");
    expect(first.written).toBe(1);
    const second = await sync(ws).fullPass();
    expect(second).toMatchObject({ written: 0, imported: 0, updated: 0 });
    expect(await contents(ws)).toEqual(["# A\nbody"]);
  });

  it("keeps two workspaces with the same note title apart", async () => {
    const one = await workspace("Ders");
    const two = await workspace("ders");
    await note(one, "# A\none");
    await note(two, "# A\ntwo");
    await sync(one).fullPass();
    await sync(two).fullPass();
    await sync(one).fullPass();
    expect(fs.paths()).toHaveLength(2);
    expect(new Set(fs.paths().map((p) => p.split("/")[2]!.toLowerCase())).size).toBe(2);
    expect(await contents(one)).toEqual(["# A\none"]);
    expect(await contents(two)).toEqual(["# A\ntwo"]);
  });

  it("does not move files when the workspace is renamed", async () => {
    const ws = await workspace();
    await note(ws, "# A");
    await sync(ws).fullPass();
    await db.workspaces.update(ws, { name: "Other" });
    await sync(ws).fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/A.md"]);
  });

  it("numbers same-name notes instead of sharing a file", async () => {
    const ws = await workspace();
    await note(ws, "# A\none");
    await note(ws, "# A\ntwo");
    await sync(ws).fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/A (2).md", "/v/Ders/A.md"]);
    expect((await listNotesByWorkspace(ws))).toHaveLength(2);
  });

  it("puts daily notes in Daily/ under the workspace folder", async () => {
    const ws = await workspace();
    await createNote({ workspaceId: ws, title: "Daily-2026-01-31" });
    await sync(ws).fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/Daily/Daily-2026-01-31.md"]);
  });

  it("reports a note it cannot write and carries on", async () => {
    const ws = await workspace();
    await note(ws, "# A");
    await note(ws, "# B");
    const write = fs.impl.writeTextFile;
    _setVaultFsForTests({
      ...fs.impl,
      writeTextFile: async (path, content) => {
        if (path.includes("A.md")) throw new Error("EPERM");
        await write(path, content);
      },
    });
    const report = await sync(ws).fullPass();
    expect(report.errors).toMatchObject([{ title: "A" }]);
    expect(report.errors[0]!.message).toContain("EPERM");
    expect(fs.paths()).toEqual(["/v/Ders/B.md"]);
  });

  it.each([
    "failed to get metadata of path: /v/Ders/A.md with error: Access is denied. (os error 5)",
    "failed to get metadata of path: /v/Ders/A.md with error: The network path was not found. (os error 53)",
    "forbidden path: /v/Ders/A.md",
  ])("does not treat a file it cannot check as absent: %s", async (message) => {
    const ws = await workspace();
    const n = await note(ws, "# A");
    await sync(ws).fullPass();
    // Tauri's `exists` answers false for any error, so only `stat` can tell.
    const refuse = (stat: typeof fs.impl.stat) => async (path: string) => {
      if (path.endsWith("A.md")) throw new Error(message);
      return stat(path);
    };
    _setVaultFsForTests({
      ...fs.impl,
      exists: async (path) => !path.endsWith("A.md") && fs.impl.exists(path),
      stat: refuse(fs.impl.stat),
      lstat: refuse(fs.impl.lstat),
    });
    const report = await sync(ws).fullPass();
    expect(report.detached).toBe(0);
    expect(report.errors).toHaveLength(1);
    expect((await getVaultFile(n.id))?.state).toBe("linked");
  });

  it("stops instead of seeing every file as removed when the folder is unreachable", async () => {
    const ws = await workspace();
    const n = await note(ws, "# A");
    await sync(ws).fullPass();
    fs.del("/v");
    await expect(sync(ws).fullPass()).rejects.toThrow(VaultUnreachableError);
    expect((await getVaultFile(n.id))?.state).toBe("linked");
  });

  it("keeps a folder named .. inside the workspace folder", async () => {
    const ws = await workspace();
    const folder = await createNoteFolder({ workspaceId: ws, name: ".." });
    await note(ws, "# A", folder.id);
    await sync(ws).fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/untitled/A.md"]);
  });

  it("adopts a file an older version exported under the root, without moving it", async () => {
    const ws = await workspace();
    const n = await note(ws, "# A\nbody");
    fs.put("/v/A.md", "# A\r\nbody\r\n");
    await sync(ws).fullPass();
    expect(fs.paths()).toEqual(["/v/A.md"]);
    expect((await getVaultFile(n.id))?.relPath).toBe("A.md");
    expect(await contents(ws)).toEqual(["# A\nbody"]);
  });

  it("leaves a differing old file alone and writes the note to the new place", async () => {
    const ws = await workspace();
    await note(ws, "# A\nnew");
    fs.put("/v/A.md", "# A\nsomething else\n");
    await sync(ws).fullPass();
    expect(fs.read("/v/A.md")).toBe("# A\nsomething else\n");
    expect(fs.read("/v/Ders/A.md")).toBe("# A\nnew\n");
  });

  it("keeps both texts when an unknown file already has the note's name", async () => {
    const ws = await workspace();
    await note(ws, "# A\nmine");
    fs.put("/v/Ders/A.md", "# A\ntheirs\n");
    await sync(ws).fullPass();
    expect(fs.read("/v/Ders/A.md")).toBe("# A\ntheirs\n");
    expect(fs.read("/v/Ders/A (2).md")).toBe("# A\nmine\n");
    expect(await contents(ws)).toEqual(["# A\nmine", "# A\ntheirs"]);
  });
});

describe("changes on either side", () => {
  const setup = async (policy: ConflictPolicy = "lww") => {
    const ws = await workspace();
    const n = await note(ws, "# A\nbase");
    const engine = sync(ws, policy);
    await engine.fullPass();
    return { ws, id: n.id, engine };
  };

  it("writes an app edit to the file", async () => {
    const { id, engine } = await setup();
    await updateNote(id, { content: "# A\nedited" });
    await engine.syncNotes([id]);
    expect(fs.read("/v/Ders/A.md")).toBe("# A\nedited\n");
  });

  it("imports a disk edit and ignores the echo", async () => {
    const { id, engine } = await setup();
    fs.put("/v/Ders/A.md", "# A\nfrom disk\n");
    expect((await engine.handlePaths(["/v/Ders/A.md"])).updated).toBe(1);
    expect((await getNote(id))?.content).toBe("# A\nfrom disk");
    expect(await engine.syncNotes([id])).toMatchObject({ written: 0, updated: 0, conflicts: [] });
  });

  it("does not let re-export overwrite a newer disk edit", async () => {
    const { ws, id } = await setup();
    fs.put("/v/Ders/A.md", "# A\nfrom disk\n");
    await sync(ws).fullPass();
    expect(fs.read("/v/Ders/A.md")).toBe("# A\nfrom disk\n");
    expect((await getNote(id))?.content).toBe("# A\nfrom disk");
  });

  it.each([
    ["disk is newer", Date.now() + 60_000, "# A\ndisk"],
    ["app is newer", 5, "# A\napp"],
  ])("keeps both texts when both sides changed and the %s", async (_n, mtime, winner) => {
    const { ws, id, engine } = await setup();
    await updateNote(id, { content: "# A\napp" });
    fs.put("/v/Ders/A.md", "# A\ndisk\n", mtime);
    const report = await engine.syncNotes([id]);
    expect(report.conflicts).toMatchObject([{ noteId: id, keep: "copy" }]);
    expect((await getNote(id))?.content).toBe(winner);
    expect(fs.read("/v/Ders/A.md")).toBe(`${winner}\n`);
    const all = await listNotesByWorkspace(ws);
    expect(all.map((n) => n.title).sort()).toEqual(["A", "A (conflict)"]);
    const texts = all.map((n) => n.content).join("|");
    expect(texts).toContain("app");
    expect(texts).toContain("disk");
    expect(fs.paths()).toHaveLength(2);
  });

  it.each([
    ["always-disk", "# A\ndisk", "# A\napp"],
    ["always-dexie", "# A\napp", "# A\ndisk"],
  ] as const)("%s applies the choice and can undo it", async (policy, winner, loser) => {
    const { ws, id, engine } = await setup(policy);
    await updateNote(id, { content: "# A\napp" });
    fs.put("/v/Ders/A.md", "# A\ndisk\n");
    const [conflict] = (await engine.syncNotes([id])).conflicts;
    expect(fs.read("/v/Ders/A.md")).toBe(`${winner}\n`);
    expect((await getNote(id))?.content).toBe(winner);
    await engine.undoConflict(conflict!);
    expect(fs.read("/v/Ders/A.md")).toBe(`${loser}\n`);
    expect((await getNote(id))?.content).toBe(loser);
    expect(await listNotesByWorkspace(ws)).toHaveLength(1);
  });

  it("does not empty a note because its file was caught empty", async () => {
    const { id, engine } = await setup();
    fs.put("/v/Ders/A.md", "");
    await engine.handlePaths(["/v/Ders/A.md"]);
    expect((await getNote(id))?.content).toBe("# A\nbase");
  });

  it("decides again when the file changes just before it is overwritten", async () => {
    const { ws, id, engine } = await setup();
    await updateNote(id, { content: "# A\napp" });
    let reads = 0;
    _setVaultFsForTests({
      ...fs.impl,
      readTextFile: async (path) => {
        const text = await fs.impl.readTextFile(path);
        // Someone saves right after sync looked at the file.
        if (path.endsWith("A.md") && (reads += 1) === 1) fs.put(path, "# A\nlate\n", 10);
        return text;
      },
    });
    await updateNote(id, { content: "# A\napp" });
    fs.put("/v/Ders/A.md", "# A\nbase\n");
    await engine.syncNotes([id]);
    const texts = [...(await contents(ws)), ...fs.paths().map((p) => fs.read(p))].join("|");
    expect(texts).toContain("app");
    expect(texts).toContain("late");
  });

  it("decides again when the note is edited while its file is being imported", async () => {
    const { ws, id, engine } = await setup();
    let edited = false;
    _setVaultFsForTests({
      ...fs.impl,
      readTextFile: async (path) => {
        const text = await fs.impl.readTextFile(path);
        if (!edited) {
          edited = true;
          await updateNote(id, { content: "# A\ntyped meanwhile" });
        }
        return text;
      },
    });
    fs.put("/v/Ders/A.md", "# A\nfrom disk\n");
    await engine.syncNotes([id]);
    const texts = (await contents(ws)).join("|");
    expect(texts).toContain("typed meanwhile");
    expect(texts).toContain("from disk");
  });

  it("imports a new file, with its folder and its file name as title", async () => {
    const ws = await workspace();
    const folder = await createNoteFolder({ workspaceId: ws, name: "Sub" });
    const engine = sync(ws);
    await engine.fullPass();
    fs.put("/v/Ders/Sub/Found.md", "text\n"); // no heading: the first line is the title
    expect((await engine.handlePaths(["/v/Ders/Sub/Found.md"])).imported).toBe(1);
    expect(await listNotesByWorkspace(ws)).toMatchObject([{ title: "text", folderId: folder.id }]);
    await engine.fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/Sub/Found.md"]);
  });

  it("ignores files outside the workspace folder and in dot folders", async () => {
    const ws = await workspace();
    const engine = sync(ws);
    await engine.fullPass();
    fs.put("/v/loose.md", "x");
    fs.put("/v/Ders/.trash/old.md", "y");
    await engine.handlePaths(["/v/loose.md", "/v/Ders/.trash/old.md"]);
    await engine.fullPass();
    expect(await listNotesByWorkspace(ws)).toEqual([]);
  });
});

describe("files removed or moved outside the app", () => {
  const setup = async () => {
    const ws = await workspace();
    const folder = await createNoteFolder({ workspaceId: ws, name: "Sub" });
    const a = await note(ws, "# A\nalpha", folder.id);
    const b = await note(ws, "# B\nbeta", folder.id);
    const engine = sync(ws);
    await engine.fullPass();
    return { ws, a: a.id, b: b.id, engine };
  };

  it("keeps the note and does not recreate the file until the note changes", async () => {
    const { a, engine } = await setup();
    fs.del("/v/Ders/Sub/A.md");
    expect((await engine.handlePaths(["/v/Ders/Sub/A.md"])).detached).toBe(1);
    await engine.fullPass();
    expect(await getNote(a)).toBeDefined();
    expect(fs.has("/v/Ders/Sub/A.md")).toBe(false);
    await updateNote(a, { content: "# A\nagain" });
    await engine.syncNotes([a]);
    expect(fs.read("/v/Ders/Sub/A.md")).toBe("# A\nagain\n");
  });

  it("settles in one full pass when a removed file's note was also edited", async () => {
    const { a, engine } = await setup();
    fs.del("/v/Ders/Sub/A.md");
    await updateNote(a, { content: "# A\nnewer" });
    expect(await engine.fullPass()).toMatchObject({ written: 1, detached: 0 });
    expect(await engine.fullPass()).toMatchObject({ written: 0, detached: 0 });
  });

  it("counts a removed folder once and keeps every note", async () => {
    const { ws, engine } = await setup();
    fs.del("/v/Ders/Sub");
    expect((await engine.handlePaths(["/v/Ders/Sub"])).detached).toBe(2);
    expect(await listNotesByWorkspace(ws)).toHaveLength(2);
  });

  it.each([
    ["old path first", ["/v/Ders/Sub/A.md", "/v/Ders/Sub/Renamed.md"]],
    ["new path first", ["/v/Ders/Sub/Renamed.md", "/v/Ders/Sub/A.md"]],
  ])("follows a rename in one batch, %s", async (_n, paths) => {
    const { ws, a, engine } = await setup();
    fs.move("/v/Ders/Sub/A.md", "/v/Ders/Sub/Renamed.md");
    await engine.handlePaths(paths);
    expect(await listNotesByWorkspace(ws)).toHaveLength(2);
    expect((await getVaultFile(a))?.relPath).toBe("Ders/Sub/Renamed.md");
    await engine.fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/Sub/B.md", "/v/Ders/Sub/Renamed.md"]);
  });

  it("follows a rename split across two batches", async () => {
    const { ws, a, engine } = await setup();
    fs.move("/v/Ders/Sub/A.md", "/v/Ders/Moved.md");
    await engine.handlePaths(["/v/Ders/Sub/A.md"]);
    await engine.handlePaths(["/v/Ders/Moved.md"]);
    expect(await listNotesByWorkspace(ws)).toHaveLength(2);
    expect(await getVaultFile(a)).toMatchObject({ relPath: "Ders/Moved.md", state: "linked" });
  });

  it("follows a renamed folder", async () => {
    const { ws, engine } = await setup();
    fs.move("/v/Ders/Sub/A.md", "/v/Ders/New/A.md");
    fs.move("/v/Ders/Sub/B.md", "/v/Ders/New/B.md");
    fs.del("/v/Ders/Sub");
    await engine.handlePaths(["/v/Ders/Sub", "/v/Ders/New"]);
    await engine.fullPass();
    expect(await listNotesByWorkspace(ws)).toHaveLength(2);
    expect(fs.paths()).toEqual(["/v/Ders/New/A.md", "/v/Ders/New/B.md"]);
  });

  it("follows a rename made while the app was closed", async () => {
    const { ws, a } = await setup();
    fs.move("/v/Ders/Sub/A.md", "/v/Ders/Sub/Z.md");
    await sync(ws).fullPass();
    expect(await listNotesByWorkspace(ws)).toHaveLength(2);
    expect((await getVaultFile(a))?.relPath).toBe("Ders/Sub/Z.md");
  });
});

describe("links and junctions below the root", () => {
  const setup = async () => {
    const ws = await workspace();
    const folder = await createNoteFolder({ workspaceId: ws, name: "Notlar" });
    const n = await note(ws, "# A\nalpha", folder.id);
    const engine = sync(ws);
    await engine.fullPass();
    fs.put("/outside/secret.md", "secret\n");
    return { ws, id: n.id, folder: folder.id, engine };
  };
  const untouched = () => expect(fs.paths().filter((p) => p.startsWith("/outside/"))).toEqual(["/outside/secret.md"]);

  it("does not import through a linked directory", async () => {
    const { ws, engine } = await setup();
    fs.link("/v/Ders/link", "/outside");
    const report = await engine.handlePaths(["/v/Ders/link"]);
    expect(report.imported).toBe(0);
    expect(report.errors[0]).toMatchObject({ title: "Ders/link", code: "link" });
    await engine.handlePaths(["/v/Ders/link/secret.md"]);
    await engine.fullPass();
    expect(await listNotesByWorkspace(ws)).toHaveLength(1);
    untouched();
  });

  it("does not import a linked file", async () => {
    const { ws, engine } = await setup();
    fs.link("/v/Ders/evil.md", "/outside/secret.md");
    expect((await engine.handlePaths(["/v/Ders/evil.md"])).imported).toBe(0);
    await engine.fullPass();
    expect(await listNotesByWorkspace(ws)).toHaveLength(1);
  });

  it("never reads a linked note file as changed or gone, nor writes through it", async () => {
    const { id, engine } = await setup();
    fs.link("/v/Ders/Notlar/A.md", "/outside/secret.md");
    await updateNote(id, { content: "# A\nedited" });
    const report = await engine.handlePaths(["/v/Ders/Notlar/A.md"]);
    await engine.syncNotes([id]);
    expect(report.detached).toBe(0);
    expect((await getNote(id))?.content).toBe("# A\nedited");
    expect((await db.notes.toArray()).map((n) => n.content).join()).not.toContain("secret");
    expect(fs.read("/outside/secret.md")).toBe("secret\n");
  });

  it("leaves a note alone when its folder was replaced by a link", async () => {
    const { ws, id, folder, engine } = await setup();
    const record = await getVaultFile(id);
    fs.link("/v/Ders/Notlar", "/outside");
    await note(ws, "# B\nbeta", folder);
    const report = await engine.fullPass();
    expect(report).toMatchObject({ written: 0, detached: 0, imported: 0 });
    expect(report.errors.map((e) => e.title).sort()).toEqual(["A", "B"]);
    expect((await getNote(id))?.content).toBe("# A\nalpha");
    expect(await getVaultFile(id)).toEqual(record);
    await updateNote(id, { content: "# A\nedited" });
    await engine.syncNotes([id]);
    await deleteNote(id);
    await engine.syncNotes([id]);
    untouched();
    expect(fs.read("/outside/secret.md")).toBe("secret\n");
  });

  it("does not move a deleted note's file through a linked trash folder", async () => {
    const { id, engine } = await setup();
    fs.link("/v/Ders/.trash", "/outside");
    await deleteNote(id);
    expect((await engine.syncNotes([id])).errors).toHaveLength(1);
    expect(fs.has("/v/Ders/Notlar/A.md")).toBe(true);
    untouched();
  });

  it("syncs normally when the chosen root itself is a link", async () => {
    fs.link("/root-link", "/real");
    const ws = await workspace();
    await note(ws, "# A");
    expect((await sync(ws, "lww", "/root-link").fullPass()).written).toBe(1);
    expect(fs.has("/real/Ders/A.md")).toBe(true);
  });
});

describe("changes of name and deletion in the app", () => {
  const setup = async () => {
    const ws = await workspace();
    const n = await note(ws, "# A\nalpha");
    const engine = sync(ws);
    await engine.fullPass();
    return { ws, id: n.id, engine };
  };

  it("renames the file with the title without clobbering another", async () => {
    const { id, engine } = await setup();
    fs.put("/v/Ders/B.md", "someone else\n");
    await updateNote(id, { content: "# B\nalpha" });
    await engine.syncNotes([id]);
    expect(fs.read("/v/Ders/B.md")).toBe("someone else\n");
    expect(fs.read("/v/Ders/B (2).md")).toBe("# B\nalpha\n");
    expect(fs.has("/v/Ders/A.md")).toBe(false);
  });

  it("moves the file when the note changes folder", async () => {
    const { ws, id, engine } = await setup();
    const folder = await createNoteFolder({ workspaceId: ws, name: "Sub" });
    await updateNote(id, { folderId: folder.id });
    await engine.syncNotes([id]);
    expect(fs.paths()).toEqual(["/v/Ders/Sub/A.md"]);
  });

  it("moves a deleted note's unchanged file to the trash", async () => {
    const { id, engine } = await setup();
    await deleteNote(id);
    await engine.syncNotes([id]);
    expect(fs.paths()).toEqual(["/v/Ders/.trash/A.md"]);
    expect(await getVaultFile(id)).toBeUndefined();
  });

  it("leaves a deleted note's file in place when it changed on disk", async () => {
    const { id, engine } = await setup();
    fs.put("/v/Ders/A.md", "edited outside\n");
    await deleteNote(id);
    expect((await engine.syncNotes([id])).kept).toBe(1);
    expect(fs.paths()).toEqual(["/v/Ders/A.md"]);
    expect(await getVaultFile(id)).toBeUndefined();
  });

  it("does not trash the files of notes that are merely gone", async () => {
    const { ws } = await setup();
    await db.notes.clear();
    await sync(ws).fullPass();
    expect(fs.paths()).toEqual(["/v/Ders/A.md"]);
  });

  it("starts links fresh under a new root and keeps the old files", async () => {
    const { ws } = await setup();
    await sync(ws, "lww", "/other").fullPass();
    expect(fs.paths()).toEqual(["/other/Ders/A.md", "/v/Ders/A.md"]);
  });

  it("leaves no folder choice behind for a deleted workspace", async () => {
    const { ws } = await setup();
    await deleteWorkspace(ws);
    await sync(ws).fullPass();
    expect(await db.vaultWorkspaces.count()).toBe(0);
  });

  it("skips Obsidian notes", async () => {
    const { ws, id } = await setup();
    await db.notes.update(id, { obsidian: { linked: true } as never });
    const before = fs.paths();
    await sync(ws).fullPass();
    expect(fs.paths()).toEqual(before);
  });
});
