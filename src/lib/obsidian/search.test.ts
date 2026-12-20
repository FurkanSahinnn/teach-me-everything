import { expect, it } from "vitest";
import { LocalIndex } from "./search";
import type { NoteRecord } from "@/lib/db/types";

const scope = { vaultId: "v", folder: "Fizik", ids: [] };
const note = (path: string, content: string): NoteRecord => ({
  id: path, title: path, path, content, workspaceId: "ws", createdAt: 1, updatedAt: 2,
  folderId: null, tags: [], wikilinks: [], obsidian: {
    path, vaultId: "v", linked: true, runId: "r", hash: "x", aliases: [], refs: [],
  },
});
const notes = [note("Fizik/Not.md", "# Ders\n\nFoton enerjisi"), note("Kimya/X.md", "Foton gizli")];

it("returns only passages from the chosen folder, with their 0-based starting line", () => {
  const hits = new LocalIndex().search(notes, scope, "Foton nedir?");
  expect(hits).toEqual([{ id: "Fizik/Not.md", path: "Fizik/Not.md", line: 2, text: "Foton enerjisi" }]);
});

it("never returns old passages after edits, scope changes, missing files or deletion", () => {
  const index = new LocalIndex();
  expect(index.search(notes, { ...scope, folder: "" }, "Foton")).toHaveLength(2);
  expect(index.search(notes, { ...scope, folder: "", ids: [notes[1]!.id] }, "Foton")[0]?.text).toContain("gizli");
  expect(index.search(notes, { ...scope, vaultId: "other" }, "Foton")).toEqual([]);
  const edit = note("Fizik/Not.md", "Başka bir konu");
  expect(index.search([edit], scope, "Foton")).toEqual([]);
  edit.obsidian!.missing = true;
  expect(index.search([edit], scope, "konu")).toEqual([]);
  expect(index.search([], scope, "Foton")).toEqual([]);
});
