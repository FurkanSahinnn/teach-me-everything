/** Collects the cards of a file and enforces the limits both readers share. */
import { ANKI_LIMITS, AnkiError, MAX_SIDE_CHARS, type AnkiCard, type AnkiLimits, type ReadResult } from "./types";

export function createResult(limits: Partial<Pick<AnkiLimits, "maxCards" | "maxOutputChars">> = {}): {
  result: ReadResult;
  add: (card: AnkiCard, media: boolean) => void;
} {
  const { maxCards = ANKI_LIMITS.maxCards, maxOutputChars = ANKI_LIMITS.maxOutputChars } = limits;
  const result: ReadResult = {
    cards: [],
    skipped: { emptyFront: 0, imageOnly: 0, cloze: 0, emptyAnswer: 0, tooLong: 0 },
    mediaCards: 0,
    hasProgress: false,
  };
  let chars = 0;
  return {
    result,
    add(card, media) {
      const sides = [card.question, card.answer, card.cloze?.text ?? "", card.cloze?.extra ?? ""];
      if (sides.some((side) => side.length > MAX_SIDE_CHARS)) {
        result.skipped.tooLong += 1;
        return;
      }
      if (result.cards.length >= maxCards) throw new AnkiError("too_many");
      for (const text of [...sides, ...card.tags]) chars += text.length;
      if (chars > maxOutputChars) throw new AnkiError("too_large");
      if (media) result.mediaCards += 1;
      if (card.progress) result.hasProgress = true;
      result.cards.push(card);
    },
  };
}
