// @vitest-environment node
import { it, expect, beforeEach, afterEach, vi } from "vitest";
import { scanFolder, selectFiles, overlaps } from "@/lib/obsidian/scan";
import { db } from "./schema";
import { createWorkspace, deleteWorkspace } from "./workspaces";
import { removableEditedNotes, importVault, undoImport } from "./obsidian";
import { createNote, updateNote, listBacklinks, deleteNote } from "./notes";
import { createNoteSource } from "./sources";

const selection = { excluded: [], attachments: true };
const options = { workspaceId: "ws", linked: false, selection };
const fixture = {
  "Fizik/Giriş.md": "---\naliases: [Işık]\ntags: [ders/fizik]\n---\n# Farklı başlık\n> [!note] Test\n^blok",
  "Kimya/Giriş.md": "Atom",
  "2026-01-23.md": "[[Fizik/Giriş#^blok]] [[Giriş]] [[Işık]] ![[a.png]] [Ek](a.pdf) ![[kayip.png]]\n\x60\x60\x60dataview\nLIST\n\x60\x60\x60",
  "a.png": "png", "a.pdf": "pdf", "b.canvas": "{}", "docs.base":"", ".obsidian/data.md": "skipped", "../outside.md": "bad",
};
async function scan(data: Record<string, string> = fixture) {
  return selectFiles(await scanFolder({
    name: "Kasa", root: "D:/Kasa", skipped: [],
    entries: Object.entries(data).map(([path, content]) => ({
      path, modified: 2, created: 1, size: content.length, read: async () => new Blob([content]),
    })),
  }), selection);
}
beforeEach(async () => {
  await db.delete();
  await db.open();
  await createWorkspace({ name: "test", id: "ws", initials: "T", color: "#000" });
});
afterEach(async () => { vi.restoreAllMocks(); await db.delete(); });

it("previews a read-only selection and reports ambiguity and unsupported files", async () => {
  const result = await scan();
  expect(result.files).toHaveLength(5);
  expect(result.issues.map((i) => i.reason).sort()).toEqual(["ambiguous","bases","canvas","missing"]);
  const filtered = selectFiles({ ...result, issues: [] }, { excluded: ["Kimya"], attachments: false });
  expect(filtered.files.map((f) => f.path)).toEqual(["Fizik/Giriş.md", "2026-01-23.md"]);
  expect(overlaps("D:\\Kasa", "d:/Kasa/other")).toBe(true);
  expect(overlaps("d:/kasa", "D:/Kasalar")).toBe(false);
});

it("preserves titles, metadata, attachments, backlinks and edits across reload, retry and undo", async () => {
  const local = await createNote({workspaceId:"ws",title:"Giriş"});
  const input = await scan();
  const first = await importVault(input, options);
  expect(first.added).toHaveLength(5);
  db.close();
  await db.open();
  const note = (await db.notes.where("workspaceId").equals("ws").toArray()).find((n) => n.path === "Kasa/Fizik/Giriş.md")!;
  expect(note).toMatchObject({ title:"Giriş", content:fixture["Fizik/Giriş.md"], createdAt:1, updatedAt:2 });
  expect((await listBacklinks("ws", "Giriş", note.id)).map(n => n.title)).toEqual(["2026-01-23"]);
  expect(await db.obsidianAssets.count()).toBe(2);
  await updateNote(note.id, {content:"modified"});
  expect((await importVault(input,options)).added).toHaveLength(0);
  await undoImport(first.id);
  expect(await db.notes.count()).toBe(2);
  expect((await db.notes.get(note.id))?.content).toBe("modified");
  expect(await db.notes.get(local.id)).toEqual(local);
  await deleteWorkspace("ws");
  expect(await db.obsidianAssets.count()).toBe(0);
  expect(await db.obsidianVaults.count()).toBe(0);
});

it("detects moves, missing files and changes without permitting edits on linked notes", async () => {
  const opts = { ...options, linked: true };
  const first = await importVault(await scan({"a.md":"hello", "b.md":"world", "c.md":"gone"}), opts);
  const a = (await db.notes.toArray()).find(n=>n.title === "a")!;
  await updateNote(a.id,{content:"overwrite"});
  await deleteNote(a.id);
  expect((await db.notes.get(a.id))?.content).toBe("hello");
  const next = await importVault(await scan({"dir/new.md":"hello","b.md":"changed","d.md":"new"}), { ...opts, refreshId:first.vaultId });
  expect(next.updated).toHaveLength(2);
  expect((await db.notes.get(a.id))?.obsidian?.path).toBe("dir/new.md");
  expect((await db.obsidianVaults.get(first.vaultId))?.missing).toEqual(["c.md"]);
  await undoImport(first.id, { keepCopies: true });
  await updateNote(a.id, { content:"mine" });
  expect((await db.notes.get(a.id))?.content).toBe("mine");
  expect((await db.obsidianVaults.get(first.vaultId))?.root).toBeNull();
});

it("isolates two workspaces connected to the same directory and removes only the disconnected copy", async () => {
  await createWorkspace({ id:"ws2", name:"Second", initials:"S", color:"#000" });
  const opts = { ...options, linked:true };
  const input = await scan({"a.md":"One", "a.pdf":"pdf"});
  const first = await importVault(input,opts);
  await importVault(input,{...opts,workspaceId:"ws2"});
  await importVault(await scan({"a.md":"Two"}),{...opts,refreshId:first.vaultId});
  await undoImport(first.id);
  expect((await db.notes.toArray()).map((n) => [n.workspaceId,n.content])).toEqual([["ws2","One"]]);
  expect(await db.obsidianAssets.count()).toBe(1);
});

it("resumes committed batches after cancellation and quota failure, then undoes the whole run", async () => {
  const input = await scan(Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [i+".md", String(i)])));
  const ctrl = new AbortController();
  await expect(importVault(input, { ...options, signal:ctrl.signal, checkpoint:async n=>{ if(n) ctrl.abort(); } })).rejects.toThrow();
  expect(await db.notes.count()).toBe(48);
  vi.spyOn(db.notes, "bulkPut").mockRejectedValueOnce(new DOMException("full","QuotaExceededError"));
  await expect(importVault(input, options)).rejects.toThrow("full");
  expect(await db.notes.count()).toBe(48);
  const result = await importVault(input, options);
  expect(result.added).toHaveLength(1200);
  expect(await db.notes.count()).toBe(1200);
  expect(await db.obsidianRuns.count()).toBe(1);
  await undoImport(result.id);
  expect(await db.notes.count()).toBe(0);
}, 20000);

// Two runs of one unlinked vault: a, b and c come from the first, d from the
// second. a, b and d are edited afterwards and b is also used as a source.
async function editedRuns() {
  const local = await createNote({ workspaceId: "ws", title: "Yerel" });
  const first = await importVault(await scan({ "a.md": "A", "b.md": "B", "c.md": "C" }), options);
  const later = await importVault(await scan({ "a.md": "A", "b.md": "B", "c.md": "C", "d.md": "D" }), options);
  const notes = await db.notes.toArray();
  const at = (path: string) => notes.find((n) => n.obsidian?.path === path)!;
  for (const path of ["a.md", "b.md", "d.md"]) await updateNote(at(path).id, { content: "edited" });
  await createNoteSource({ noteId: at("b.md").id, workspaceId: "ws" });
  return { local: (await db.notes.get(local.id))!, first, later };
}
const remaining = async () => (await db.notes.toArray()).map((n) => n.obsidian?.path ?? n.title).sort();

it("lists the edited notes of a run that undo removes only when asked, leaving out notes used as sources", async () => {
  const { first, later } = await editedRuns();
  expect((await removableEditedNotes(first.id)).map((n) => n.obsidian?.path)).toEqual(["a.md"]);
  expect((await removableEditedNotes(later.id)).map((n) => n.obsidian?.path)).toEqual(["d.md"]);
  await undoImport(first.id);
  expect(await removableEditedNotes(first.id)).toEqual([]);
});

it("keeps notes edited after import when undoing by default", async () => {
  const { local, first } = await editedRuns();
  await undoImport(first.id);
  expect(await remaining()).toEqual(["Yerel", "a.md", "b.md", "d.md"]);
  expect(await db.notes.get(local.id)).toEqual(local);
  expect((await db.obsidianRuns.get(first.id))?.status).toBe("undone");
});

it("removes notes edited after import when asked, but keeps source-backed and unrelated notes", async () => {
  const { local, first } = await editedRuns();
  await undoImport(first.id, { removeEdited: true });
  expect(await remaining()).toEqual(["Yerel", "b.md", "d.md"]);
  expect(await db.notes.get(local.id)).toEqual(local);
  expect(await db.obsidianVaults.get(first.vaultId)).toBeDefined();
});

async function editedWithAttachment() {
  const run = await importVault(await scan({ "a.md": "![[x.png]]", "x.png": "png" }), options);
  await updateNote((await db.notes.toArray())[0]!.id, { content: "edited ![[x.png]]" });
  return run;
}

it("keeps attachments while an edited note of the vault is retained", async () => {
  await undoImport((await editedWithAttachment()).id);
  expect(await db.notes.count()).toBe(1);
  expect(await db.obsidianAssets.count()).toBe(1);
});

it("deletes attachments and the vault once its edited notes are removed too", async () => {
  await undoImport((await editedWithAttachment()).id, { removeEdited: true });
  expect(await db.notes.count()).toBe(0);
  expect(await db.obsidianAssets.count()).toBe(0);
  expect(await db.obsidianVaults.count()).toBe(0);
  expect(await db.noteFolders.count()).toBe(0);
});
