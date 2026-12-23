import type { AnkiCard } from "@/lib/anki/types";
import { newId } from "@/lib/utils/id";
import { listDecksByWorkspace, createDeck, listFlashcardsByWorkspace, SM2_DEFAULTS } from "./flashcards";
import { db } from "./schema";
import type { FlashcardRecord } from "./types";

const BATCH = 200;

export type AnkiImportInput = {
  workspaceId: string;
  /** Colour of the decks that have to be created. */
  color: string;
  cards: AnkiCard[];
  keepProgress: boolean;
  signal?: AbortSignal;
  onProgress?: (saved: number, total: number) => void;
};

export type AnkiImportResult = { imported: number; duplicates: number; decksCreated: number };

/** `Ana::Alt` in Anki is the deck "Ana / Alt" here. */
export function ankiDeckName(name: string): string {
  return name.split("::").map((part) => part.trim()).filter(Boolean).join(" / ");
}

const normalize = (text: string): string => text.normalize("NFC").replace(/\s+/g, " ").trim();

type Comparable = Pick<FlashcardRecord, "question" | "answer"> & { cloze?: { text: string; index: number } | undefined };

function contentKey(card: Comparable): string {
  return JSON.stringify(card.cloze
    ? ["cloze", normalize(card.cloze.text), card.cloze.index]
    : ["basic", normalize(card.question), normalize(card.answer)]);
}

/**
 * Saves imported cards in one transaction, so a cancel or a failure leaves
 * nothing behind. Cards already in the workspace are not added again.
 */
export async function importAnkiCards({
  workspaceId,
  color,
  cards,
  keepProgress,
  signal,
  onProgress,
}: AnkiImportInput): Promise<AnkiImportResult> {
  const stopIfCancelled = (): void => {
    if (signal?.aborted) throw new Error("cancelled");
  };
  return db.transaction("rw", [db.decks, db.flashcards], async () => {
    stopIfCancelled();
    const existing = await listFlashcardsByWorkspace(workspaceId);
    const seen = new Set(existing.map(contentKey));
    // Cloze cards already here lend their group id to new siblings.
    const groups = new Map<string, string>();
    for (const card of existing) {
      if (card.cloze) groups.set(normalize(card.cloze.text), card.cloze.groupId);
    }

    const fresh = cards.filter((card) => {
      const key = contentKey(card);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    const decks = new Map<string, string>();
    for (const deck of await listDecksByWorkspace(workspaceId)) {
      if (deck.nameEn) decks.set(deck.nameEn, deck.id);
      decks.set(deck.name, deck.id);
    }
    let decksCreated = 0;
    for (const card of fresh) {
      const name = ankiDeckName(card.deck);
      if (!name || decks.has(name)) continue;
      decks.set(name, (await createDeck({ workspaceId, color, name })).id);
      decksCreated += 1;
    }

    const now = Date.now();
    const noteGroups = new Map<string, string>();
    const records = fresh.map((card, index): FlashcardRecord => {
      const progress = keepProgress ? card.progress : undefined;
      // Keeps the file's order in lists that sort by creation time.
      const createdAt = now - (fresh.length - index);
      let cloze: FlashcardRecord["cloze"];
      if (card.cloze) {
        const groupId = noteGroups.get(card.cloze.noteKey) ?? groups.get(normalize(card.cloze.text)) ?? newId("cloze");
        noteGroups.set(card.cloze.noteKey, groupId);
        const { text, index: number, extra } = card.cloze;
        cloze = { text, index: number, groupId, ...(extra ? { extra } : {}) };
      }
      return {
        id: newId("card"),
        workspaceId,
        deckId: decks.get(ankiDeckName(card.deck)),
        question: card.question,
        answer: card.answer,
        tags: card.tags,
        ...(cloze ? { cloze } : {}),
        generatedFrom: { kind: "import", generatedAt: now },
        ease: progress?.ease ?? SM2_DEFAULTS.ease,
        interval: progress?.interval ?? SM2_DEFAULTS.interval,
        repetitions: progress?.repetitions ?? SM2_DEFAULTS.repetitions,
        dueAt: progress?.dueAt ?? createdAt,
        lastReviewedAt: null,
        lastRating: null,
        reviewCount: progress?.reviews ?? 0,
        successCount: progress ? Math.max(0, progress.reviews - progress.lapses) : 0,
        againCount: progress?.lapses ?? 0,
        lapses: progress?.lapses ?? 0,
        leech: (progress?.lapses ?? 0) >= 8,
        createdAt,
        updatedAt: now,
      };
    });

    for (let from = 0; from < records.length; from += BATCH) {
      stopIfCancelled();
      // Each batch is its own set of database requests, so the page can repaint.
      await db.flashcards.bulkAdd(records.slice(from, from + BATCH));
      onProgress?.(Math.min(records.length, from + BATCH), records.length);
    }
    stopIfCancelled();
    return { imported: records.length, duplicates: cards.length - records.length, decksCreated };
  });
}
