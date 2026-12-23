import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  compareManualOrder,
  createNoteSource,
  createSource,
  deleteSource,
  getNoteSourceByNoteId,
  getSource,
  listSources,
  markNoteSourceDirty,
  markNoteSourceSynced,
  reorderSources,
  setEmbeddingStatus,
  setIngestStatus,
  updateSourceReaderView,
} from "./sources";
import { createNote } from "./notes";
import { db } from "./schema";
import { createWorkspace } from "./workspaces";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

it("stores error texts without the key they may quote, since backups contain them", async () => {
  const { id } = await createSource({ workspaceId: "w", type: "pdf", title: "A" });
  await setIngestStatus(id, "error", "401 for Bearer abcdef123456");
  await setEmbeddingStatus(id, "error", { errorMessage: "Incorrect API key: sk-abcdef123456" });
  const source = await getSource(id);
  expect(source?.errorMessage).toBe("401 for Bearer •••");
  expect(source?.embeddingError).toBe("Incorrect API key: •••");
});

it("stores reader settings on the source and does not recreate it after deletion", async () => {
  const first = await createSource({ workspaceId: "w", type: "pdf", title: "A" });
  const second = await createSource({ workspaceId: "w", type: "pdf", title: "B" });
  const pdf = { scale: 1.5, fitMode: "manual", rotation: 90, page: 5 } as const;
  const readingPosition = { scrollTop: 720, anchor: { chunkIndex: 3, offset: 24 } };
  await Promise.all([
    updateSourceReaderView(first.id, { panelWidth: 620, tab: "notes" }),
    updateSourceReaderView(first.id, { mode: "pdf", pdf }),
    updateSourceReaderView(first.id, { readingPosition }),
  ]);
  expect(await getSource(first.id)).toMatchObject({
    readerView: { panelWidth: 620, tab: "notes", mode: "pdf", pdf, readingPosition },
    updatedAt: first.updatedAt,
  });
  expect((await getSource(second.id))?.readerView).toBeUndefined();

  await deleteSource(first.id);
  await updateSourceReaderView(first.id, { panelWidth: 700 });
  expect(await getSource(first.id)).toBeUndefined();
  expect(await getSource(second.id)).toEqual(second);
});

describe("sources repo — manual order", () => {
  it("reorderSources persists positions without bumping updatedAt, and ignores foreign ids", async () => {
    const ws = await createWorkspace({ name: "W", color: "#000", initials: "W" });
    const other = await createWorkspace({ name: "Other", color: "#000", initials: "O" });
    const a = await createSource({ workspaceId: ws.id, type: "md", title: "a" });
    const b = await createSource({ workspaceId: ws.id, type: "md", title: "b" });
    const c = await createSource({ workspaceId: ws.id, type: "md", title: "c" });
    const foreign = await createSource({ workspaceId: other.id, type: "md", title: "x" });

    await reorderSources(ws.id, [c.id, a.id, b.id, foreign.id]);

    const rows = (await listSources(ws.id)).sort(compareManualOrder);
    expect(rows.map((r) => r.id)).toEqual([c.id, a.id, b.id]);
    expect((await getSource(a.id))?.updatedAt).toBe(a.updatedAt);
    expect((await getSource(foreign.id))?.sortOrder).toBeUndefined();
  });

  it("compareManualOrder puts never-positioned sources after positioned ones, newest first", () => {
    const base = { workspaceId: "w", type: "md" as const, title: "", ingestStatus: "ready" as const, updatedAt: 0 };
    const positioned = { ...base, id: "p", sortOrder: 0, createdAt: 1 };
    const newer = { ...base, id: "n", createdAt: 3 };
    const older = { ...base, id: "o", createdAt: 2 };
    expect([older, newer, positioned].sort(compareManualOrder).map((r) => r.id)).toEqual([
      "p",
      "n",
      "o",
    ]);
  });
});

describe("sources repo — Phase 6.9 note-source API", () => {
  it("createNoteSource creates a type=note source linked back to the note via noteId, copying the note's title", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "PH",
    });
    const note = await createNote({
      workspaceId: ws.id,
      content: "# Quantum Field Theory\n\nBody.",
    });

    const source = await createNoteSource({
      noteId: note.id,
      workspaceId: ws.id,
    });

    expect(source.id).toMatch(/^src_/);
    expect(source.type).toBe("note");
    expect(source.noteId).toBe(note.id);
    expect(source.title).toBe("Quantum Field Theory");
    expect(source.workspaceId).toBe(ws.id);
    expect(source.ingestStatus).toBe("ready");
    expect(source.embeddingStatus).toBe("missing");
    expect(source.lastEmbeddedContentHash).toBeUndefined();
    expect(source.lastEmbeddedAt).toBeUndefined();
  });

  it("createNoteSource throws when the linked note is missing", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "PH",
    });
    await expect(
      createNoteSource({ noteId: "note_does_not_exist", workspaceId: ws.id }),
    ).rejects.toThrow(/note .* not found/);
  });

  it("getNoteSourceByNoteId returns the linked source via the noteId index, ignores other sources", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "PH",
    });
    const note = await createNote({
      workspaceId: ws.id,
      content: "# A",
    });
    // Unrelated PDF source — must not be confused with a note-source lookup.
    await createSource({
      workspaceId: ws.id,
      type: "pdf",
      title: "A textbook",
      ingestStatus: "ready",
    });
    const noteSource = await createNoteSource({
      noteId: note.id,
      workspaceId: ws.id,
    });

    const found = await getNoteSourceByNoteId(note.id);
    expect(found?.id).toBe(noteSource.id);
    expect(found?.noteId).toBe(note.id);

    const missing = await getNoteSourceByNoteId("note_never_embedded");
    expect(missing).toBeUndefined();
  });

  it("markNoteSourceSynced writes hash + lastEmbeddedAt and flips embeddingStatus to ready", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "PH",
    });
    const note = await createNote({
      workspaceId: ws.id,
      content: "# Note",
    });
    const source = await createNoteSource({
      noteId: note.id,
      workspaceId: ws.id,
    });

    const before = Date.now();
    await markNoteSourceSynced(source.id, "sha256:abcdef");
    const after = await getSource(source.id);

    expect(after?.lastEmbeddedContentHash).toBe("sha256:abcdef");
    expect(after?.embeddingStatus).toBe("ready");
    expect(after?.lastEmbeddedAt).toBeGreaterThanOrEqual(before);
  });

  it("markNoteSourceDirty clears lastEmbeddedContentHash so the toolbar button flips to dirty", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "PH",
    });
    const note = await createNote({
      workspaceId: ws.id,
      content: "# Note",
    });
    const source = await createNoteSource({
      noteId: note.id,
      workspaceId: ws.id,
    });
    await markNoteSourceSynced(source.id, "sha256:abcdef");
    const synced = await getSource(source.id);
    expect(synced?.lastEmbeddedContentHash).toBe("sha256:abcdef");

    await markNoteSourceDirty(source.id);
    const dirty = await getSource(source.id);
    expect(dirty?.lastEmbeddedContentHash).toBeUndefined();
    // lastEmbeddedAt is intentionally preserved so the "last synced X ago"
    // tooltip can still tell the user when the previous good sync happened.
    expect(dirty?.lastEmbeddedAt).toBeDefined();
  });
});
