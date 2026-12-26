import { expect, it } from "vitest";
import type { FlashcardRecord } from "@/lib/db/types";
import type { QuizItem } from "@/lib/quiz/types";
import { cardQuestion, mistakeQuestion } from "./tutor-question";

const tr = (text: string) => text;
const en = (_: string, text: string) => text;
const mcq: QuizItem = { kind: "mcq", q: "Soru?", qEn: "Question?", choices: ["bir", "iki"], choicesEn: ["one", "two"], correctIndex: 1 };

it("states the question, the wrong choice and the right one in the language on screen", () => {
  const answer = { itemIndex: 0, kind: "mcq", selectedIndex: 0, correct: false, answeredAt: 1 } as const;
  expect(mistakeQuestion(mcq, answer, "tr", tr)).toBe(
    "Bu soruyu yanlış yanıtladım. Nerede hata yaptığımı açıklar mısın?\n\nSoru: Soru?\nYanıtım: bir\nDoğru cevap: iki",
  );
  expect(mistakeQuestion(mcq, answer, "en", en)).toMatch(/Question: Question\?\nMy answer: one\nCorrect answer: two$/);
  expect(mistakeQuestion(mcq, { ...answer, selectedIndex: null }, "tr", tr)).not.toContain("Yanıtım");
});

it("uses the written answer and the rubric of an open question", () => {
  expect(mistakeQuestion(
    { kind: "open", q: "Neden?", rubric: "Frekans" },
    { itemIndex: 0, kind: "open", text: " Renk ", correct: false, answeredAt: 1 }, "tr", tr,
  )).toMatch(/Soru: Neden\?\nYanıtım: Renk\nDoğru cevap: Frekans$/);
});

it("asks about a card", () => {
  const card = { question: "Q", answer: "A", questionEn: "Q-en" } as FlashcardRecord;
  expect(cardQuestion(card, "en", en)).toMatch(/Question: Q-en\nAnswer: A$/);
});
