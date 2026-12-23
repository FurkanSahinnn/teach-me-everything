import { describe, expect, it } from "vitest";
import {
  buildClozeCards,
  clozeIndexes,
  clozeParts,
  clozeRevealedText,
  nextClozeIndex,
  parseCloze,
  wrapCloze,
} from "./cloze";

const PARIS = "Paris, {{c1::Fransa}}'nın başkentidir; nehri {{c2::Seine::ırmak adı}}.";

function errorOf(text: string): string | undefined {
  const result = parseCloze(text);
  return result.ok ? undefined : result.error.code;
}

describe("parseCloze", () => {
  it("reads deletions with their number, hidden words and hint", () => {
    const result = parseCloze(PARIS);
    expect(result.ok && result.segments.filter((segment) => segment.kind === "cloze")).toMatchObject([
      { index: 1, answer: "Fransa" },
      { index: 2, answer: "Seine", hint: "ırmak adı" },
    ]);
  });

  it("keeps LaTeX braces, `::` inside braces and line breaks inside a deletion", () => {
    expect(buildClozeCards("Sonuç {{c1::\\frac{a}{b}}} olur.")).toEqual([
      { index: 1, question: "Sonuç [...] olur.", answer: "\\frac{a}{b}" },
    ]);
    expect(buildClozeCards("$x^{{c1::{2}}}$")[0]?.answer).toBe("{2}");
    expect(buildClozeCards("{{c1::\\{a\\}}} kümesi")[0]?.answer).toBe("\\{a\\}");
    expect(buildClozeCards("Tür {{c1::std{a::b}}}")[0]?.answer).toBe("std{a::b}");
    expect(buildClozeCards("İlk satır\n{{c1::ikinci\nsatır}}")).toEqual([
      { index: 1, question: "İlk satır\n[...]", answer: "ikinci\nsatır" },
    ]);
  });

  it.each([
    ["", "empty"],
    ["   \n", "empty"],
    ["Boşluk yok", "no_cloze"],
    ["{{c1::açık kaldı", "unclosed"],
    ["{{c1::tek}", "unclosed"],
    ["{{c1::}}", "empty_answer"],
    ["{{c1::  ::ipucu}}", "empty_answer"],
    ["{{c1::dış {{c2::iç}}}}", "nested"],
    ["{{c0::sıfır}}", "malformed"],
    ["{{c1:tek iki nokta}}", "malformed"],
    ["{{c::sayısız}}", "malformed"],
  ])("rejects %j as %s", (text, code) => {
    expect(errorOf(text)).toBe(code);
    expect(buildClozeCards(text)).toEqual([]);
    expect(clozeIndexes(text)).toEqual([]);
  });

  it("leaves braces that are not cloze markup alone", () => {
    expect(clozeRevealedText("LaTeX {{a}} ve {{c}} ile {{c1::x}}")).toBe("LaTeX {{a}} ve {{c}} ile x");
  });
});

describe("cards made from a text", () => {
  it("asks one blank per number and shows the others as plain words", () => {
    expect(clozeIndexes(PARIS)).toEqual([1, 2]);
    expect(buildClozeCards(PARIS)).toEqual([
      { index: 1, question: "Paris, [...]'nın başkentidir; nehri Seine.", answer: "Fransa" },
      { index: 2, question: "Paris, Fransa'nın başkentidir; nehri [ırmak adı].", answer: "Seine" },
    ]);
    expect(clozeRevealedText(PARIS)).toBe("Paris, Fransa'nın başkentidir; nehri Seine.");
  });

  it("hides every deletion that shares a number on one card", () => {
    expect(buildClozeCards("{{c1::Işık}} ve {{c1::ses}} dalgadır; {{c1::ses}} boyunadır.")).toEqual([
      { index: 1, question: "[...] ve [...] dalgadır; [...] boyunadır.", answer: "Işık, ses" },
    ]);
  });

  it("splits a text into plain and asked parts for display", () => {
    expect(clozeParts(PARIS, 2)).toEqual([
      { target: false, text: "Paris, Fransa'nın başkentidir; nehri " },
      { target: true, text: "Seine", hint: "ırmak adı" },
      { target: false, text: "." },
    ]);
    expect(clozeParts(PARIS, 3)).toBeNull();
    expect(clozeParts("{{c1::", 1)).toBeNull();
  });
});

describe("writing markup", () => {
  it("counts the next free number, also while the text is unfinished", () => {
    expect(nextClozeIndex("yok")).toBe(1);
    expect(nextClozeIndex("{{c2::a}} {{c5::b}} {{c1::")).toBe(6);
  });

  it("wraps the selected words, without the spaces around them", () => {
    const text = "Işık bir dalgadır";
    const first = wrapCloze(text, 0, 5);
    expect(first).toEqual({ ok: true, text: "{{c1::Işık}} bir dalgadır", selectionStart: 12, selectionEnd: 12 });
    if (!first.ok) return;
    const start = first.text.indexOf("dalga");
    const second = wrapCloze(first.text, start, start + "dalga".length);
    expect(second.ok && second.text).toBe("{{c1::Işık}} bir {{c2::dalga}}dır");
  });

  it("wraps LaTeX that stays balanced", () => {
    const result = wrapCloze("x = \\frac{a}{b}", 4, 15);
    expect(result.ok && result.text).toBe("x = {{c1::\\frac{a}{b}}}");
  });

  it.each([
    ["kelime", 2, 2, "empty_selection"],
    ["a   b", 1, 4, "empty_selection"],
    ["{{c1::bir}} iki", 6, 9, "overlap"],
    ["{{c1::bir}} iki", 0, 15, "overlap"],
    ["x^{2} eder", 0, 3, "unwrappable"],
    ["a::b", 0, 4, "unwrappable"],
    ["{{c1::açık seçim", 11, 16, "unclosed"],
  ])("refuses to wrap %j from %i to %i (%s)", (text, start, end, code) => {
    const result = wrapCloze(text, start, end);
    expect(!result.ok && result.error.code).toBe(code);
  });
});

it("never gives a new blank the number of a saved card that was removed from the text", () => {
  // Paris had c2 and was unwrapped; 1789 must not inherit its card.
  expect(nextClozeIndex("{{c1::Fransa}} Paris 1789", [1, 2])).toBe(3);
  expect(nextClozeIndex("{{c4::Fransa}}", [1, 2])).toBe(5);
});
