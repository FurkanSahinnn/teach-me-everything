import type { ContentLangMode } from "@/lib/ai/content-language";
import { buildClozeCards } from "@/lib/cloze/cloze";
import type { NotesOrigin } from "@/lib/folder-study/types";
import type { Passage } from "@/lib/obsidian/types";
import { newId } from "@/lib/utils/id";
import { db } from "./schema";
import type {
  ClozeInfo,
  DeckRecord,
  FlashcardRecord,
  Rating,
  ReviewLogRecord,
} from "./types";

export type DeckInput = {
  id?: string;
  workspaceId: string;
  name: string;
  nameEn?: string;
  color: string;
  langMode?: ContentLangMode;
};

export type DeckPatch = Partial<Pick<DeckInput, "name" | "nameEn" | "color">>;

export type FlashcardInput = {
  id?: string;
  workspaceId: string;
  deckId?: string;
  sourceId?: string;
  chunkId?: string;
  question: string;
  questionEn?: string;
  answer: string;
  answerEn?: string;
  tags?: string[];
  citations?: { sourceId?: string; section?: string; quote?: string }[];
  generatedFrom?: {
    kind: "chat" | "batch" | "notes" | "quiz" | "import";
    chunkIds?: string[];
    threadId?: string;
    quizSessionId?: string;
    quizItemIndex?: number;
    model?: string;
    notes?: NotesOrigin;
    generatedAt: number;
  };
  notePassages?: Passage[];
  langMode?: ContentLangMode;
  cloze?: ClozeInfo;
};

export type FlashcardPatch = Partial<
  Pick<
    FlashcardRecord,
    | "question"
    | "questionEn"
    | "answer"
    | "answerEn"
    | "tags"
    | "deckId"
    | "citations"
    | "cloze"
  >
>;

export const SM2_DEFAULTS = {
  ease: 2.5,
  interval: 0,
  repetitions: 0,
} as const;

export async function createDeck(input: DeckInput): Promise<DeckRecord> {
  const now = Date.now();
  const record: DeckRecord = {
    id: input.id ?? newId("deck"),
    workspaceId: input.workspaceId,
    name: input.name,
    nameEn: input.nameEn,
    color: input.color,
    langMode: input.langMode,
    createdAt: now,
    updatedAt: now,
  };
  await db.decks.add(record);
  return record;
}

export async function getDeck(id: string): Promise<DeckRecord | undefined> {
  return db.decks.get(id);
}

export async function updateDeck(id: string, patch: DeckPatch): Promise<void> {
  await db.decks.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteDeck(id: string): Promise<void> {
  await db.transaction("rw", [db.decks, db.flashcards], async () => {
    await db.flashcards.where("deckId").equals(id).modify({ deckId: undefined });
    await db.decks.delete(id);
  });
}

export async function listDecksByWorkspace(
  workspaceId: string,
): Promise<DeckRecord[]> {
  const items = await db.decks
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

export async function createFlashcard(
  input: FlashcardInput,
): Promise<FlashcardRecord> {
  const now = Date.now();
  const record: FlashcardRecord = {
    id: input.id ?? newId("card"),
    workspaceId: input.workspaceId,
    deckId: input.deckId,
    sourceId: input.sourceId,
    chunkId: input.chunkId,
    question: input.question,
    questionEn: input.questionEn,
    answer: input.answer,
    answerEn: input.answerEn,
    tags: input.tags ?? [],
    citations: input.citations,
    generatedFrom: input.generatedFrom,
    ...(input.notePassages ? { notePassages: input.notePassages } : {}),
    langMode: input.langMode,
    ...(input.cloze ? { cloze: input.cloze } : {}),
    ease: SM2_DEFAULTS.ease,
    interval: SM2_DEFAULTS.interval,
    repetitions: SM2_DEFAULTS.repetitions,
    dueAt: now,
    lastReviewedAt: null,
    lastRating: null,
    reviewCount: 0,
    successCount: 0,
    againCount: 0,
    leech: false,
    lapses: 0,
    createdAt: now,
    updatedAt: now,
  };
  await db.flashcards.add(record);
  return record;
}

/** Validate the destination and commit the selected cards as one write. */
export async function saveGeneratedFlashcards(
  fallbackDeck: DeckInput,
  deckId: string | undefined,
  cards: Omit<FlashcardInput, "workspaceId" | "deckId">[],
): Promise<number> {
  if (!cards.length) return 0;
  return db.transaction("rw", [db.decks, db.flashcards], async () => {
    const workspaceId = fallbackDeck.workspaceId;
    const deck = deckId
      ? await getDeck(deckId)
      : (await listDecksByWorkspace(workspaceId)).find((entry) =>
        entry.name === fallbackDeck.name && entry.nameEn === fallbackDeck.nameEn,
      ) ?? await createDeck(fallbackDeck);
    if (!deck || deck.workspaceId !== workspaceId) throw new Error("The selected deck is unavailable.");
    await Promise.all(cards.map((card) => createFlashcard({ ...card, workspaceId, deckId: deck.id })));
    return cards.length;
  });
}

export type ClozeCardsInput = Omit<FlashcardInput, "id" | "question" | "answer" | "cloze"> & {
  /** Text with `{{cN::…}}` markup; see `@/lib/cloze/cloze`. */
  text: string;
  /** Note shown under the revealed sentence. */
  extra?: string;
};

/** One card input per number in the text, all with the same new group id. */
export function clozeCardInputs({ text, extra, ...shared }: ClozeCardsInput): FlashcardInput[] {
  const groupId = newId("cloze");
  return buildClozeCards(text, extra).map(({ index, question, answer }) => ({
    ...shared,
    question,
    answer,
    cloze: clozeInfo(text, index, groupId, extra),
  }));
}

function clozeInfo(text: string, index: number, groupId: string, extra: string | undefined): ClozeInfo {
  const note = extra?.trim();
  return { text, index, groupId, ...(note ? { extra: note } : {}) };
}

export async function createClozeCards(input: ClozeCardsInput): Promise<FlashcardRecord[]> {
  const inputs = clozeCardInputs(input);
  if (!inputs.length) throw new Error("This text has no valid blank.");
  return db.transaction("rw", [db.flashcards], () => Promise.all(inputs.map((card) => createFlashcard(card))));
}

/** The cards of one fill-in-the-blank text, in number order. */
export async function listClozeGroup(workspaceId: string, groupId: string): Promise<FlashcardRecord[]> {
  // The workspace is part of the key: restoring a backup as a copy repeats group ids.
  const items = await db.flashcards
    .where("workspaceId")
    .equals(workspaceId)
    .filter((card) => card.cloze?.groupId === groupId)
    .toArray();
  return items.sort((a, b) => a.cloze!.index - b.cloze!.index);
}

export type ClozeGroupUpdate = {
  workspaceId: string;
  groupId: string;
  text: string;
  /** Replaces the extra note of every card; `""` removes it. Unchanged when absent. */
  extra?: string;
  /** The card being edited; new cards take their deck, source and tags from it. */
  cardId?: string;
  /** Applied to every card of the group. A present `deckId: undefined` removes the deck. */
  patch?: { tags?: string[]; deckId?: string | undefined };
};

/**
 * Rewrites the shared text in one transaction. Numbers that stay keep their card
 * and review history, new numbers become new cards, and cards whose number is no
 * longer in the text are deleted together with their history.
 */
export async function updateClozeGroup({
  workspaceId,
  groupId,
  text,
  extra,
  cardId,
  patch = {},
}: ClozeGroupUpdate): Promise<{ updated: number; created: number; deleted: number }> {
  const wanted = new Map(buildClozeCards(text).map((card) => [card.index, card]));
  const withNote = (answer: string, note: string | undefined) => [answer, note?.trim()].filter(Boolean).join("\n\n");
  if (!wanted.size) throw new Error("This text has no valid blank.");
  return db.transaction("rw", [db.flashcards, db.reviewLogs], async () => {
    const group = await listClozeGroup(workspaceId, groupId);
    const template = group.find((card) => card.id === cardId) ?? group[0];
    if (!template) throw new Error("These cards no longer exist.");
    const present = new Set<number>();
    const result = { updated: 0, created: 0, deleted: 0 };

    for (const card of group) {
      const index = card.cloze!.index;
      const next = wanted.get(index);
      if (!next) {
        await deleteFlashcard(card.id);
        result.deleted += 1;
        continue;
      }
      present.add(index);
      const note = extra ?? card.cloze!.extra;
      await db.flashcards.update(card.id, {
        ...patch,
        question: next.question,
        answer: withNote(next.answer, note),
        cloze: clozeInfo(text, index, groupId, note),
        // A translation of the old sentence would now be wrong.
        ...(card.cloze!.text === text ? {} : { questionEn: undefined, answerEn: undefined }),
        updatedAt: Date.now(),
      });
      result.updated += 1;
    }

    for (const [index, next] of wanted) {
      if (present.has(index)) continue;
      const note = extra ?? template.cloze!.extra;
      const deckId = "deckId" in patch ? patch.deckId : template.deckId;
      await createFlashcard({
        workspaceId,
        question: next.question,
        answer: withNote(next.answer, note),
        cloze: clozeInfo(text, index, groupId, note),
        tags: patch.tags ?? template.tags,
        ...(deckId ? { deckId } : {}),
        ...(template.sourceId ? { sourceId: template.sourceId } : {}),
        ...(template.chunkId ? { chunkId: template.chunkId } : {}),
        ...(template.citations ? { citations: template.citations } : {}),
        ...(template.generatedFrom ? { generatedFrom: template.generatedFrom } : {}),
        ...(template.notePassages ? { notePassages: template.notePassages } : {}),
        ...(template.langMode ? { langMode: template.langMode } : {}),
      });
      result.created += 1;
    }
    return result;
  });
}

export async function getFlashcard(
  id: string,
): Promise<FlashcardRecord | undefined> {
  return db.flashcards.get(id);
}

export async function updateFlashcard(
  id: string,
  patch: FlashcardPatch,
): Promise<void> {
  await db.flashcards.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteFlashcard(id: string): Promise<void> {
  await db.transaction("rw", [db.flashcards, db.reviewLogs], async () => {
    await db.reviewLogs.where("flashcardId").equals(id).delete();
    await db.flashcards.delete(id);
  });
}

export async function listFlashcardsByWorkspace(
  workspaceId: string,
): Promise<FlashcardRecord[]> {
  const items = await db.flashcards
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function listFlashcardsByDeck(
  deckId: string,
): Promise<FlashcardRecord[]> {
  const items = await db.flashcards.where("deckId").equals(deckId).toArray();
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

export async function listDueFlashcards(
  workspaceId: string,
  until: number = Date.now(),
  limit: number = 50,
): Promise<FlashcardRecord[]> {
  const items = await db.flashcards
    .where("[workspaceId+dueAt]")
    .between([workspaceId, 0], [workspaceId, until], true, true)
    .toArray();
  return items.sort((a, b) => a.dueAt - b.dueAt).slice(0, limit);
}

export async function countFlashcards(workspaceId: string): Promise<number> {
  return db.flashcards.where("workspaceId").equals(workspaceId).count();
}

export async function countDueFlashcards(
  workspaceId: string,
  until: number = Date.now(),
): Promise<number> {
  return db.flashcards
    .where("[workspaceId+dueAt]")
    .between([workspaceId, 0], [workspaceId, until], true, true)
    .count();
}

export async function countReviewsForDay(
  workspaceId: string,
  dayStart: number,
): Promise<{ due: number; fresh: number }> {
  const nextDay = new Date(dayStart);
  nextDay.setDate(nextDay.getDate() + 1);
  return db.transaction("r", [db.reviewLogs, db.flashcards], async () => {
    const reviews = await db.reviewLogs.where("reviewedAt")
      .between(dayStart, nextDay.getTime(), true, false)
      .and((review) => review.workspaceId === workspaceId)
      .toArray();
    const counts = new Map<string, number>();
    for (const review of reviews) {
      counts.set(review.flashcardId, (counts.get(review.flashcardId) ?? 0) + 1);
    }
    const cards = await db.flashcards.bulkGet(Array.from(counts.keys()));
    // If every review of a card happened today, its first review consumed one
    // new-card slot. Later attempts on that card consume regular review slots.
    const fresh = cards.filter((card) => card && card.reviewCount === counts.get(card.id)).length;
    return { due: reviews.length - fresh, fresh };
  });
}

export type Sm2Update = {
  ease: number;
  interval: number;
  repetitions: number;
  dueAt: number;
};

export type ApplyReviewOptions = {
  expectedReviewCount?: number;
  /** Wall-clock ms the user spent on this card (reveal → rate). Persisted to
   *  ReviewLogRecord.durationMs so streak/study-minute aggregates can be real
   *  instead of an estimate. */
  durationMs?: number;
};

// Mutable card state restored verbatim by `revertReview` to undo the last
// applyReview without losing the SM-2 history (lapses stay decremented, ease
// restored, etc.). Captured atomically inside the same transaction so two
// quick rates can't race the snapshot.
export type ReviewSnapshot = {
  ease: number;
  interval: number;
  repetitions: number;
  dueAt: number;
  lastReviewedAt: number | null;
  lastRating: Rating | null;
  reviewCount: number;
  successCount: number;
  againCount: number;
  lapses: number;
  leech: boolean;
  updatedAt: number;
};

export type ApplyReviewResult = {
  logId: string;
  snapshot: ReviewSnapshot;
};

export async function applyReview(
  cardId: string,
  rating: Rating,
  next: Sm2Update,
  opts?: ApplyReviewOptions,
): Promise<ApplyReviewResult> {
  return db.transaction("rw", [db.flashcards, db.reviewLogs], async () => {
    const card = await db.flashcards.get(cardId);
    if (!card) throw new Error(`Flashcard not found: ${cardId}`);
    if (opts?.expectedReviewCount !== undefined && opts.expectedReviewCount !== card.reviewCount) {
      throw new Error("This card was reviewed in another session.");
    }
    const now = Date.now();
    const success = rating !== "again";
    const newAgainCount =
      rating === "again" ? card.againCount + 1 : card.againCount;
    // `lapses` is the canonical leech-detection counter (>= 8 → leech).
    // Increment on every "again"; preserve on hard/good/easy. Coalesce because
    // pre-v4 rows that survived migration without backfill would be undefined.
    const newLapses =
      rating === "again" ? (card.lapses ?? 0) + 1 : (card.lapses ?? 0);
    const snapshot: ReviewSnapshot = {
      ease: card.ease,
      interval: card.interval,
      repetitions: card.repetitions,
      dueAt: card.dueAt,
      lastReviewedAt: card.lastReviewedAt,
      lastRating: card.lastRating,
      reviewCount: card.reviewCount,
      successCount: card.successCount,
      againCount: card.againCount,
      lapses: card.lapses ?? 0,
      leech: card.leech,
      updatedAt: card.updatedAt,
    };
    const log: ReviewLogRecord = {
      id: newId("rev"),
      flashcardId: cardId,
      workspaceId: card.workspaceId,
      rating,
      intervalBefore: card.interval,
      intervalAfter: next.interval,
      easeBefore: card.ease,
      easeAfter: next.ease,
      reviewedAt: now,
      // Only persist when caller supplied a sane positive duration; an
      // undefined column keeps reviewLogs forward-compatible with v8 readers.
      ...(typeof opts?.durationMs === "number" && opts.durationMs >= 0
        ? { durationMs: Math.round(opts.durationMs) }
        : {}),
    };
    await db.reviewLogs.add(log);
    await db.flashcards.update(cardId, {
      ease: next.ease,
      interval: next.interval,
      repetitions: next.repetitions,
      dueAt: next.dueAt,
      lastReviewedAt: now,
      lastRating: rating,
      reviewCount: card.reviewCount + 1,
      successCount: success ? card.successCount + 1 : card.successCount,
      againCount: newAgainCount,
      lapses: newLapses,
      leech: newLapses >= 8,
      updatedAt: now,
    });
    return { logId: log.id, snapshot };
  });
}

/**
 * Reverse the most recent `applyReview` for a card: delete the review log and
 * restore the captured pre-state snapshot. A previously undone review is a
 * no-op. An older review cannot roll back a more recent session's rating.
 */
export async function revertReview(
  cardId: string,
  logId: string,
  snapshot: ReviewSnapshot,
): Promise<void> {
  await db.transaction("rw", [db.flashcards, db.reviewLogs], async () => {
    const card = await db.flashcards.get(cardId);
    if (!card) throw new Error(`Flashcard not found: ${cardId}`);
    const log = await db.reviewLogs.get(logId);
    if (!log) return;
    if (
      log.flashcardId !== cardId ||
      card.reviewCount !== snapshot.reviewCount + 1 ||
      card.lastReviewedAt !== log.reviewedAt
    ) {
      throw new Error("A newer review already exists for this card.");
    }
    await db.reviewLogs.delete(logId);
    await db.flashcards.update(cardId, {
      ease: snapshot.ease,
      interval: snapshot.interval,
      repetitions: snapshot.repetitions,
      dueAt: snapshot.dueAt,
      lastReviewedAt: snapshot.lastReviewedAt,
      lastRating: snapshot.lastRating,
      reviewCount: snapshot.reviewCount,
      successCount: snapshot.successCount,
      againCount: snapshot.againCount,
      lapses: snapshot.lapses,
      leech: snapshot.leech,
      updatedAt: snapshot.updatedAt,
    });
  });
}

export async function listReviewLogs(
  flashcardId: string,
): Promise<ReviewLogRecord[]> {
  const items = await db.reviewLogs
    .where("flashcardId")
    .equals(flashcardId)
    .toArray();
  return items.sort((a, b) => b.reviewedAt - a.reviewedAt);
}
