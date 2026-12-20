import { expect, it } from "vitest";
import { LocalIndex, notePassages } from "./search";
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

it("skips YAML properties on request and keeps the note's own line numbers", () => {
  const withProps = note("Fizik/Not.md", "---\ntags: [gizli]\nsecret: PROPS_PRIVATE\n---\n# Ders\n\nFoton enerjisi");
  const passages = notePassages(withProps, { skipFrontmatter: true });
  expect(passages).toEqual([
    { id: "Fizik/Not.md", path: "Fizik/Not.md", line: 4, text: "# Ders" },
    { id: "Fizik/Not.md", path: "Fizik/Not.md", line: 6, text: "Foton enerjisi" },
  ]);
  expect(JSON.stringify(passages)).not.toContain("PROPS_PRIVATE");
  expect(notePassages(withProps)[0]?.text).toContain("PROPS_PRIVATE");
});

it("keeps an unclosed leading rule as text, since it is not a properties block", () => {
  const passages = notePassages(note("A.md", "---\nFoton"), { skipFrontmatter: true });
  expect(passages).toEqual([{ id: "A.md", path: "A.md", line: 0, text: "---\nFoton" }]);
});

it("uses the note's own path for notes that did not come from a vault", () => {
  const local: NoteRecord = { ...note("x", "Foton"), path: "Ders/Not" };
  delete local.obsidian;
  expect(notePassages(local)).toEqual([{ id: "x", path: "Ders/Not", line: 0, text: "Foton" }]);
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
