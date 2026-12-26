import type { FlashcardRecord } from "@/lib/db/types";
import type { QuizAnswer, QuizItem } from "@/lib/quiz/types";

type Pick = (tr: string, en: string) => string;

const compose = (request: string, ...facts: (string | undefined)[]): string => `${request}\n\n${facts.filter(Boolean).join("\n")}`;

/** Asks the tutor where a wrong quiz answer went wrong. */
export function mistakeQuestion(item: QuizItem, answer: QuizAnswer | undefined, view: "tr" | "en", pick: Pick): string {
  const en = view === "en";
  const choice = (index: number | null): string | undefined =>
    item.kind !== "mcq" || index === null ? undefined : (en ? item.choicesEn?.[index] : undefined) ?? item.choices[index];
  const given = answer?.kind === "open" ? answer.text.trim() : answer ? choice(answer.selectedIndex) : undefined;
  const expected = item.kind === "mcq" ? choice(item.correctIndex) : en ? item.rubricEn ?? item.rubric : item.rubric;
  return compose(
    pick("Bu soruyu yanlış yanıtladım. Nerede hata yaptığımı açıklar mısın?", "I got this question wrong. Can you explain where I went wrong?"),
    `${pick("Soru", "Question")}: ${en ? item.qEn ?? item.q : item.q}`,
    given && `${pick("Yanıtım", "My answer")}: ${given}`,
    `${pick("Doğru cevap", "Correct answer")}: ${expected ?? ""}`,
  );
}

/** Asks the tutor to explain a card the learner could not recall. */
export function cardQuestion(card: FlashcardRecord, view: "tr" | "en", pick: Pick): string {
  const en = view === "en" && !card.cloze;
  return compose(
    pick("Bu kartı tam anlayamadım. Açıklar mısın?", "I don’t fully understand this card. Can you explain it?"),
    `${pick("Soru", "Question")}: ${en ? card.questionEn ?? card.question : card.question}`,
    `${pick("Cevap", "Answer")}: ${en ? card.answerEn ?? card.answer : card.answer}`,
  );
}
