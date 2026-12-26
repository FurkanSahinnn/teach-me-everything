import { expect, it, vi } from "vitest";
import type { QuizItem } from "@/lib/quiz/types";
import { translateQuizItems } from "./translate-items";

const byId = new Map<string, Record<string, string>>();
vi.mock("@/lib/ai/translate", () => ({ runTranslate: async () => ({ byId, partial: true }) }));

const ITEMS: QuizItem[] = [
  { kind: "mcq", q: "Soru", choices: ["a", "b", "c", "d"], correctIndex: 2, explanation: "Neden", sourceChunkId: "#1" },
  { kind: "open", q: "Açıkla", rubric: "Ölçüt" },
];

it("keeps Turkish in the base fields, choices in order and untranslated text as it was", async () => {
  byId.clear();
  byId.set("0", { q: "Question", choice_0: "A", choice_1: "B", choice_2: "C", explanation: "Why" });
  const { items, partial } = await translateQuizItems(ITEMS, { primary: "tr", translateTo: "en", modelId: "m", apiKey: "k" });
  expect(partial).toBe(true);
  expect(items).toEqual([
    { ...ITEMS[0], qEn: "Question", choicesEn: ["A", "B", "C", "d"], explanationEn: "Why" },
    { ...ITEMS[1], qEn: "Açıkla", rubricEn: "Ölçüt" },
  ]);
});

it("swaps the languages when the quiz was written in English", async () => {
  byId.clear();
  byId.set("0", { q: "Açıkla", rubric: "Ölçüt" });
  const { items } = await translateQuizItems(
    [{ kind: "open", q: "Explain", rubric: "Key" }],
    { primary: "en", translateTo: "tr", modelId: "m", apiKey: "k" },
  );
  expect(items).toEqual([{ kind: "open", q: "Açıkla", rubric: "Ölçüt", qEn: "Explain", rubricEn: "Key" }]);
});
