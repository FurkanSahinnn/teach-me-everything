import Dexie from "dexie";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db/schema";
import { createWorkspace } from "@/lib/db/workspaces";
import { createSource } from "@/lib/db/sources";
import { createNote } from "@/lib/db/notes";
import { createNoteFolder } from "@/lib/db/note-folders";
import { bulkAddChunks } from "@/lib/db/chunks";
import { createHighlight } from "@/lib/db/highlights";
import { createDeck, createFlashcard } from "@/lib/db/flashcards";
import { createConcept, createEdge } from "@/lib/db/concepts";
import { createQuizSession } from "@/lib/db/quiz-sessions";
import {
  createCurriculum,
  createLessonNote,
  createStudyJournalEntry,
} from "@/lib/db/study";
import type { ArticleAnalysisRecord } from "@/lib/article-analysis/types";
import type { CrossAnalysisRecord } from "@/lib/cross-analysis/types";
import { exportBackup, type BackupV4 } from "./export";
import {
  BackupIntegrityError,
  BackupSchemaError,
  importBackup,
  previewImport,
} from "./import";

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterEach(async () => {
  await db.delete();
});

function blobToFile(blob: Blob, name = "backup.tmebak"): File {
  return new File([blob], name, { type: "application/json" });
}

async function sha256HexOf(value: unknown): Promise<string> {
  const enc = new TextEncoder();
  const buf = await crypto.subtle.digest(
    "SHA-256",
    enc.encode(JSON.stringify(value)),
  );
  const bytes = new Uint8Array(buf);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i] ?? 0;
    hex += b.toString(16).padStart(2, "0");
  }
  return hex;
}

function buildCrossAnalysis(
  workspaceId: string,
  sourceId: string,
): CrossAnalysisRecord {
  const now = Date.now();
  const papers = [
    { analysisId: "analysis-test", sourceId, title: "p1" },
    { analysisId: "analysis-other", sourceId, title: "p2" },
  ];
  return {
    id: "cross-test",
    workspaceId,
    title: "p1 vs p2",
    targetLang: "en",
    status: "ready",
    analysisIds: ["analysis-test", "analysis-other"],
    papers,
    modelSnapshot: {
      contradiction: "anthropic::claude-sonnet-4-6",
      synthesis: "anthropic::claude-sonnet-4-6",
    },
    usage: { inputTokens: 200, outputTokens: 100 },
    payload: {
      matrix: {
        papers,
        rows: [
          { key: "field", values: ["physics", "chemistry"], uniform: false },
        ],
      },
      contradictions: [
        {
          a: { paperIndex: 0, ref: "p0.kr0", text: "goes up" },
          b: { paperIndex: 1, ref: "p1.kr0", text: "goes down" },
          kind: "direct",
          explanation: "opposite direction",
          grounded: false,
        },
      ],
      consensus: ["both study X"],
      divergences: ["different samples"],
      readingOrder: [
        { analysisId: "analysis-test", why: "start here" },
        { analysisId: "analysis-other", why: "then this" },
      ],
      synthesis: "Together they disagree on direction.",
    },
    createdAt: now,
    updatedAt: now,
  };
}

function buildAnalysis(
  workspaceId: string,
  sourceId: string,
): ArticleAnalysisRecord {
  const now = Date.now();
  return {
    id: "analysis-test",
    workspaceId,
    sourceId,
    title: "p1",
    targetLang: "en",
    status: "draft",
    fallbackReason: "critique stage degraded",
    modelSnapshot: {
      extract: "anthropic::claude-haiku-4-5",
      synthesize: "anthropic::claude-sonnet-4-6",
      critique: "anthropic::claude-opus-4-7",
    },
    usage: { inputTokens: 800, outputTokens: 400 },
    payload: {
      tldr: "Short.",
      ataGlance: {
        paperType: "empirical",
        field: "physics",
        purpose: "Test.",
        headlineFinding: "Works.",
      },
      fiveCs: {
        category: "m",
        context: "c",
        correctness: "s",
        contributions: "n",
        clarity: "c",
      },
      problemMotivation: [
        {
          text: "Problem",
          grounding: "source",
          citations: [{ quote: "alpha", chunkId: "stale-chunk" }],
        },
      ],
      priorWorkGap: [],
      contributions: [],
      keyIdea: "Key.",
      methodWalkthrough: [{ step: "S", why: "W" }],
      howItSolves: [],
      keyResults: [],
      critique: {
        soundness: "ok",
        novelty: "ok",
        significance: "ok",
        clarity: "ok",
        weakestLink: "none",
      },
      assumptionsLimitations: [],
      reproducibility: "high",
      questionsToAsk: ["Why?"],
      soWhat: "Matters.",
      whatToReadNext: [{ title: "T", why: "W" }],
      glossary: [{ term: "alpha", tr: "alfa", en: "alpha" }],
    },
    createdAt: now,
    updatedAt: now,
  };
}

async function seedDataset() {
  const ws = await createWorkspace({
    name: "QFT",
    color: "#000",
    initials: "Q",
  });
  const src1 = await createSource({
    workspaceId: ws.id,
    type: "pdf",
    title: "p1",
  });
  const src2 = await createSource({
    workspaceId: ws.id,
    type: "md",
    title: "p2",
  });
  const e1 = new Float32Array([0.1, 0.2, 0.3]);
  const e2 = new Float32Array([1.5, -1.5, 0]);
  const e3 = new Float32Array([0, 0, 1]);
  const chunks = await bulkAddChunks([
    {
      workspaceId: ws.id,
      sourceId: src1.id,
      index: 0,
      text: "alpha",
      tokenCount: 1,
      embedding: e1,
      embeddingModel: "m",
    },
    {
      workspaceId: ws.id,
      sourceId: src1.id,
      index: 1,
      text: "beta",
      tokenCount: 1,
      embedding: e2,
      embeddingModel: "m",
    },
    {
      workspaceId: ws.id,
      sourceId: src1.id,
      index: 2,
      text: "gamma",
      tokenCount: 1,
      embedding: e3,
      embeddingModel: "m",
    },
    {
      workspaceId: ws.id,
      sourceId: src2.id,
      index: 0,
      text: "delta",
      tokenCount: 1,
    },
    {
      workspaceId: ws.id,
      sourceId: src2.id,
      index: 1,
      text: "epsilon",
      tokenCount: 1,
    },
  ]);
  const firstChunkId = chunks[0]?.id;
  const secondChunkId = chunks[1]?.id;
  if (!firstChunkId || !secondChunkId) {
    throw new Error("seedDataset expected at least two chunks");
  }
  const deck = await createDeck({
    workspaceId: ws.id,
    name: "D",
    color: "#fff",
  });
  const card1 = await createFlashcard({
    workspaceId: ws.id,
    deckId: deck.id,
    sourceId: src1.id,
    chunkId: firstChunkId,
    question: "Q1",
    answer: "A1",
    citations: [{ sourceId: src1.id, section: "1", quote: "alpha" }],
    generatedFrom: {
      kind: "batch",
      chunkIds: [firstChunkId],
      model: "test-model",
      generatedAt: Date.now(),
    },
  });
  await createFlashcard({
    workspaceId: ws.id,
    deckId: deck.id,
    question: "Q2",
    answer: "A2",
  });
  await createFlashcard({
    workspaceId: ws.id,
    deckId: deck.id,
    question: "Q3",
    answer: "A3",
  });
  await db.reviewLogs.add({
    id: "rl-test",
    flashcardId: card1.id,
    workspaceId: ws.id,
    rating: "good",
    intervalBefore: 0,
    intervalAfter: 1,
    easeBefore: 2.5,
    easeAfter: 2.5,
    reviewedAt: Date.now(),
  });
  const threadId = "thread-test";
  const messageId = "msg-test";
  await db.chatThreads.add({
    id: threadId,
    workspaceId: ws.id,
    sourceId: src1.id,
    title: "Thread",
    pinned: false,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  await db.chatMessages.add({
    id: messageId,
    threadId,
    workspaceId: ws.id,
    role: "assistant",
    content: "Answer",
    citations: [{ sourceId: src1.id, chunkId: firstChunkId, quote: "alpha" }],
    createdAt: Date.now(),
  });
  await createQuizSession({
    workspaceId: ws.id,
    sourceId: src1.id,
    items: [
      {
        kind: "open",
        q: "Explain alpha",
        rubric: "mentions alpha",
        sourceChunkId: firstChunkId,
      },
    ],
    model: "test-model",
  });
  const conceptA = await createConcept({
    workspaceId: ws.id,
    label: "Alpha",
    labelNorm: "alpha",
    kind: "concept",
    sourceIds: [src1.id],
    chunkRefs: [firstChunkId],
  });
  const conceptB = await createConcept({
    workspaceId: ws.id,
    label: "Beta",
    labelNorm: "beta",
    kind: "term",
    sourceIds: [src1.id],
    chunkRefs: [secondChunkId],
  });
  await createEdge({
    workspaceId: ws.id,
    fromId: conceptA.id,
    toId: conceptB.id,
    kind: "related",
    evidenceChunkIds: [firstChunkId],
  });
  const curriculum = await createCurriculum({
    workspaceId: ws.id,
    title: "Guided path",
    sourceIds: [src1.id],
    items: [
      {
        title: "Alpha topic",
        objective: "Learn alpha.",
        sourceRefs: [{ sourceId: src1.id, chunkIds: [firstChunkId] }],
        prerequisites: [],
        estimatedMinutes: 25,
      },
    ],
  });
  const note = await createLessonNote({
    workspaceId: ws.id,
    curriculumItemId: curriculum.items[0]?.id ?? "",
    title: "Alpha topic",
    contentMarkdown: "Alpha body",
    sourceRefs: [{ sourceId: src1.id, chunkIds: [firstChunkId] }],
    generationPromptVersion: "lesson-note-v1",
    modelId: "test-model",
    status: "ready",
  });
  await createStudyJournalEntry({
    workspaceId: ws.id,
    lessonNoteId: note.id,
    question: "What is alpha?",
    answerMarkdown: "Alpha is first.",
    sourceRefs: [{ sourceId: src1.id, chunkIds: [firstChunkId] }],
    tags: ["alpha"],
  });
  await db.articleAnalyses.put(buildAnalysis(ws.id, src1.id));
  await db.crossAnalyses.put(buildCrossAnalysis(ws.id, src1.id));
  return {
    wsId: ws.id,
    src1Id: src1.id,
    deckId: deck.id,
    chunkIds: chunks.map((c) => c.id),
  };
}

async function exportSnapshotAndWipe(): Promise<File> {
  const blob = await exportBackup();
  const file = blobToFile(blob);
  // Wipe and reopen so the import lands in a clean DB.
  await db.delete();
  await db.open();
  return file;
}

describe("backup/import round-trip", () => {
  it("keeps the place of a PDF highlight, on restore and on a copied workspace", async () => {
    const ws = await createWorkspace({ name: "Ws", color: "#000", initials: "W" });
    const source = await createSource({ workspaceId: ws.id, type: "pdf", title: "Optics" });
    const [chunk] = await bulkAddChunks([
      { sourceId: source.id, workspaceId: ws.id, index: 0, text: "Light bends.", tokenCount: 3, page: 2 },
    ]);
    const pdfRects = [{ page: 2, x: 0.1, y: 0.25, width: 0.4, height: 0.02 }];
    const place = { sourceId: source.id, workspaceId: ws.id, color: "red", spanStart: 0, spanEnd: 5, pdfRects };
    await createHighlight({ ...place, text: "Light", chunkId: chunk!.id });
    await createHighlight({ ...place, text: "Figure 1" });
    const blob = await exportBackup();

    // Over existing data: a copy with new ids, linked to the copied chunk.
    await importBackup(blobToFile(blob));
    const copies = (await db.highlights.toArray()).filter((h) => h.sourceId !== source.id);
    const copiedChunk = (await db.chunks.toArray()).find((c) => c.id !== chunk!.id);
    expect(copies.map((h) => h.pdfRects)).toEqual([pdfRects, pdfRects]);
    expect(copies.find((h) => h.text === "Light")?.chunkId).toBe(copiedChunk?.id);
    expect(copies.find((h) => h.text === "Figure 1")?.chunkId).toBeUndefined();

    await db.delete();
    await db.open();
    await importBackup(blobToFile(blob));
    expect((await db.highlights.toArray()).map((h) => h.pdfRects)).toEqual([pdfRects, pdfRects]);
  });

  it("keeps reader notes attached to the copied document when IDs conflict", async () => {
    const workspace = await createWorkspace({ name: "Reader", color: "terracotta", initials: "R" });
    const source = await createSource({ workspaceId: workspace.id, title: "Source", type: "pdf" });
    const note = await createNote({
      workspaceId: workspace.id,
      readerSourceId: source.id,
      content: "# Document note",
    });

    await importBackup(blobToFile(await exportBackup()));

    const copiedNote = (await db.notes.toArray()).find((row) => row.id !== note.id);
    if (!copiedNote?.readerSourceId) throw new Error("The copied note lost its document link");
    expect(copiedNote.readerSourceId).not.toBe(source.id);
    const copiedSource = await db.sources.get(copiedNote.readerSourceId);
    expect(copiedSource).toMatchObject({ workspaceId: copiedNote.workspaceId, title: source.title });
    expect(await db.notes.get(note.id)).toMatchObject({ readerSourceId: source.id });
  });

  it("keeps vault citations pointing at the copied notes and drops the device-local vault scope", async () => {
    const workspace = await createWorkspace({ name: "Vault", color: "terracotta", initials: "V" });
    const note = await createNote({ workspaceId: workspace.id, content: "# Özet\n\nFoton enerjisi" });
    await db.notes.update(note.id, {
      obsidian: { vaultId: "ov_1", runId: "or_1", path: "Fizik/Giriş.md", hash: "h", aliases: [], refs: [], linked: true },
    });
    const passage = { id: note.id, path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi" };
    await db.chatThreads.add({
      id: "thread-vault", workspaceId: workspace.id, title: "Vault chat", pinned: false, scope: "workspace",
      vaultScope: { vaultId: "ov_1", folder: "Fizik", ids: [] }, vaultConsent: { presetId: "openai", at: 1 },
      createdAt: 1, updatedAt: 1,
    });
    await db.chatMessages.add({
      id: "msg-vault", threadId: "thread-vault", workspaceId: workspace.id, role: "assistant",
      content: "Foton [§vault:1]", vaultExcerpts: [passage], createdAt: 1,
    });

    await importBackup(blobToFile(await exportBackup()));

    const copiedNote = (await db.notes.toArray()).find((row) => row.id !== note.id);
    const copiedThread = (await db.chatThreads.toArray()).find((row) => row.id !== "thread-vault");
    const copiedMessage = (await db.chatMessages.toArray()).find((row) => row.id !== "msg-vault");
    if (!copiedNote || !copiedThread || !copiedMessage) throw new Error("The workspace was not copied");
    expect(copiedNote.obsidian).toBeUndefined();
    expect(copiedMessage.vaultExcerpts).toEqual([{ ...passage, id: copiedNote.id }]);
    expect(copiedThread.vaultScope).toBeUndefined();
    expect(copiedThread.vaultConsent).toBeUndefined();
    expect(await db.chatThreads.get("thread-vault")).toMatchObject({ vaultConsent: { presetId: "openai", at: 1 } });
  });

  it("keeps cards and quizzes made from notes linked to the copied notes and folder", async () => {
    const workspace = await createWorkspace({ name: "Notes", color: "terracotta", initials: "N" });
    const folder = await createNoteFolder({ workspaceId: workspace.id, name: "Fizik" });
    const note = await createNote({ workspaceId: workspace.id, folderId: folder.id, content: "Foton enerjisi" });
    const passage = { id: note.id, path: "Fizik/Giriş.md", line: 0, text: "Foton enerjisi" };
    const notes = { folderId: folder.id, folderPath: "Fizik", noteIds: [note.id], presetId: "anthropic" };
    const card = await createFlashcard({
      workspaceId: workspace.id, question: "Foton?", answer: "Enerji", notePassages: [passage],
      generatedFrom: { kind: "notes", notes, model: "m", generatedAt: 1 },
    });
    const quiz = await createQuizSession({
      workspaceId: workspace.id, notesOrigin: notes,
      items: [{ kind: "mcq", q: "Foton?", choices: ["a", "b", "c", "d"], correctIndex: 0, notePassage: passage }],
    });

    await importBackup(blobToFile(await exportBackup()));

    const copiedNote = (await db.notes.toArray()).find((row) => row.id !== note.id);
    const copiedFolder = (await db.noteFolders.toArray()).find((row) => row.id !== folder.id);
    const copiedCard = (await db.flashcards.toArray()).find((row) => row.id !== card.id);
    const copiedQuiz = (await db.quizSessions.toArray()).find((row) => row.id !== quiz.id);
    if (!copiedNote || !copiedFolder || !copiedCard || !copiedQuiz) throw new Error("The workspace was not copied");
    const copiedOrigin = { ...notes, folderId: copiedFolder.id, noteIds: [copiedNote.id] };
    expect(copiedCard.notePassages).toEqual([{ ...passage, id: copiedNote.id }]);
    expect(copiedCard.generatedFrom?.notes).toEqual(copiedOrigin);
    expect(copiedQuiz.notesOrigin).toEqual(copiedOrigin);
    expect(copiedQuiz.items[0]?.notePassage).toEqual({ ...passage, id: copiedNote.id });
    expect((await db.flashcards.get(card.id))?.notePassages).toEqual([passage]);
  });

  it("keeps the exam date, the cloze text and the quiz link of a copied workspace", async () => {
    const ws = await createWorkspace({ name: "Anatomi", color: "blue", initials: "AN", examDate: "2027-01-15" });
    const quiz = await createQuizSession({ workspaceId: ws.id, items: [] });
    const cloze = { text: "Kalp {{c1::dört}} odacıklıdır.", index: 1, groupId: "g1" };
    await createFlashcard({
      workspaceId: ws.id,
      question: "Kalp [...] odacıklıdır.",
      answer: "dört",
      cloze,
      generatedFrom: { kind: "quiz", quizSessionId: quiz.id, generatedAt: 1 },
    });

    await importBackup(blobToFile(await exportBackup()));

    const copy = (await db.workspaces.toArray()).find((row) => row.id !== ws.id)!;
    const copiedQuiz = (await db.quizSessions.toArray()).find((row) => row.id !== quiz.id)!;
    const card = (await db.flashcards.where("workspaceId").equals(copy.id).toArray())[0]!;
    expect(copy.examDate).toBe("2027-01-15");
    expect(card.cloze).toEqual(cloze);
    expect(card.generatedFrom?.quizSessionId).toBe(copiedQuiz.id);
  });

  it("restores all tables byte-for-byte (including Float32 embeddings)", async () => {
    const { wsId, src1Id, deckId } = await seedDataset();
    const file = await exportSnapshotAndWipe();

    const result = await importBackup(file);
    expect(result.imported).toBeGreaterThan(0);
    expect(result.remapped).toBe(0);

    const ws = await db.workspaces.get(wsId);
    expect(ws?.name).toBe("QFT");
    expect(await db.sources.count()).toBe(2);
    expect(await db.chunks.count()).toBe(5);
    expect(await db.flashcards.count()).toBe(3);
    expect(await db.reviewLogs.count()).toBe(1);
    expect(await db.chatThreads.count()).toBe(1);
    expect(await db.chatMessages.count()).toBe(1);
    expect(await db.quizSessions.count()).toBe(1);
    expect(await db.concepts.count()).toBe(2);
    expect(await db.conceptEdges.count()).toBe(1);
    expect(await db.curricula.count()).toBe(1);
    expect(await db.curriculumItems.count()).toBe(1);
    expect(await db.lessonNotes.count()).toBe(1);
    expect(await db.studyJournalEntries.count()).toBe(1);
    expect(await db.articleAnalyses.count()).toBe(1);
    const restoredAnalysis = await db.articleAnalyses.get("analysis-test");
    expect(restoredAnalysis?.status).toBe("draft");
    expect(restoredAnalysis?.payload?.tldr).toBe("Short.");
    expect(restoredAnalysis?.payload?.glossary).toHaveLength(1);
    expect(await db.crossAnalyses.count()).toBe(1);
    const restoredCross = await db.crossAnalyses.get("cross-test");
    expect(restoredCross?.analysisIds).toEqual([
      "analysis-test",
      "analysis-other",
    ]);
    expect(restoredCross?.payload?.contradictions).toHaveLength(1);
    expect(restoredCross?.payload?.matrix.rows[0]?.values).toEqual([
      "physics",
      "chemistry",
    ]);
    expect(await db.decks.get(deckId)).toBeDefined();

    const chunks = await db.chunks
      .where("sourceId")
      .equals(src1Id)
      .sortBy("index");
    expect(chunks).toHaveLength(3);
    const restored = chunks[0]?.embedding;
    expect(restored).toBeInstanceOf(Float32Array);
    // Float32 byte-equal: the source array was already Float32, so the
    // round-trip must preserve the same 4-byte representation per cell.
    const expected = new Float32Array([0.1, 0.2, 0.3]);
    expect(restored?.length).toBe(expected.length);
    for (let i = 0; i < expected.length; i += 1) {
      expect(restored?.[i]).toBe(expected[i]);
    }
  });

  it("remaps conflicting workspace IDs and updates FK chain", async () => {
    const { wsId, src1Id, chunkIds } = await seedDataset();
    await db.articleAnalyses.update("analysis-test", {
      brief: {
        version: 2, paperType: "empirical", coverage: { includedChunks: 1, omittedChunks: 0 },
        thesis: { id: "thesis", kind: "prose", text: "Alpha", grounding: "source", citations: [{ quote: "alpha", chunkId: chunkIds[0], verification: "exact" }] },
        sections: [{ id: "findings-0", kind: "findings", title: "Findings", blocks: [{ id: "findings-0-0", kind: "result", text: "Alpha", grounding: "source", citations: [{ quote: "alpha", chunkId: chunkIds[0], verification: "exact" }] }] }],
      },
    });
    const blob = await exportBackup();
    // Do NOT wipe — re-import on top of itself triggers conflict.
    const file = blobToFile(blob);

    const preview = await previewImport(file);
    expect(preview.conflictingWorkspaceIds).toContain(wsId);
    expect(preview.conflictingWorkspaceIds).toHaveLength(1);

    const result = await importBackup(file, { onConflict: "remap" });
    expect(result.remapped).toBeGreaterThan(0);

    // Original workspace + sources still exist with original IDs.
    expect(await db.workspaces.get(wsId)).toBeDefined();
    expect(await db.sources.get(src1Id)).toMatchObject({ workspaceId: wsId });
    for (const chunkId of chunkIds) {
      expect(await db.chunks.get(chunkId)).toMatchObject({ workspaceId: wsId });
    }

    // Total workspaces = 1 original + 1 remapped clone.
    const all = await db.workspaces.toArray();
    expect(all).toHaveLength(2);
    const newWs = all.find((w) => w.id !== wsId);
    expect(newWs).toBeDefined();
    if (!newWs) return;

    // FK chain check: every source for the remapped workspace points to it.
    const remappedSources = await db.sources
      .where("workspaceId")
      .equals(newWs.id)
      .toArray();
    expect(remappedSources).toHaveLength(2);
    const remappedChunks = await db.chunks
      .where("workspaceId")
      .equals(newWs.id)
      .toArray();
    expect(remappedChunks).toHaveLength(5);
    const remappedFlashcards = await db.flashcards
      .where("workspaceId")
      .equals(newWs.id)
      .toArray();
    expect(remappedFlashcards).toHaveLength(3);
    expect(await db.sources.count()).toBe(4);
    expect(await db.chunks.count()).toBe(10);

    const remappedSourceIds = new Set(remappedSources.map((s) => s.id));
    const remappedChunkIds = new Set(remappedChunks.map((c) => c.id));
    const remappedQuiz = await db.quizSessions
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedQuiz?.sourceId).not.toBe(src1Id);
    expect(remappedSourceIds.has(remappedQuiz?.sourceId ?? "")).toBe(true);
    expect(remappedChunkIds.has(remappedQuiz?.items[0]?.sourceChunkId ?? "")).toBe(
      true,
    );

    const remappedConcepts = await db.concepts
      .where("workspaceId")
      .equals(newWs.id)
      .toArray();
    const remappedConceptIds = new Set(remappedConcepts.map((c) => c.id));
    expect(remappedConcepts).toHaveLength(2);
    expect(remappedConcepts.every((c) => remappedSourceIds.has(c.sourceIds[0] ?? "")))
      .toBe(true);
    expect(remappedConcepts.every((c) => remappedChunkIds.has(c.chunkRefs[0] ?? "")))
      .toBe(true);

    const remappedEdge = await db.conceptEdges
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedConceptIds.has(remappedEdge?.fromId ?? "")).toBe(true);
    expect(remappedConceptIds.has(remappedEdge?.toId ?? "")).toBe(true);
    expect(remappedChunkIds.has(remappedEdge?.evidenceChunkIds[0] ?? "")).toBe(
      true,
    );

    const remappedCurriculum = await db.curricula
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedCurriculum?.sourceIds.every((id) => remappedSourceIds.has(id)))
      .toBe(true);
    const remappedItem = await db.curriculumItems
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedItem?.sourceRefs[0]?.sourceId).not.toBe(src1Id);
    expect(remappedSourceIds.has(remappedItem?.sourceRefs[0]?.sourceId ?? ""))
      .toBe(true);
    expect(remappedChunkIds.has(remappedItem?.sourceRefs[0]?.chunkIds?.[0] ?? ""))
      .toBe(true);
    const remappedNote = await db.lessonNotes
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedNote?.curriculumItemId).toBe(remappedItem?.id);
    const remappedJournal = await db.studyJournalEntries
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedJournal?.lessonNoteId).toBe(remappedNote?.id);

    // The original analysis survives untouched; the remapped clone rebinds to
    // the new workspace + one of the remapped source ids.
    expect(await db.articleAnalyses.count()).toBe(2);
    expect(await db.articleAnalyses.get("analysis-test")).toMatchObject({
      workspaceId: wsId,
    });
    const remappedAnalysis = await db.articleAnalyses
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedAnalysis).toBeDefined();
    expect(remappedAnalysis?.id).not.toBe("analysis-test");
    expect(remappedSourceIds.has(remappedAnalysis?.sourceId ?? "")).toBe(true);
    expect(remappedAnalysis?.payload?.tldr).toBe("Short.");
    expect(remappedChunkIds.has(remappedAnalysis?.brief?.thesis.citations?.[0]?.chunkId ?? "")).toBe(true);

    // The comparison clone must follow the analysis remap everywhere it stores
    // an analysis id, or its deep-links point at rows that no longer exist.
    expect(await db.crossAnalyses.count()).toBe(2);
    const remappedCross = await db.crossAnalyses
      .where("workspaceId")
      .equals(newWs.id)
      .first();
    expect(remappedCross).toBeDefined();
    expect(remappedCross?.id).not.toBe("cross-test");
    expect(remappedCross?.analysisIds[0]).toBe(remappedAnalysis?.id);
    expect(remappedCross?.papers[0]?.analysisId).toBe(remappedAnalysis?.id);
    expect(remappedCross?.payload?.matrix.papers[0]?.analysisId).toBe(
      remappedAnalysis?.id,
    );
    expect(remappedCross?.payload?.readingOrder[0]?.analysisId).toBe(
      remappedAnalysis?.id,
    );
    // Contradiction sides address papers positionally, so they need no remap.
    expect(remappedCross?.payload?.contradictions[0]?.a.ref).toBe("p0.kr0");
  });

  it("throws BackupSchemaError on schemaVersion mismatch", async () => {
    await seedDataset();
    const blob = await exportBackup();
    const tampered = JSON.parse(await blob.text()) as BackupV4;
    (tampered as unknown as { schemaVersion: number }).schemaVersion = 99;
    // Recompute integrity so we hit the schema check first, not integrity.
    const { integrity: _drop, ...rest } = tampered;
    void _drop;
    const enc = new TextEncoder();
    const buf = await crypto.subtle.digest(
      "SHA-256",
      enc.encode(JSON.stringify(rest)),
    );
    const bytes = new Uint8Array(buf);
    let hex = "";
    for (let i = 0; i < bytes.length; i += 1) {
      const b = bytes[i] ?? 0;
      hex += b.toString(16).padStart(2, "0");
    }
    tampered.integrity = hex;

    const file = blobToFile(
      new Blob([JSON.stringify(tampered)], { type: "application/json" }),
    );
    await expect(importBackup(file)).rejects.toBeInstanceOf(BackupSchemaError);
  });

  it("throws BackupIntegrityError when payload is tampered", async () => {
    await seedDataset();
    const blob = await exportBackup();
    const tampered = JSON.parse(await blob.text()) as BackupV4;
    // Mutate a workspace name without recomputing the hash.
    if (tampered.workspaces[0]) tampered.workspaces[0].name = "tampered";
    const file = blobToFile(
      new Blob([JSON.stringify(tampered)], { type: "application/json" }),
    );
    await expect(importBackup(file)).rejects.toBeInstanceOf(
      BackupIntegrityError,
    );
  });

  it("imports a legacy V9 backup with an empty articleAnalyses array", async () => {
    await seedDataset();
    const blob = await exportBackup();
    // Simulate a pre-v10 (Roadmap-era) backup: drop the analyses table and
    // stamp the older schema version, then re-seal the integrity hash so we
    // exercise the legacy-normalisation path, not an integrity rejection.
    const downgraded = JSON.parse(await blob.text()) as Record<string, unknown>;
    delete downgraded.articleAnalyses;
    downgraded.schemaVersion = 9;
    const { integrity: _drop, ...rest } = downgraded;
    void _drop;
    downgraded.integrity = await sha256HexOf(rest);

    // Land in a clean DB so the restore is unambiguous.
    await db.delete();
    await db.open();

    const file = blobToFile(
      new Blob([JSON.stringify(downgraded)], { type: "application/json" }),
    );
    const preview = await previewImport(file);
    expect(preview.schemaVersion).toBe(9);

    const result = await importBackup(file);
    expect(result.imported).toBeGreaterThan(0);
    // Other tables still round-trip from the older backup...
    expect(await db.sources.count()).toBe(2);
    expect(await db.roadmaps.count()).toBe(0);
    // ...but the v10-only analyses table normalises to empty.
    expect(await db.articleAnalyses.count()).toBe(0);
    expect(await db.crossAnalyses.count()).toBe(0);
  });

  it("imports a legacy V10 backup, keeping analyses and emptying comparisons", async () => {
    await seedDataset();
    const blob = await exportBackup();
    // A genuine v10 (Article-Analysis-era) export: analyses present, the v11
    // comparisons table absent. This is the path that regressed silently when
    // the current version moved off 10 and v10 stopped short-circuiting.
    const downgraded = JSON.parse(await blob.text()) as Record<string, unknown>;
    delete downgraded.crossAnalyses;
    downgraded.schemaVersion = 10;
    const { integrity: _drop10, ...rest10 } = downgraded;
    void _drop10;
    downgraded.integrity = await sha256HexOf(rest10);

    await db.delete();
    await db.open();

    const file = blobToFile(
      new Blob([JSON.stringify(downgraded)], { type: "application/json" }),
    );
    expect((await previewImport(file)).schemaVersion).toBe(10);

    await importBackup(file);
    // v10's own tables survive the normalisation...
    expect(await db.articleAnalyses.count()).toBe(1);
    expect(await db.sources.count()).toBe(2);
    expect(await db.quizSessions.count()).toBe(1);
    expect(await db.curricula.count()).toBe(1);
    expect(await db.lessonNotes.count()).toBe(1);
    // ...and only the v11-only table normalises to empty.
    expect(await db.crossAnalyses.count()).toBe(0);
  });
});

describe("restore keeps embeddings, references and podcast state consistent", () => {
  async function seed() {
    const ws = await createWorkspace({ name: "W", color: "#000", initials: "W" });
    const now = Date.now();
    const note = await createNote({ workspaceId: ws.id, title: "N", content: "body" });
    const deck = await createDeck({ workspaceId: ws.id, name: "D", color: "#fff" });
    const src = await createSource({
      workspaceId: ws.id,
      type: "note",
      title: "N",
      noteId: note.id,
      embeddingProvider: "voyage",
    });
    await bulkAddChunks([
      { workspaceId: ws.id, sourceId: src.id, index: 0, text: "a", tokenCount: 1 },
    ]);
    const chunk = (await db.chunks.toArray())[0]!;
    await db.chunks.update(chunk.id, {
      embedding: new Float32Array([1, 2]),
      embeddingModel: "voyage-3",
      embeddingDim: 2,
      embeddingProvider: "voyage",
    });
    await db.roadmaps.add({
      id: "rm", workspaceId: ws.id, title: "r", topic: "t", timeframe: "weekly",
      level: "beginner", usedSources: true, model: "m", createdAt: now, updatedAt: now,
    });
    await db.roadmapNodes.add({
      id: "rn", roadmapId: "rm", parentId: null, depth: 0, title: "n", description: "",
      status: "todo", noteId: note.id, deckId: deck.id, createdAt: now, updatedAt: now,
    });
    await db.chatThreads.add({
      id: "th", workspaceId: ws.id, title: "t", pinned: false,
      selectedSourceIds: [src.id], createdAt: now, updatedAt: now,
    });
    await createFlashcard({
      workspaceId: ws.id, deckId: deck.id, question: "q", answer: "a",
      generatedFrom: { kind: "chat", threadId: "th", generatedAt: now },
    });
    await createNote({ workspaceId: ws.id, title: "L", content: `see [[source:${src.id}]]` });
    for (const [id, status] of [["pod-ready", "ready"], ["pod-err", "error"]] as const) {
      await db.podcasts.add({
        id, workspaceId: ws.id, title: id, locale: "en", sourceIds: [src.id],
        segments: [{ speaker: "alev", text: "hi" }], chapters: [], voices: [],
        modelId: "m", generationPromptVersion: "1", status, createdAt: now, updatedAt: now,
      });
    }
    const cross = buildCrossAnalysis(ws.id, src.id);
    cross.payload!.contradictions[0]!.a.citation = { quote: "a", chunkId: chunk.id };
    await db.crossAnalyses.add(cross);
    return { ws, note, src, deck };
  }

  it("round-trips the chunk embedding provider and dimension", async () => {
    await seed();
    const blob = await exportBackup();
    await db.delete();
    await db.open();
    await importBackup(blobToFile(blob));
    const chunk = (await db.chunks.toArray())[0]!;
    expect(chunk.embeddingProvider).toBe("voyage");
    expect(chunk.embeddingDim).toBe(2);
  });

  it("derives provider and dimension for backups written without them", async () => {
    await seed();
    const parsed = JSON.parse(await (await exportBackup()).text());
    const { integrity: _integrity, ...body } = parsed;
    void _integrity;
    for (const c of body.chunks) {
      delete c.embeddingDim;
      delete c.embeddingProvider;
    }
    const old = { ...body, integrity: await sha256HexOf(body) };
    await db.delete();
    await db.open();
    await importBackup(blobToFile(new Blob([JSON.stringify(old)])));
    const chunk = (await db.chunks.toArray())[0]!;
    expect(chunk.embeddingProvider).toBe("voyage");
    expect(chunk.embeddingDim).toBe(2);
  });

  it("remaps every cross reference when restored over existing data", async () => {
    const before = await seed();
    await importBackup(blobToFile(await exportBackup()));

    const ws = (await db.workspaces.toArray()).find((w) => w.id !== before.ws.id)!;
    const inCopy = <T extends { workspaceId: string }>(rows: T[]): T[] =>
      rows.filter((r) => r.workspaceId === ws.id);
    const source = inCopy(await db.sources.toArray())[0]!;
    const note = inCopy(await db.notes.toArray()).find((n) => n.content === "body")!;
    const linking = inCopy(await db.notes.toArray()).find((n) => n.content.startsWith("see"))!;
    const deck = inCopy(await db.decks.toArray())[0]!;
    const thread = inCopy(await db.chatThreads.toArray())[0]!;
    const card = inCopy(await db.flashcards.toArray())[0]!;
    const roadmap = inCopy(await db.roadmaps.toArray())[0]!;
    const node = (await db.roadmapNodes.where("roadmapId").equals(roadmap.id).toArray())[0]!;
    const chunk = inCopy(await db.chunks.toArray())[0]!;
    const cross = inCopy(await db.crossAnalyses.toArray())[0]!;

    expect(source.noteId).toBe(note.id);
    expect(node.noteId).toBe(note.id);
    expect(node.deckId).toBe(deck.id);
    expect(thread.selectedSourceIds).toEqual([source.id]);
    expect(card.generatedFrom?.threadId).toBe(thread.id);
    expect(linking.content).toBe(`see [[source:${source.id}]]`);
    expect(linking.wikilinks).toEqual([source.id]);
    expect(cross.payload?.contradictions[0]?.a.citation?.chunkId).toBe(chunk.id);
  });

  it("marks a ready podcast without audio as needing synthesis", async () => {
    await seed();
    const blob = await exportBackup();
    await db.delete();
    await db.open();
    await importBackup(blobToFile(blob));
    expect((await db.podcasts.get("pod-ready"))?.status).toBe("scripted");
    expect((await db.podcasts.get("pod-err"))?.status).toBe("error");
  });

  it("reads all tables inside one transaction", async () => {
    await seed();
    const seen = new Set<unknown>();
    const record = <T>(row: T): T => {
      seen.add(Dexie.currentTransaction);
      return row;
    };
    const tables = [db.workspaces, db.sources, db.chunks, db.podcasts] as const;
    for (const table of tables) table.hook("reading", record);
    try {
      await exportBackup();
    } finally {
      for (const table of tables) table.hook("reading").unsubscribe(record);
    }
    expect(seen.size).toBe(1);
  });
});
