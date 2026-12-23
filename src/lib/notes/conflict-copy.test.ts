// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { createNote, listNotesByWorkspace } from "@/lib/db/notes";
import { db } from "@/lib/db/schema";
import { keepConflictCopy } from "./conflict-copy";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe("keepConflictCopy", () => {
  it("stores the other version as a second, marked note and leaves the original", async () => {
    const note = await createNote({ workspaceId: "ws", content: "# Atom\n\nmine" });
    await keepConflictCopy(note.id, "# Atom\n\ntheirs", "other version");
    const rows = await listNotesByWorkspace("ws");
    expect(rows.map((n) => [n.title, n.content])).toHaveLength(2);
    expect(rows.map((n) => [n.title, n.content])).toEqual(
      expect.arrayContaining([
        ["Atom", "# Atom\n\nmine"],
        ["Atom (other version)", "# Atom (other version)\n\ntheirs"],
      ]),
    );
  });
});
