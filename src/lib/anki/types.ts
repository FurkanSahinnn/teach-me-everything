export type AnkiProgress = {
  ease: number;
  interval: number;
  repetitions: number;
  lapses: number;
  reviews: number;
  dueAt: number;
};

export type AnkiCard = {
  /** Anki's deck name, levels separated by `::`. */
  deck: string;
  question: string;
  answer: string;
  tags: string[];
  /** `noteKey` ties the cards of one note together until a group id is made. */
  cloze?: { text: string; index: number; noteKey: string; extra?: string };
  suspended?: true;
  progress?: AnkiProgress;
};

export type AnkiSkipped = {
  emptyFront: number;
  imageOnly: number;
  cloze: number;
  emptyAnswer: number;
  tooLong: number;
};

export type ReadResult = {
  cards: AnkiCard[];
  skipped: AnkiSkipped;
  /** Cards that lost a picture or a sound. */
  mediaCards: number;
  hasProgress: boolean;
};

export type MediaLabels = { image: string; sound: string };

export type AnkiErrorCode =
  | "too_large"
  | "too_many"
  | "broken"
  | "encrypted"
  | "no_collection"
  | "unsupported";

export class AnkiError extends Error {
  constructor(readonly code: AnkiErrorCode) {
    super(code);
    this.name = "AnkiError";
  }
}

export type AnkiLimits = {
  maxFileBytes: number;
  maxCollectionBytes: number;
  maxEntries: number;
  maxNotes: number;
  maxCards: number;
  /** Text of all cards together. */
  maxOutputChars: number;
};

export const ANKI_LIMITS: AnkiLimits = {
  maxFileBytes: 300_000_000,
  maxCollectionBytes: 250_000_000,
  maxEntries: 100_000,
  maxNotes: 50_000,
  maxCards: 100_000,
  maxOutputChars: 100_000_000,
};

/** One field (or rendered card side) as written in Anki; longer ones are not converted. */
export const MAX_FIELD_CHARS = 100_000;
/** One side of an imported card; longer ones would stall the card list. */
export const MAX_SIDE_CHARS = 20_000;
