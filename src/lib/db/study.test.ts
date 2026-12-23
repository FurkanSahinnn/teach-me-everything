import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bulkAddChunks } from "./chunks";
import { createSource } from "./sources";
import {
  createCurriculum,
  createLessonNote,
  createStudyJournalEntry,
  getCurriculum,
  getLessonNote,
  listCurriculumItems,
  listCurriculaByWorkspace,
  listLessonNotesByWorkspace,
  listStudyJournalEntries,
  setCurriculumItemStatus,
  createDraftCurriculumForWorkspace,
  createDraftLessonNoteForItem,
  updateLessonNote,
  activateCurriculum,
  deleteCurriculum,
  deleteLessonNote,
  describeCurriculumDeletion,
  moveCurriculumItem,
  openLessonNote,
  removeCurriculumItem,
  renameCurriculumItem,
} from "./study";
import { createWorkspace, deleteWorkspace } from "./workspaces";
import { db } from "./schema";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

describe("study repos", () => {
  it("creates a curriculum with ordered items and lists it by workspace", async () => {
    const ws = await createWorkspace({
      name: "AI",
      color: "#000",
      initials: "AI",
    });
    const src = await createSource({
      workspaceId: ws.id,
      type: "pdf",
      title: "notes.pdf",
    });
    const [chunk] = await bulkAddChunks([
      {
        workspaceId: ws.id,
        sourceId: src.id,
        index: 0,
        text: "Transformers use attention.",
        tokenCount: 4,
      },
    ]);

    const created = await createCurriculum({
      workspaceId: ws.id,
      title: "AI foundations",
      goal: "Read the notes",
      level: "beginner",
      sourceIds: [src.id],
      items: [
        {
          title: "Attention",
          objective: "Explain self-attention.",
          sourceRefs: [{ sourceId: src.id, chunkIds: [chunk!.id] }],
          prerequisites: [],
          estimatedMinutes: 30,
        },
        {
          title: "Transformers",
          objective: "Connect attention to blocks.",
          sourceRefs: [{ sourceId: src.id, chunkIds: [chunk!.id] }],
          prerequisites: ["Attention"],
          estimatedMinutes: 45,
        },
      ],
    });

    expect(created.items).toHaveLength(2);
    expect(created.items[0]?.order).toBe(0);
    expect(created.items[0]?.status).toBe("not_started");
    expect(await getCurriculum(created.curriculum.id)).toMatchObject({
      title: "AI foundations",
      status: "draft",
    });
    expect(await listCurriculaByWorkspace(ws.id)).toHaveLength(1);
    expect((await listCurriculumItems(created.curriculum.id))[1]?.title).toBe(
      "Transformers",
    );
  });

  it("updates item status and persists lesson notes plus journal entries", async () => {
    const ws = await createWorkspace({
      name: "Math",
      color: "#000",
      initials: "M",
    });
    const created = await createCurriculum({
      workspaceId: ws.id,
      title: "Linear algebra",
      sourceIds: [],
      items: [
        {
          title: "Eigenvectors",
          objective: "Explain eigenvectors.",
          sourceRefs: [{ sourceId: "src_external" }],
          prerequisites: [],
          estimatedMinutes: 25,
        },
      ],
    });
    const item = created.items[0]!;

    await setCurriculumItemStatus(item.id, "active");
    expect((await listCurriculumItems(created.curriculum.id))[0]?.status).toBe(
      "active",
    );

    const note = await createLessonNote({
      workspaceId: ws.id,
      curriculumItemId: item.id,
      title: "Eigenvectors",
      contentMarkdown: "## Eigenvectors\n\nThey keep direction. [§src_external]",
      sourceRefs: [{ sourceId: "src_external" }],
      generationPromptVersion: "lesson-note-v1",
      modelId: "claude-sonnet-4-6",
      usage: { inputTokens: 100, outputTokens: 40 },
      status: "ready",
    });

    await createStudyJournalEntry({
      workspaceId: ws.id,
      lessonNoteId: note.id,
      question: "What stays fixed?",
      answerMarkdown: "Direction stays fixed.",
      sourceRefs: [{ sourceId: "src_external" }],
      tags: ["linear-algebra"],
    });

    expect((await getLessonNote(note.id))?.status).toBe("ready");
    expect(await listLessonNotesByWorkspace(ws.id)).toHaveLength(1);
    const entries = await listStudyJournalEntries(ws.id);
    expect(entries[0]).toMatchObject({
      lessonNoteId: note.id,
      question: "What stays fixed?",
    });
  });

  it("deleteWorkspace cascades guided-study records", async () => {
    const ws = await createWorkspace({
      name: "Delete me",
      color: "#000",
      initials: "D",
    });
    const created = await createCurriculum({
      workspaceId: ws.id,
      title: "Path",
      sourceIds: [],
      items: [
        {
          title: "Topic",
          objective: "Learn it",
          sourceRefs: [{ sourceId: "s" }],
          prerequisites: [],
          estimatedMinutes: 10,
        },
      ],
    });
    const note = await createLessonNote({
      workspaceId: ws.id,
      curriculumItemId: created.items[0]!.id,
      title: "Topic",
      contentMarkdown: "Body",
      sourceRefs: [{ sourceId: "s" }],
      generationPromptVersion: "lesson-note-v1",
      modelId: "model",
      status: "ready",
    });
    await createStudyJournalEntry({
      workspaceId: ws.id,
      lessonNoteId: note.id,
      question: "Q",
      answerMarkdown: "A",
      sourceRefs: [{ sourceId: "s" }],
      tags: [],
    });

    await deleteWorkspace(ws.id);

    expect(await db.curricula.where("workspaceId").equals(ws.id).count()).toBe(0);
    expect(await db.curriculumItems.where("workspaceId").equals(ws.id).count()).toBe(0);
    expect(await db.lessonNotes.where("workspaceId").equals(ws.id).count()).toBe(0);
    expect(await db.studyJournalEntries.where("workspaceId").equals(ws.id).count()).toBe(0);
  });

  it("creates a deterministic draft curriculum from ready sources and chunks", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "P",
    });
    const source = await createSource({
      workspaceId: ws.id,
      type: "pdf",
      title: "QM notes",
      ingestStatus: "ready",
    });
    const chunks = await bulkAddChunks([
      {
        workspaceId: ws.id,
        sourceId: source.id,
        index: 0,
        text: "Wave functions represent states.",
        tokenCount: 4,
        section: "Wave functions",
      },
      {
        workspaceId: ws.id,
        sourceId: source.id,
        index: 1,
        text: "Uncertainty links position and momentum.",
        tokenCount: 5,
        section: "Uncertainty principle",
      },
    ]);

    const created = await createDraftCurriculumForWorkspace(ws.id);

    expect(created.curriculum.title).toBe("Physics curriculum");
    expect(created.curriculum.sourceIds).toEqual([source.id]);
    expect(created.items.map((item) => item.title)).toEqual([
      "Wave functions",
      "Uncertainty principle",
    ]);
    expect(created.items[0]?.sourceRefs).toEqual([
      { sourceId: source.id, chunkIds: [chunks[0]!.id], section: "Wave functions" },
    ]);
  });

  it("creates a draft curriculum from only selected ready sources", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "P",
    });
    const sourceA = await createSource({
      workspaceId: ws.id,
      type: "pdf",
      title: "QM notes",
      ingestStatus: "ready",
    });
    const sourceB = await createSource({
      workspaceId: ws.id,
      type: "pdf",
      title: "Thermo notes",
      ingestStatus: "ready",
    });
    const chunks = await bulkAddChunks([
      {
        workspaceId: ws.id,
        sourceId: sourceA.id,
        index: 0,
        text: "Wave functions represent states.",
        tokenCount: 4,
        section: "Wave functions",
      },
      {
        workspaceId: ws.id,
        sourceId: sourceB.id,
        index: 0,
        text: "Entropy measures microstate uncertainty.",
        tokenCount: 5,
        section: "Entropy",
      },
    ]);

    const created = await createDraftCurriculumForWorkspace(ws.id, {
      sourceIds: [sourceB.id],
    });

    expect(created.curriculum.sourceIds).toEqual([sourceB.id]);
    expect(created.items.map((item) => item.title)).toEqual(["Entropy"]);
    expect(created.items[0]?.sourceRefs).toEqual([
      { sourceId: sourceB.id, chunkIds: [chunks[1]!.id], section: "Entropy" },
    ]);
  });

  it("creates or reuses a deterministic lesson note for a curriculum item", async () => {
    const ws = await createWorkspace({
      name: "Physics",
      color: "#000",
      initials: "P",
    });
    const source = await createSource({
      workspaceId: ws.id,
      type: "pdf",
      title: "QM notes",
      ingestStatus: "ready",
    });
    const [chunk] = await bulkAddChunks([
      {
        workspaceId: ws.id,
        sourceId: source.id,
        index: 0,
        text: "Wave functions represent states.",
        tokenCount: 4,
        section: "Wave functions",
      },
    ]);
    const curriculum = await createCurriculum({
      workspaceId: ws.id,
      title: "Physics curriculum",
      sourceIds: [source.id],
      items: [
        {
          title: "Wave functions",
          objective: "Explain state representation.",
          sourceRefs: [
            { sourceId: source.id, chunkIds: [chunk!.id], section: "Wave functions" },
          ],
          prerequisites: [],
          estimatedMinutes: 20,
        },
      ],
    });

    const first = await createDraftLessonNoteForItem(curriculum.items[0]!.id);
    const second = await createDraftLessonNoteForItem(curriculum.items[0]!.id);

    expect(first.id).toBe(second.id);
    expect(first.status).toBe("ready");
    expect(first.contentMarkdown).toContain("# Wave functions");
    expect(first.contentMarkdown).toContain("## Goal");
    expect(first.contentMarkdown).toContain("## What to learn");
    expect(first.contentMarkdown).toContain("## Check yourself");
    expect(first.contentMarkdown).toContain("Explain state representation.");
    expect(first.contentMarkdown).toContain(`[§${chunk!.id}]`);
    expect(first.sourceRefs).toEqual([
      { sourceId: source.id, chunkIds: [chunk!.id], section: "Wave functions" },
    ]);
  });

  it("updateLessonNote patches contentMarkdown and advances updatedAt", async () => {
    const ws = await createWorkspace({ name: "W", color: "#000", initials: "W" });
    const note = await createLessonNote({
      workspaceId: ws.id,
      curriculumItemId: "ci_test",
      title: "Initial",
      contentMarkdown: "Initial body",
      sourceRefs: [{ sourceId: "src_a" }],
      generationPromptVersion: "draft-v1",
      modelId: "local-draft",
    });
    const beforeUpdatedAt = note.updatedAt;
    // Sleep a tick so Date.now() definitely advances even on fast machines.
    await new Promise((resolve) => setTimeout(resolve, 5));

    await updateLessonNote(note.id, { contentMarkdown: "Edited body" });
    const after = await getLessonNote(note.id);

    expect(after?.contentMarkdown).toBe("Edited body");
    expect(after?.title).toBe("Initial");
    expect((after?.updatedAt ?? 0) > beforeUpdatedAt).toBe(true);
  });

  it("updateLessonNote ignores undefined fields and supports full overwrite", async () => {
    const ws = await createWorkspace({ name: "W", color: "#000", initials: "W" });
    const note = await createLessonNote({
      workspaceId: ws.id,
      curriculumItemId: "ci_test",
      title: "Initial",
      contentMarkdown: "Initial body",
      sourceRefs: [{ sourceId: "src_a" }],
      generationPromptVersion: "draft-v1",
      modelId: "local-draft",
    });

    await updateLessonNote(note.id, {
      title: "Renamed",
      contentMarkdown: "New body",
      sourceRefs: [{ sourceId: "src_b", chunkIds: ["ck_1"] }],
      generationPromptVersion: "lesson-note-v1",
      modelId: "claude-sonnet-4-6",
      status: "ready",
      usage: { inputTokens: 10, outputTokens: 20 },
    });
    const after = await getLessonNote(note.id);

    expect(after?.title).toBe("Renamed");
    expect(after?.contentMarkdown).toBe("New body");
    expect(after?.sourceRefs).toEqual([
      { sourceId: "src_b", chunkIds: ["ck_1"] },
    ]);
    expect(after?.modelId).toBe("claude-sonnet-4-6");
    expect(after?.status).toBe("ready");
    expect(after?.usage?.inputTokens).toBe(10);
  });
});

async function seedPlan(titles = ["One", "Two", "Three"]) {
  const ws = await createWorkspace({ name: "Physics", color: "#000", initials: "PH" });
  const src = await createSource({ workspaceId: ws.id, type: "pdf", title: "waves.pdf" });
  const [chunk] = await bulkAddChunks([
    { workspaceId: ws.id, sourceId: src.id, index: 0, text: "Waves carry energy.", tokenCount: 4 },
  ]);
  const created = await createCurriculum({
    workspaceId: ws.id,
    title: "Waves plan",
    sourceIds: [src.id],
    items: titles.map((title, index) => ({
      title,
      objective: `Learn ${title}.`,
      sourceRefs: [{ sourceId: src.id, chunkIds: [chunk!.id] }],
      prerequisites: index > 0 ? [titles[index - 1]!] : [],
      estimatedMinutes: 20,
    })),
  });
  return { ws, src, ...created };
}

const titlesOf = async (curriculumId: string) =>
  (await listCurriculumItems(curriculumId)).map((item) => item.title);

describe("reviewing a study plan", () => {
  it("accepts a draft plan", async () => {
    const { curriculum } = await seedPlan();
    await activateCurriculum(curriculum.id);
    expect((await getCurriculum(curriculum.id))?.status).toBe("active");
  });

  it("moves a lesson up and down and ignores moves past either end", async () => {
    const { curriculum, items } = await seedPlan();
    await moveCurriculumItem(items[2]!.id, "up");
    expect(await titlesOf(curriculum.id)).toEqual(["One", "Three", "Two"]);
    await moveCurriculumItem(items[0]!.id, "up");
    await moveCurriculumItem(items[1]!.id, "down");
    expect(await titlesOf(curriculum.id)).toEqual(["One", "Three", "Two"]);
  });

  it("renames a lesson together with its note and the prerequisites naming it", async () => {
    const { curriculum, items } = await seedPlan();
    const note = await createDraftLessonNoteForItem(items[0]!.id);
    await renameCurriculumItem(items[0]!.id, "  First  ");
    const after = await listCurriculumItems(curriculum.id);
    expect(after[0]?.title).toBe("First");
    expect(after[1]?.prerequisites).toEqual(["First"]);
    const renamed = await getLessonNote(note.id);
    expect(renamed?.title).toBe("First");
    // Renaming is not writing: the outline stays disposable.
    expect(renamed?.updatedAt).toBe(renamed?.createdAt);
  });

  it("rejects an empty lesson name", async () => {
    const { curriculum, items } = await seedPlan();
    await expect(renameCurriculumItem(items[0]!.id, "   ")).rejects.toThrow();
    expect(await titlesOf(curriculum.id)).toEqual(["One", "Two", "Three"]);
  });

  it("removes a lesson, renumbers the rest and keeps a note the user edited", async () => {
    const { ws, curriculum, items } = await seedPlan();
    const written = await createDraftLessonNoteForItem(items[1]!.id);
    await new Promise((resolve) => setTimeout(resolve, 2));
    await updateLessonNote(written.id, { contentMarkdown: "My own words" });
    await removeCurriculumItem(items[1]!.id);
    const after = await listCurriculumItems(curriculum.id);
    expect(after.map((i) => [i.title, i.order])).toEqual([["One", 0], ["Three", 1]]);
    expect(after[1]?.prerequisites).toEqual([]);
    expect((await listLessonNotesByWorkspace(ws.id)).map((n) => n.id)).toEqual([written.id]);
  });
});

describe("deleting a study plan", () => {
  it("says what goes, then deletes the plan and untouched outlines but keeps written notes", async () => {
    const { ws, curriculum, items } = await seedPlan();
    await createDraftLessonNoteForItem(items[0]!.id);
    const asked = await createDraftLessonNoteForItem(items[1]!.id);
    await createStudyJournalEntry({
      workspaceId: ws.id,
      lessonNoteId: asked.id,
      question: "Why?",
      answerMarkdown: "Because.",
      sourceRefs: [],
      tags: [],
    });

    expect(await describeCurriculumDeletion(curriculum.id)).toEqual({
      lessons: 3,
      droppedOutlines: 1,
      keptNotes: 1,
    });
    await deleteCurriculum(curriculum.id);

    expect(await getCurriculum(curriculum.id)).toBeUndefined();
    expect(await listCurriculumItems(curriculum.id)).toEqual([]);
    expect((await listLessonNotesByWorkspace(ws.id)).map((n) => n.id)).toEqual([asked.id]);
    expect(await listStudyJournalEntries(ws.id)).toHaveLength(1);
  });

  it("deletes a single saved note", async () => {
    const { ws, items } = await seedPlan();
    const note = await createDraftLessonNoteForItem(items[0]!.id);
    await deleteLessonNote(note.id);
    expect(await listLessonNotesByWorkspace(ws.id)).toEqual([]);
  });
});

describe("opening a lesson", () => {
  it("marks the lesson as started and reuses one note even when clicked twice", async () => {
    const { ws, curriculum, items } = await seedPlan();
    const [first, second] = await Promise.all([
      openLessonNote(items[0]!.id),
      openLessonNote(items[0]!.id),
    ]);
    expect(second.id).toBe(first.id);
    expect(await listLessonNotesByWorkspace(ws.id)).toHaveLength(1);
    expect((await listCurriculumItems(curriculum.id))[0]?.status).toBe("active");
  });

  it("does not reopen a finished lesson", async () => {
    const { curriculum, items } = await seedPlan();
    await setCurriculumItemStatus(items[0]!.id, "done");
    await openLessonNote(items[0]!.id);
    expect((await listCurriculumItems(curriculum.id))[0]?.status).toBe("done");
  });

  it("writes the outline in Turkish for a Turkish user", async () => {
    const { items } = await seedPlan();
    const note = await openLessonNote(items[0]!.id, "tr");
    expect(note.contentMarkdown).toContain("## Amaç");
    expect(note.contentMarkdown).toContain("## Önemli bölümler");
    expect(note.contentMarkdown).not.toContain("## Goal");
  });
});

describe("quick study plan", () => {
  it("gives every chosen source lessons, even when the first has many sections", async () => {
    const ws = await createWorkspace({ name: "Ders", color: "#000", initials: "DE" });
    const big = await createSource({ workspaceId: ws.id, type: "pdf", title: "big.pdf" });
    await new Promise((resolve) => setTimeout(resolve, 2));
    const small = await createSource({ workspaceId: ws.id, type: "pdf", title: "small.pdf" });
    for (const source of [big, small]) {
      await db.sources.update(source.id, { ingestStatus: "ready" });
    }
    await bulkAddChunks([
      ...Array.from({ length: 12 }, (_, index) => ({
        workspaceId: ws.id,
        sourceId: big.id,
        index,
        section: `Big ${index}`,
        text: "text",
        tokenCount: 100,
      })),
      { workspaceId: ws.id, sourceId: small.id, index: 0, section: "Small 0", text: "text", tokenCount: 100 },
    ]);

    const { curriculum, items } = await createDraftCurriculumForWorkspace(ws.id, { locale: "tr" });

    expect(items).toHaveLength(8);
    expect(items.at(-1)?.title).toBe("Small 0");
    expect(items[0]?.title).toBe("Big 0");
    expect(curriculum.title).toBe("Ders ders planı");
    expect(items[0]?.objective).toBe("big.pdf kaynağından Big 0 konusunu çalış.");
  });
});
