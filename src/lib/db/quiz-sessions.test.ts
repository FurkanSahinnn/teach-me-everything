import { afterEach, describe, expect, it } from "vitest";

import type { QuizAnswer, QuizItem } from "@/lib/quiz/types";
import {
  createQuizSession,
  finishQuizSession,
  getLatestQuizResult,
  getQuizSession,
  saveQuizAnswer,
  saveQuizOpenVerdict,
} from "./quiz-sessions";
import { db } from "./schema";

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
