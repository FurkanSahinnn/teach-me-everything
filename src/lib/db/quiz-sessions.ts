import { newId } from "@/lib/utils/id";
import { saveGeneratedFlashcards, type DeckInput, type FlashcardInput } from "./flashcards";
import { db } from "./schema";
import { findReferencedChunk } from "./source-passage";
import type { ContentLangMode } from "@/lib/ai/content-language";
import type { NotesOrigin } from "@/lib/folder-study/types";
import { cardContent, isCardForQuestion, missedIndexes } from "@/lib/quiz/cards";
import { answerForIndex, applyOpenEval, nextItem, submitAnswer } from "@/lib/quiz/session";
import type {
  QuizItem,
  QuizSessionRecord,
} from "@/lib/quiz/types";

export type CreateQuizSessionInput = {
  workspaceId: string;
  sourceId?: string;
  items: QuizItem[];
  model?: string;
  langMode?: ContentLangMode;
  notesOrigin?: NotesOrigin;
};

export async function createQuizSession(
  input: CreateQuizSessionInput,
): Promise<QuizSessionRecord> {
  const now = Date.now();
  const record: QuizSessionRecord = {
    id: newId("quiz"),
    workspaceId: input.workspaceId,
    ...(input.sourceId ? { sourceId: input.sourceId } : {}),
    items: input.items,
    answers: [],
    startedAt: now,
    ...(input.model ? { model: input.model } : {}),
    ...(input.langMode ? { langMode: input.langMode } : {}),
    ...(input.notesOrigin ? { notesOrigin: input.notesOrigin } : {}),
  };
  await db.quizSessions.add(record);
  return record;
}

/** Written answers that were submitted but never evaluated. */
export function countUngraded(session: Pick<QuizSessionRecord, "answers">): number {
  return session.answers.filter((a) => a.correct === null).length;
}

/** Share of correct answers among the graded questions; an unevaluated answer
 *  is not a wrong one. Undefined when nothing could be graded. */
export function gradedScore(
  session: Pick<QuizSessionRecord, "items" | "answers">,
): number | undefined {
  const graded = session.items.length - countUngraded(session);
  if (graded <= 0) return undefined;
  return session.answers.filter((a) => a.correct === true).length / graded;
}

export type QuizCardsResult = { added: number; decks: { name: string; nameEn?: string }[] };

/**
 * Turns missed questions into flashcards without any AI call. Questions that
 * already have a card from this quiz are left alone.
 */
export async function makeQuizCards(
  sessionId: string,
  indexes: number[],
  fallbackDeck: { name: string; nameEn: string },
): Promise<QuizCardsResult> {
  // One transaction, so a double click cannot pass the duplicate check twice.
  return db.transaction("rw", [db.quizSessions, db.flashcards, db.decks, db.sources, db.chunks], async () => {
    const session = await db.quizSessions.get(sessionId);
    if (!session) throw new Error("Quiz not found.");
    const { workspaceId, notesOrigin, langMode } = session;
    const missed = new Set(missedIndexes(session));
    const existing = await db.flashcards.where("workspaceId").equals(workspaceId).toArray();
    const generatedAt = Date.now();
    const bySource = new Map<string | undefined, Omit<FlashcardInput, "workspaceId" | "deckId">[]>();
    const taken = new Set<string>();

    for (const index of indexes) {
      const item = session.items[index];
      if (!item || !missed.has(index)) continue;
      if (existing.some((card) => isCardForQuestion(card, sessionId, index, item))) continue;
      const content = cardContent(item);
      const key = JSON.stringify([content.question, content.answer]);
      if (taken.has(key)) continue;
      taken.add(key);
      const chunk = await findReferencedChunk({
        sourceId: session.sourceId, chunkRef: item.sourceChunkId, madeAt: session.startedAt,
      });
      const chunkId = chunk?.id;
      const sourceId = session.sourceId ?? chunk?.sourceId;
      const citation = {
        ...(sourceId ? { sourceId } : {}),
        ...(item.sourceSection ? { section: item.sourceSection } : {}),
      };
      const cards = bySource.get(sourceId) ?? [];
      cards.push({
        ...content,
        ...(sourceId ? { sourceId } : {}),
        ...(chunkId ? { chunkId } : {}),
        ...(Object.keys(citation).length ? { citations: [citation] } : {}),
        ...(item.notePassage ? { notePassages: [item.notePassage] } : {}),
        ...(langMode ? { langMode } : {}),
        generatedFrom: {
          kind: "quiz",
          quizSessionId: sessionId,
          quizItemIndex: index,
          ...(chunkId ? { chunkIds: [chunkId] } : {}),
          ...(notesOrigin ? { notes: notesOrigin } : {}),
          ...(session.model ? { model: session.model } : {}),
          generatedAt,
        },
      });
      bySource.set(sourceId, cards);
    }

    const result: QuizCardsResult = { added: 0, decks: [] };
    for (const [sourceId, cards] of bySource) {
      // Cards of a source stay together: the deck most of them are in wins.
      const uses = new Map<string, number>();
      for (const card of existing) {
        if (sourceId && card.sourceId === sourceId && card.deckId) uses.set(card.deckId, (uses.get(card.deckId) ?? 0) + 1);
      }
      const usedId = [...uses].sort((a, b) => b[1] - a[1])[0]?.[0];
      const used = usedId ? await db.decks.get(usedId) : undefined;
      const source = sourceId ? await db.sources.get(sourceId) : undefined;
      const folder = notesOrigin?.folderPath.split("/").pop();
      const named = source
        ? { name: source.title, ...(source.titleEn ? { nameEn: source.titleEn } : {}) }
        : folder ? { name: folder } : fallbackDeck;
      const deck: DeckInput = {
        workspaceId,
        ...named,
        color: "var(--color-accent)",
        ...(langMode ? { langMode } : {}),
      };
      result.added += await saveGeneratedFlashcards(deck, used?.id, cards);
      const { name, nameEn } = (used ?? named) as { name: string; nameEn?: string };
      if (!result.decks.some((entry) => entry.name === name)) {
        result.decks.push({ name, ...(nameEn ? { nameEn } : {}) });
      }
    }
    return result;
  });
}

export async function getQuizSession(
  id: string,
): Promise<QuizSessionRecord | undefined> {
  return db.quizSessions.get(id);
}

export async function saveQuizAnswer(
  id: string,
  index: number,
  response: Parameters<typeof submitAnswer>[2],
): Promise<number> {
  return db.transaction("rw", db.quizSessions, async () => {
    const session = await db.quizSessions.get(id);
    if (!session || session.finishedAt !== undefined) throw new Error("This quiz is no longer open.");
    const previous = answerForIndex(session, index);
    if (previous && previous.correct !== null) throw new Error("This answer has already been checked.");
    const item = session.items[index];
    if (!item || item.kind !== response.kind) throw new Error("Question not found.");
    if (response.kind === "mcq" && response.selectedIndex !== null && (response.selectedIndex < 0 || response.selectedIndex >= (item.kind === "mcq" ? item.choices.length : 0))) {
      throw new Error("Choice not found.");
    }
    const answeredAt = Date.now();
    const next = submitAnswer(session, index, response, answeredAt);
    await db.quizSessions.update(id, { answers: next.answers });
    return answeredAt;
  });
}

export async function saveQuizOpenVerdict(
  id: string,
  index: number,
  submitted: { text: string; answeredAt: number },
  verdict: { correct: boolean; feedback: string },
): Promise<void> {
  await db.transaction("rw", db.quizSessions, async () => {
    // A finished quiz stays open for its ungraded answers only (checked below).
    const session = await db.quizSessions.get(id);
    if (!session) throw new Error("This quiz is no longer open.");
    const answer = answerForIndex(session, index);
    if (
      answer?.kind !== "open" || answer.correct !== null ||
      answer.answeredAt !== submitted.answeredAt || answer.text !== submitted.text
    ) throw new Error("A newer answer exists for this question.");
    const next = applyOpenEval(session, index, verdict);
    await db.quizSessions.update(id, {
      answers: next.answers,
      ...(session.finishedAt !== undefined ? { score: gradedScore(next) } : {}),
    });
  });
}

export async function finishQuizSession(
  id: string,
  finishedAt = Date.now(),
  options: { allowUngraded?: boolean } = {},
): Promise<void> {
  await db.transaction("rw", db.quizSessions, async () => {
    const session = await db.quizSessions.get(id);
    if (!session) throw new Error("Quiz not found.");
    if (session.finishedAt !== undefined) return;
    const open = options.allowUngraded
      ? session.items.some((_, index) => !answerForIndex(session, index))
      : nextItem(session, 0) !== null;
    if (open) throw new Error("Finish checking the remaining answers first.");
    const score = gradedScore(session);
    await db.quizSessions.update(id, { finishedAt, ...(score !== undefined ? { score } : {}) });
  });
}

export async function listQuizSessionsByWorkspace(
  workspaceId: string,
  limit: number = 50,
): Promise<QuizSessionRecord[]> {
  const items = await db.quizSessions
    .where("[workspaceId+startedAt]")
    .between([workspaceId, 0], [workspaceId, Number.MAX_SAFE_INTEGER], true, true)
    .toArray();
  return items.sort((a, b) => b.startedAt - a.startedAt).slice(0, limit);
}

export type QuizResultSummary = { correct: number; total: number; ungraded?: number };

/** Correct/total of the workspace's most recently finished quiz, or null. */
export async function getLatestQuizResult(
  workspaceId: string,
): Promise<QuizResultSummary | null> {
  const sessions = await listQuizSessionsByWorkspace(workspaceId, Number.MAX_SAFE_INTEGER);
  let latest: QuizSessionRecord | undefined;
  for (const session of sessions) {
    if (session.finishedAt === undefined) continue;
    if (!latest || session.finishedAt > (latest.finishedAt ?? 0)) latest = session;
  }
  if (!latest) return null;
  const ungraded = countUngraded(latest);
  return {
    correct: latest.answers.filter((a) => a.correct === true).length,
    total: latest.items.length,
    ...(ungraded ? { ungraded } : {}),
  };
}

export async function deleteQuizSession(id: string): Promise<void> {
  await db.quizSessions.delete(id);
}
