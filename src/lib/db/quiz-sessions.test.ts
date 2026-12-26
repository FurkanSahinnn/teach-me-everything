import { afterEach, describe, expect, it } from "vitest";

import type { QuizAnswer, QuizItem } from "@/lib/quiz/types";
import {
  countUngraded,
  createQuizSession,
  finishQuizSession,
  getLatestQuizResult,
  getQuizSession,
  makeQuizCards,
  saveQuizAnswer,
  saveQuizOpenVerdict,
} from "./quiz-sessions";
import { createDeck, createFlashcard, listDecksByWorkspace, listFlashcardsByWorkspace } from "./flashcards";
import { db } from "./schema";
import { addChunk } from "./chunks";
import { createSource } from "./sources";

function mcq(q: string): QuizItem {
  return { kind: "mcq", q, choices: ["a", "b", "c", "d"], correctIndex: 0 };
}

function answer(itemIndex: number, correct: boolean): QuizAnswer {
  return { kind: "mcq", itemIndex, selectedIndex: correct ? 0 : 1, correct, answeredAt: 1 };
}

async function finishedSession(
  workspaceId: string,
  finishedAt: number,
  results: boolean[],
) {
  const session = await createQuizSession({
    workspaceId,
    items: results.map((_, i) => mcq(`q${i}`)),
  });
  const answers = results.map((ok, i) => answer(i, ok));
  await Promise.all(answers.map((answer) =>
    saveQuizAnswer(session.id, answer.itemIndex, {
      kind: "mcq",
      selectedIndex: answer.kind === "mcq" ? answer.selectedIndex : null,
    }),
  ));
  await finishQuizSession(session.id, finishedAt);
  return session;
}

describe("getLatestQuizResult", () => {
  afterEach(async () => {
    await db.quizSessions.clear();
  });

  it("returns null when the workspace has no finished quiz", async () => {
    await createQuizSession({ workspaceId: "ws-1", items: [mcq("open one")] });

    expect(await getLatestQuizResult("ws-1")).toBeNull();
  });

  it("reports correct and total answers of the most recently finished quiz", async () => {
    await finishedSession("ws-1", 1_000, [true, false]);
    await finishedSession("ws-1", 2_000, [true, true, false, true]);
    await finishedSession("ws-2", 3_000, [false]);

    expect(await getLatestQuizResult("ws-1")).toEqual({ correct: 3, total: 4 });
  });
});

describe("quiz answer persistence", () => {
  afterEach(async () => db.quizSessions.clear());

  it("keeps concurrent responses and only finishes after a saved written response is graded", async () => {
    const session = await createQuizSession({
      workspaceId: "quiz-progress",
      items: [mcq("First"), { kind: "open", q: "Explain", rubric: "Name the example." }],
    });
    const [, answeredAt] = await Promise.all([
      saveQuizAnswer(session.id, 0, { kind: "mcq", selectedIndex: 0 }),
      saveQuizAnswer(session.id, 1, { kind: "open", text: "My response" }),
    ]);
    await expect(finishQuizSession(session.id)).rejects.toThrow("remaining answers");
    await saveQuizOpenVerdict(session.id, 1, { answeredAt, text: "My response" }, { correct: false, feedback: "Add a detail." });
    await finishQuizSession(session.id, 5000);
    const finished = await getQuizSession(session.id);
    expect(finished?.answers.map((answer) => answer.correct)).toEqual([true, false]);
    expect(finished).toMatchObject({ score: 0.5, finishedAt: 5000 });
  });

  it("ignores an evaluation for a draft that was replaced in a different view", async () => {
    const session = await createQuizSession({
      workspaceId: "quiz-progress",
      items: [{ kind: "open", q: "Explain", rubric: "Name the example." }],
    });
    const answeredAt = await saveQuizAnswer(session.id, 0, { kind: "open", text: "Earlier draft" });
    await saveQuizAnswer(session.id, 0, { kind: "open", text: "Updated draft" });
    await expect(saveQuizOpenVerdict(session.id, 0, { answeredAt, text: "Earlier draft" }, { correct: true, feedback: "Good." })).rejects.toThrow("newer answer");
    const latest = await getQuizSession(session.id);
    expect(latest?.answers[0]).toMatchObject({ text: "Updated draft", correct: null });
  });
});

describe("ungraded written answers", () => {
  afterEach(async () => db.quizSessions.clear());

  const open: QuizItem = { kind: "open", q: "Explain", rubric: "Name the example." };

  async function twoUngradedOfFour() {
    const session = await createQuizSession({
      workspaceId: "ungraded",
      items: [mcq("a"), mcq("b"), open, open],
    });
    await saveQuizAnswer(session.id, 0, { kind: "mcq", selectedIndex: 0 });
    await saveQuizAnswer(session.id, 1, { kind: "mcq", selectedIndex: 0 });
    const first = await saveQuizAnswer(session.id, 2, { kind: "open", text: "one" });
    await saveQuizAnswer(session.id, 3, { kind: "open", text: "two" });
    return { id: session.id, first };
  }

  it("finishes on request and scores graded answers only", async () => {
    const { id } = await twoUngradedOfFour();
    await finishQuizSession(id, 5000, { allowUngraded: true });

    const stored = await getQuizSession(id);
    expect(stored).toMatchObject({ finishedAt: 5000, score: 1 });
    expect(countUngraded(stored!)).toBe(2);
    expect(await getLatestQuizResult("ungraded")).toEqual({ correct: 2, total: 4, ungraded: 2 });
  });

  it("still refuses to finish while a question has no answer at all", async () => {
    const session = await createQuizSession({ workspaceId: "ungraded", items: [mcq("a"), open] });
    await saveQuizAnswer(session.id, 1, { kind: "open", text: "one" });
    await expect(finishQuizSession(session.id, 1, { allowUngraded: true })).rejects.toThrow("remaining answers");
  });

  it("updates the stored score when an answer is graded after finishing", async () => {
    const { id, first } = await twoUngradedOfFour();
    await finishQuizSession(id, 5000, { allowUngraded: true });

    await saveQuizOpenVerdict(id, 2, { answeredAt: first, text: "one" }, { correct: false, feedback: "No." });

    const stored = await getQuizSession(id);
    expect(stored?.score).toBeCloseTo(2 / 3);
    expect(stored?.finishedAt).toBe(5000);
  });

  it("stores no score when nothing was graded", async () => {
    const session = await createQuizSession({ workspaceId: "ungraded", items: [open] });
    await saveQuizAnswer(session.id, 0, { kind: "open", text: "one" });
    await finishQuizSession(session.id, 1, { allowUngraded: true });
    expect((await getQuizSession(session.id))?.score).toBeUndefined();
  });
});

describe("notes quizzes", () => {
  afterEach(async () => db.quizSessions.clear());

  it("stores which notes were sent and the passage behind each question", async () => {
    const notePassage = { id: "note-1", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi" };
    const notesOrigin = { folderId: "f", folderPath: "Kasa/Fizik", noteIds: ["note-1"], presetId: "anthropic" };
    const created = await createQuizSession({
      workspaceId: "ws",
      items: [{ ...mcq("Foton nedir?"), notePassage }],
      notesOrigin,
    });

    const stored = await getQuizSession(created.id);

    expect(stored?.notesOrigin).toEqual(notesOrigin);
    expect(stored?.items[0]?.notePassage).toEqual(notePassage);
    expect(stored?.sourceId).toBeUndefined();
  });
});

describe("makeQuizCards", () => {
  const fallback = { name: "Quiz kartları", nameEn: "Quiz cards" };
  afterEach(async () => {
    await Promise.all([db.quizSessions.clear(), db.decks.clear(), db.flashcards.clear(), db.sources.clear(), db.chunks.clear()]);
  });

  async function missedQuiz(input: Partial<Parameters<typeof createQuizSession>[0]> = {}) {
    const session = await createQuizSession({ workspaceId: "ws", items: [mcq("q0"), mcq("q1")], ...input });
    await saveQuizAnswer(session.id, 0, { kind: "mcq", selectedIndex: 1 });
    await saveQuizAnswer(session.id, 1, { kind: "mcq", selectedIndex: 0 });
    return session;
  }

  it("saves a missed question with everything the quiz knows, once", async () => {
    const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Optik" });
    await addChunk({ id: "c1", sourceId: source.id, workspaceId: "ws", index: 4, text: "x", tokenCount: 1 });
    const session = await missedQuiz({
      sourceId: source.id,
      langMode: "tr",
      items: [{ ...mcq("q0"), sourceChunkId: "c1", sourceSection: "Giriş" }, mcq("q1")],
    });

    expect(await makeQuizCards(session.id, [0, 1], fallback)).toEqual({ added: 1, decks: [{ name: "Optik" }] });
    expect(await makeQuizCards(session.id, [0], fallback)).toEqual({ added: 0, decks: [] });

    const cards = await listFlashcardsByWorkspace("ws");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      question: "q0", answer: "a", sourceId: source.id, chunkId: "c1", langMode: "tr",
      citations: [{ sourceId: source.id, section: "Giriş" }],
      generatedFrom: { kind: "quiz", quizSessionId: session.id, chunkIds: ["c1"] },
    });
  });

  it("links the passage behind the number an older quiz stored, and never stores the number", async () => {
    const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Optik" });
    await addChunk({ id: "c1", sourceId: source.id, workspaceId: "ws", index: 4, text: "x", tokenCount: 1 });
    const session = await createQuizSession({
      workspaceId: "ws", sourceId: source.id,
      items: [{ ...mcq("q0"), sourceChunkId: "#4" }, { ...mcq("q1"), sourceChunkId: "#9" }],
    });
    await saveQuizAnswer(session.id, 0, { kind: "mcq", selectedIndex: 1 });
    await saveQuizAnswer(session.id, 1, { kind: "mcq", selectedIndex: 1 });
    await makeQuizCards(session.id, [0, 1], fallback);

    const cards = await listFlashcardsByWorkspace("ws");
    const byQuestion = new Map(cards.map((card) => [card.question, card]));
    expect(byQuestion.get("q0")).toMatchObject({ chunkId: "c1", generatedFrom: { chunkIds: ["c1"] } });
    expect(byQuestion.get("q1")?.chunkId).toBeUndefined();
    expect(byQuestion.get("q1")?.generatedFrom?.chunkIds).toBeUndefined();
  });

  it("does not duplicate when clicked twice at once", async () => {
    const session = await missedQuiz();
    await Promise.all([makeQuizCards(session.id, [0], fallback), makeQuizCards(session.id, [0], fallback)]);
    expect(await listFlashcardsByWorkspace("ws")).toHaveLength(1);
    expect((await listDecksByWorkspace("ws")).map((d) => d.name)).toEqual(["Quiz kartları"]);
  });

  it("makes a card for each of two questions that start with the same sentence", async () => {
    const stem = "Aşağıdakilerden hangisi doğrudur?";
    const session = await createQuizSession({
      workspaceId: "ws",
      items: [["a", "b"], ["c", "d"]].map((choices) => ({ kind: "mcq", q: stem, choices, correctIndex: 0 })),
    });
    await saveQuizAnswer(session.id, 0, { kind: "mcq", selectedIndex: 1 });
    await saveQuizAnswer(session.id, 1, { kind: "mcq", selectedIndex: 1 });
    expect((await makeQuizCards(session.id, [0, 1], fallback)).added).toBe(2);
  });

  it("does not add the same question again after a retry of the quiz", async () => {
    const first = await missedQuiz();
    await makeQuizCards(first.id, [0], fallback);
    const retry = await missedQuiz();
    expect((await makeQuizCards(retry.id, [0], fallback)).added).toBe(0);
    expect(await listFlashcardsByWorkspace("ws")).toHaveLength(1);
  });

  it("reuses the deck the source's cards are already in", async () => {
    const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Optik" });
    const deck = await createDeck({ workspaceId: "ws", name: "Sınav", color: "x" });
    await createFlashcard({ workspaceId: "ws", deckId: deck.id, sourceId: source.id, question: "eski", answer: "e" });
    const session = await missedQuiz({ sourceId: source.id });

    expect(await makeQuizCards(session.id, [0], fallback)).toEqual({ added: 1, decks: [{ name: "Sınav" }] });
  });

  it("names the deck after the notes folder and keeps the passage", async () => {
    const notePassage = { id: "n1", path: "Fizik/Giriş.md", line: 2, text: "Foton" };
    const notesOrigin = { folderId: "f", folderPath: "Kasa/Fizik", noteIds: ["n1"], presetId: "anthropic" };
    const session = await missedQuiz({ items: [{ ...mcq("q0"), notePassage }, mcq("q1")], notesOrigin });

    expect((await makeQuizCards(session.id, [0], fallback)).decks).toEqual([{ name: "Fizik" }]);
    expect((await listFlashcardsByWorkspace("ws"))[0]).toMatchObject({
      notePassages: [notePassage], generatedFrom: { notes: notesOrigin },
    });
  });
});
