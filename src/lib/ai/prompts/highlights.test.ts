import { describe, expect, it } from "vitest";
import { buildFlashcardGenSystem, type FlashcardGenCardType } from "./flashcard-gen";
import { highlightPassageText } from "./highlights";
import { buildQuizGenSystem } from "./quiz-gen";

const base = {
  source: { title: "Optics", type: "pdf" as const },
  chunks: [{ index: 1, text: highlightPassageText({ text: "Light bends", context: "Around it" }) }],
  count: 5,
};

describe.each(["tr", "en"] as const)("generators fed with highlights (%s)", (locale) => {
  it.each(["qa", "cloze", "mixed"] as FlashcardGenCardType[])("tells the model to make %s cards from the highlighted part only", (cardType) => {
    const input = { ...base, locale, cardType, mode: "batch" as const };
    const [rules, source] = buildFlashcardGenSystem({ ...input, fromHighlights: true });
    expect(rules?.text).toMatch(/`<highlighted>`/);
    // Three cards per section at most makes no sense for a few marked lines.
    expect(rules?.text).not.toMatch(/3 cards|3'ten fazla/);
    expect(source?.text).toContain("<highlighted>\nLight bends\n</highlighted>\n<context>\nAround it\n</context>");
    expect(buildFlashcardGenSystem(input)[0]?.text).not.toMatch(/highlighted/);
  });

  it("tells the model to ask questions about the highlighted part only", () => {
    const input = { ...base, locale, mode: "mixed" as const };
    expect(buildQuizGenSystem({ ...input, fromHighlights: true })[0]?.text).toMatch(/`<highlighted>`/);
    expect(buildQuizGenSystem(input)[0]?.text).not.toMatch(/highlighted/);
  });
});
