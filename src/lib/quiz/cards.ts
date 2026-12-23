import { normalizeSearch } from "@/lib/utils/normalize-search";
import { answerForIndex } from "./session";
import type { QuizItem, QuizMcqItem, QuizSessionRecord } from "./types";

export type QuizCardContent = {
  question: string;
  answer: string;
  questionEn?: string;
  answerEn?: string;
};

/** Questions answered wrongly. An ungraded answer is not a mistake yet. */
export function missedIndexes(session: Pick<QuizSessionRecord, "items" | "answers">): number[] {
  return session.items.flatMap((_, index) =>
    answerForIndex(session, index)?.correct === false ? [index] : []);
}

// Matched against folded text (no diacritics, lower case).
const NEEDS_OPTIONS = /asagidaki|hangisi|hangileri|siklar|secenek|following|which (of|one|statement|option)|\boptions?\b|\bexcept\b/;
const REFERS_TO_OPTIONS = /^(hepsi|hicbiri|yukaridaki|all of|none of|both )|\b[a-d] (ve|and) [a-d]\b/;

/** Whether the question makes no sense without its options. Erring towards
 *  "yes" only makes the card longer. */
export function needsOptions(item: QuizMcqItem): boolean {
  return [item.q, item.qEn ?? ""].some((text) => NEEDS_OPTIONS.test(normalizeSearch(text)))
    || item.choices.some((choice) => REFERS_TO_OPTIONS.test(normalizeSearch(choice)));
}

const letter = (index: number): string => String.fromCharCode(65 + index);
const paragraphs = (...parts: (string | undefined)[]): string => parts.filter(Boolean).join("\n\n");

function mcqSide(
  q: string,
  choices: string[],
  correctIndex: number,
  explanation: string | undefined,
  withOptions: boolean,
): { question: string; answer: string } {
  const correct = choices[correctIndex] ?? "";
  if (!withOptions) return { question: q, answer: paragraphs(correct, explanation) };
  return {
    question: paragraphs(q, choices.map((choice, i) => `${letter(i)}) ${choice}`).join("\n")),
    answer: paragraphs(`${letter(correctIndex)}) ${correct}`, explanation),
  };
}

/** Flashcard text built only from what the quiz already stores. */
export function cardContent(item: QuizItem): QuizCardContent {
  if (item.kind === "open") {
    return {
      question: item.q,
      answer: item.rubric,
      ...(item.qEn ? { questionEn: item.qEn, answerEn: item.rubricEn ?? item.rubric } : {}),
    };
  }
  const withOptions = needsOptions(item);
  const base = mcqSide(item.q, item.choices, item.correctIndex, item.explanation, withOptions);
  if (!item.qEn) return base;
  const en = mcqSide(
    item.qEn,
    item.choices.map((choice, i) => item.choicesEn?.[i] ?? choice),
    item.correctIndex,
    item.explanationEn ?? item.explanation,
    withOptions,
  );
  return { ...base, questionEn: en.question, answerEn: en.answer };
}

/** Whether this question already has a card. Within its own quiz the place of
 *  the question decides, so an edited card still counts; a retried quiz is a new
 *  session, there the text decides. */
export function isCardForQuestion(
  card: {
    question: string;
    answer: string;
    generatedFrom?: { kind: string; quizSessionId?: string; quizItemIndex?: number } | undefined;
  },
  quizSessionId: string,
  index: number,
  item: QuizItem,
): boolean {
  const from = card.generatedFrom;
  if (from?.kind !== "quiz") return false;
  if (from.quizSessionId === quizSessionId && from.quizItemIndex === index) return true;
  const content = cardContent(item);
  return card.question === content.question && card.answer === content.answer;
}
