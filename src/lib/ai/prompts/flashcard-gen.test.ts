import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  buildFlashcardGenSystem,
  clampCount,
  dedupeFlashcardCards,
  parseFlashcardGenOutput,
  type FlashcardGenCard,
} from "./flashcard-gen";

const CARD_A = { question: "Q1", answer: "A1" };
const CARD_B = { question: "Q2", answer: "A2", tags: ["sample"] };

describe("parseFlashcardGenOutput", () => {
  it("parses a plain JSON `{cards: [...]}` payload", () => {
    const json = JSON.stringify({ cards: [CARD_A, CARD_B] });
    const out = parseFlashcardGenOutput(json);
    expect(out.cards).toHaveLength(2);
    expect(out.cards[0]).toEqual(CARD_A);
    expect(out.cards[1]).toMatchObject({ question: "Q2", tags: ["sample"] });
  });

  it("strips a leading ```json markdown fence", () => {
    const wrapped = "```json\n" + JSON.stringify({ cards: [CARD_A] }) + "\n```";
    const out = parseFlashcardGenOutput(wrapped);
    expect(out.cards).toHaveLength(1);
    expect(out.cards[0]?.question).toBe("Q1");
  });

  it("tolerates a leading prose preamble before the JSON", () => {
    const raw =
      "Sure! Here is the JSON you asked for:\n\n" +
      JSON.stringify({ cards: [CARD_A, CARD_B] });
    const out = parseFlashcardGenOutput(raw);
    expect(out.cards).toHaveLength(2);
  });

  it("accepts a bare array (no `cards` wrapper)", () => {
    const json = JSON.stringify([CARD_A, CARD_B]);
    const out = parseFlashcardGenOutput(json);
    expect(out.cards).toHaveLength(2);
  });

  it("filters cards that are missing question or answer", () => {
    const json = JSON.stringify({
      cards: [
        CARD_A,
        { question: "" }, // missing answer
        { answer: "lone answer" }, // missing question
        { question: "  ", answer: "whitespace q" },
        CARD_B,
      ],
    });
    const out = parseFlashcardGenOutput(json);
    expect(out.cards).toHaveLength(2);
    expect(out.cards.map((c) => c.question)).toEqual(["Q1", "Q2"]);
  });

  it("throws when the response contains no JSON object", () => {
    expect(() => parseFlashcardGenOutput("just some plain text")).toThrow(
      /no JSON object/i,
    );
  });
});

describe("dedupeFlashcardCards", () => {
  it("removes identical questions, keeping the first occurrence", () => {
    const dup: FlashcardGenCard[] = [
      { question: "What is X?", answer: "first" },
      { question: "What is X?", answer: "second" },
      { question: "What is Y?", answer: "y" },
    ];
    const out = dedupeFlashcardCards(dup);
    expect(out).toHaveLength(2);
    expect(out[0]?.answer).toBe("first");
    expect(out[1]?.question).toBe("What is Y?");
  });

  it("normalizes case and punctuation when comparing", () => {
    const dup: FlashcardGenCard[] = [
      { question: "Define entropy.", answer: "a" },
      { question: "DEFINE ENTROPY?", answer: "b" },
      { question: "  define   entropy ", answer: "c" },
    ];
    const out = dedupeFlashcardCards(dup);
    expect(out).toHaveLength(1);
    expect(out[0]?.answer).toBe("a");
  });

  it("collapses internal whitespace", () => {
    const dup: FlashcardGenCard[] = [
      { question: "Hilbert\tspace?", answer: "1" },
      { question: "Hilbert  space?", answer: "2" },
      { question: "Banach space?", answer: "3" },
    ];
    const out = dedupeFlashcardCards(dup);
    expect(out).toHaveLength(2);
    expect(out.map((c) => c.answer)).toEqual(["1", "3"]);
  });

  it("returns an empty array for empty input", () => {
    expect(dedupeFlashcardCards([])).toEqual([]);
  });
});

describe("clampCount + buildFlashcardGenSystem (smoke)", () => {
  it("clamps card count to [1, 20]", () => {
    expect(clampCount(0)).toBe(1);
    expect(clampCount(50)).toBe(20);
    expect(clampCount(7.6)).toBe(8); // rounds
    expect(clampCount(Number.NaN)).toBe(1);
  });

  it("emits a system block with cache_control on the source payload", () => {
    const blocks = buildFlashcardGenSystem({
      source: { title: "QFT", type: "pdf" },
      chunks: [
        { index: 0, section: "Intro", text: "ground state energy", page: 1 },
      ],
      locale: "en",
      count: 5,
      mode: "batch",
    });
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.text).toContain("Output format");
    expect(blocks[1]?.cache_control).toEqual({ type: "ephemeral" });
    expect(blocks[1]?.text).toContain("ground state energy");
  });

  it("appends a Chat-context block only when mode === 'single' and chatContext is set", () => {
    const base = {
      source: { title: "QFT", type: "pdf" as const },
      chunks: [{ index: 0, text: "free field theory", page: 1 }],
      locale: "en" as const,
      count: 5,
    };
    // single + chatContext → 3 blocks (rules, source, context)
    const withCtx = buildFlashcardGenSystem({
      ...base,
      mode: "single",
      chatContext: "User: what is φ⁴?\nAssistant: a quartic interaction term.",
    });
    expect(withCtx).toHaveLength(3);
    expect(withCtx[2]?.text).toContain("Chat context");
    expect(withCtx[2]?.text).toContain("quartic interaction");
    // single without chatContext → 2 blocks (skip the context block)
    const noCtx = buildFlashcardGenSystem({ ...base, mode: "single" });
    expect(noCtx).toHaveLength(2);
    // batch + chatContext → still 2 blocks (context ignored in batch mode)
    const batch = buildFlashcardGenSystem({
      ...base,
      mode: "batch",
      chatContext: "ignored",
    });
    expect(batch).toHaveLength(2);
  });

  it("makes the chunk citation mandatory only when citations are required", () => {
    const base = {
      source: { title: "Fizik", type: "note" as const },
      chunks: [{ index: 1, section: "Fizik/Giriş.md", text: "Foton" }],
      count: 5,
      mode: "batch" as const,
    };
    for (const locale of ["tr", "en"] as const) {
      const required = buildFlashcardGenSystem({ ...base, locale, requireCitations: true })[0]?.text ?? "";
      const optional = buildFlashcardGenSystem({ ...base, locale })[0]?.text ?? "";
      expect(required).toMatch(/sourceChunkId[^\n]*(zorunlu|required)/i);
      expect(required).not.toMatch(/"sourceChunkId"[^\n]*(opsiyonel|optional)/);
      expect(optional).toMatch(/"sourceChunkId"[^\n]*(opsiyonel|optional)/);
    }
  });
});

describe("card types", () => {
  const input = {
    source: { title: "T", type: "pdf" as const, author: "A" },
    chunks: [{ index: 0, section: "S", text: "x", page: 1 }],
    count: 5,
    chatContext: "c",
  };
  const everyQaPrompt = (cardType?: "qa") => {
    const all: unknown[] = [];
    for (const locale of ["tr", "en"] as const)
      for (const mode of ["batch", "single"] as const)
        for (const requireCitations of [false, true])
          all.push(buildFlashcardGenSystem({ ...input, locale, mode, requireCitations, keepEnglishTerms: locale === "tr", ...(cardType ? { cardType } : {}) }));
    return createHash("sha256").update(JSON.stringify(all)).digest("hex");
  };

  it("leaves the question-answer prompt exactly as it was", () => {
    // Hash of the prompts before card types existed.
    const before = "a5fcace58c1a790bdb18bc3480afab63eb68c2bee9aa5fceaba7c13414202e53";
    expect(everyQaPrompt()).toBe(before);
    expect(everyQaPrompt("qa")).toBe(before);
  });

  it.each(["tr", "en"] as const)("asks for marked sentences (%s)", (locale) => {
    const rules = (cardType: "cloze" | "mixed") =>
      buildFlashcardGenSystem({ ...input, locale, mode: "batch", requireCitations: true, cardType })[0]!.text;
    expect(rules("cloze")).toContain("{{c1::");
    expect(rules("cloze")).toMatch(/"text"/);
    expect(rules("cloze")).not.toMatch(/"question"/);
    expect(rules("cloze")).toMatch(/sourceChunkId[^\n]*(zorunlu|required)/i);
    expect(rules("mixed")).toContain("{{c1::");
    expect(rules("mixed")).toMatch(/"question"/);
  });

  const CLOZE = "Işık bir {{c1::dalga}} olarak yayılır.";
  const answer = JSON.stringify({
    cards: [
      { text: CLOZE, tags: ["fizik"], sourceChunkId: "#1" },
      { text: "Boşluğu olmayan cümle." },
      { text: "Kapanmamış {{c1::boşluk" },
      { question: "Q", answer: "A" },
    ],
  });

  it("keeps the valid sentences and counts what it dropped", () => {
    expect(parseFlashcardGenOutput(answer, "cloze")).toEqual({
      cards: [{ cloze: CLOZE, question: "Işık bir [...] olarak yayılır.", answer: "dalga", tags: ["fizik"], sourceChunkId: "#1" }],
      dropped: 3,
    });
    const mixed = parseFlashcardGenOutput(answer, "mixed");
    expect(mixed.cards.map((card) => card.answer)).toEqual(["dalga", "A"]);
    expect(mixed.dropped).toBe(2);
  });

  it("returns no cards instead of failing when every sentence is invalid", () => {
    expect(parseFlashcardGenOutput('{"cards":[{"text":"yok"}]}', "cloze")).toEqual({ cards: [], dropped: 1 });
  });
});
