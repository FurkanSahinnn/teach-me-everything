import { describe, expect, it } from "vitest";
import { cardContent, isCardForQuestion, missedIndexes, needsOptions } from "./cards";
import type { QuizAnswer, QuizItem, QuizMcqItem } from "./types";

const mcq = (patch: Partial<QuizMcqItem> = {}): QuizMcqItem => ({
  kind: "mcq", q: "Foton enerjisi neye bağlıdır?", choices: ["Frekans", "Kütle", "Renk", "Ses"], correctIndex: 0, ...patch,
});

describe("missedIndexes", () => {
  it("counts wrong answers only, in a mixed quiz", () => {
    const items: QuizItem[] = [mcq(), mcq(), { kind: "open", q: "A", rubric: "r" }, { kind: "open", q: "B", rubric: "r" }, mcq()];
    const answers: QuizAnswer[] = [
      { kind: "mcq", itemIndex: 0, selectedIndex: 0, correct: true, answeredAt: 1 },
      { kind: "mcq", itemIndex: 1, selectedIndex: null, correct: false, answeredAt: 1 },
      { kind: "open", itemIndex: 2, text: "x", correct: false, answeredAt: 1 },
      { kind: "open", itemIndex: 3, text: "x", correct: null, answeredAt: 1 },
    ];
    expect(missedIndexes({ items, answers })).toEqual([1, 2]);
  });
});

describe("cardContent", () => {
  it("uses the question, the correct option and the explanation", () => {
    expect(cardContent(mcq({ explanation: "E = hf." }))).toEqual({
      question: "Foton enerjisi neye bağlıdır?", answer: "Frekans\n\nE = hf.",
    });
  });

  it("answers without an explanation", () => {
    expect(cardContent(mcq()).answer).toBe("Frekans");
  });

  it("adds the options when the question cannot stand without them", () => {
    const card = cardContent(mcq({ q: "Aşağıdakilerden hangisi doğrudur?", correctIndex: 1 }));
    expect(card.question).toBe("Aşağıdakilerden hangisi doğrudur?\n\nA) Frekans\nB) Kütle\nC) Renk\nD) Ses");
    expect(card.answer).toBe("B) Kütle");
  });

  it("uses the rubric as the expected answer of an open question", () => {
    expect(cardContent({ kind: "open", q: "Fotoelektrik olayı açıkla.", rubric: "Eşik frekansı." }))
      .toEqual({ question: "Fotoelektrik olayı açıkla.", answer: "Eşik frekansı." });
  });

  it("fills the English fields of a bilingual question", () => {
    const card = cardContent(mcq({
      q: "Hangisi birincildir?", qEn: "Which of the following is primary?",
      choicesEn: ["Frequency", "Mass", "Colour", "Sound"], explanation: "Açıklama", explanationEn: "Reason",
    }));
    expect(card.questionEn).toBe("Which of the following is primary?\n\nA) Frequency\nB) Mass\nC) Colour\nD) Sound");
    expect(card.answerEn).toBe("A) Frequency\n\nReason");
    expect(cardContent({ kind: "open", q: "S", rubric: "R", qEn: "Q", rubricEn: "Re" }))
      .toEqual({ question: "S", answer: "R", questionEn: "Q", answerEn: "Re" });
  });
});

describe("needsOptions", () => {
  it.each([
    "Aşağıdakilerden hangisi bir asal sayıdır?",
    "Hangileri vektördür?",
    "Which of the following is a prime number?",
    "Which statement about entropy is false?",
  ])("needs them: %s", (q) => expect(needsOptions(mcq({ q }))).toBe(true));

  it.each(["Foton enerjisi neye bağlıdır?", "What is the unit of force?", "Işık hızı kaçtır?"])(
    "stands alone: %s", (q) => expect(needsOptions(mcq({ q }))).toBe(false));

  it("needs them when an option refers to the others", () => {
    expect(needsOptions(mcq({ choices: ["a", "b", "c", "Hepsi"] }))).toBe(true);
  });
});

describe("isCardForQuestion", () => {
  const item = mcq({ explanation: "E = hf." });
  const card = { ...cardContent(item), generatedFrom: { kind: "quiz", quizSessionId: "q1", quizItemIndex: 2 } };
  it("knows the question of its own quiz by its place, even after the card was edited", () => {
    expect(isCardForQuestion({ ...card, question: "Yeniden yazıldı" }, "q1", 2, item)).toBe(true);
    // The same stem with other options is another question.
    expect(isCardForQuestion(card, "q1", 3, mcq({ choices: ["x", "y"], explanation: "Başka." }))).toBe(false);
  });
  it("recognises the same question in another quiz by its text", () => {
    expect(isCardForQuestion(card, "q2", 0, item)).toBe(true);
    expect(isCardForQuestion(card, "q2", 0, mcq())).toBe(false);
    expect(isCardForQuestion({ ...card, generatedFrom: { kind: "batch" } }, "q2", 0, item)).toBe(false);
  });
});
