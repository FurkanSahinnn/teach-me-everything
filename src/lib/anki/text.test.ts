import { describe, expect, it } from "vitest";
import { readAnkiText } from "./text";

const bare = (content: string, name = "liste.txt") =>
  readAnkiText(content, name).cards.map(({ deck, question, answer }) => [deck, question, answer]);

describe("readAnkiText", () => {
  it("follows Anki's header lines", () => {
    const content = [
      "#separator:tab",
      "#html:true",
      "#notetype column:1",
      "#deck column:2",
      "#tags column:5",
      'Basic\tAna::Alt\t"<b>çok</b><br>satırlı\nsoru ""tırnaklı"""\tcevap\tfizik optik',
      "Basic (and reversed card)\tDil\tsu\twater\t",
      "Cloze\tDil\t{{c1::Paris}} güzel\tnot\t",
    ].join("\r\n");
    const result = readAnkiText(content, "x.txt");
    expect(result.cards.map(({ deck, question, answer }) => [deck, question, answer])).toEqual([
      ["Ana::Alt", '**çok**\nsatırlı soru "tırnaklı"', "cevap"],
      ["Dil", "su", "water"],
      ["Dil", "water", "su"],
      ["Dil", "[...] güzel", "Paris\n\nnot"],
    ]);
    expect(result.cards[0]!.tags).toEqual(["fizik", "optik"]);
  });

  it("guesses the separator and names the deck after the file when there is no header", () => {
    expect(bare('soru;"iki\nsatır"\n\nb;c\n', "liste.csv")).toEqual([["liste", "soru", "iki\nsatır"], ["liste", "b", "c"]]);
    expect(bare("soru, ek\tcevap", "a.tsv")).toEqual([["a", "soru, ek", "cevap"]]);
    expect(bare("x<y,z")).toEqual([["liste", "x<y", "z"]]);
  });

  it("counts rows that cannot become a card and honours #html:false", () => {
    const result = readAnkiText("#separator:comma\n#html:false\n<b>a</b>,\\(x\\)\n,boş\nyalnız", "a.csv");
    expect(result.cards.map(({ question, answer }) => [question, answer])).toEqual([["<b>a</b>", "$x$"]]);
    expect(result.skipped).toMatchObject({ emptyFront: 1, emptyAnswer: 1 });
  });

  it("refuses binary content and too many rows", () => {
    expect(() => readAnkiText("a\u0000b", "a.txt")).toThrow(expect.objectContaining({ code: "broken" }));
    expect(() => readAnkiText("a,b\nc,d\ne,f", "a.csv", { maxNotes: 2 })).toThrow(expect.objectContaining({ code: "too_many" }));
  });
});

it("limits the number of cards, not only of rows", () => {
  expect(() => readAnkiText("#separator:tab\n{{c1::a}}{{c2::b}}{{c3::c}}\tx", "a.txt", { maxCards: 2 }))
    .toThrow(expect.objectContaining({ code: "too_many" }));
});

it("skips and counts cards that are too long, and accepts an inherited separator name", () => {
  const long = "a".repeat(20_001);
  const result = readAnkiText(`#separator:tab\n${long}\tb\nb\t${long}\n{{c1::x}} ${long}\t\nkısa\tevet`, "a.txt");
  expect(result.cards.map((card) => card.question)).toEqual(["kısa"]);
  expect(result.skipped.tooLong).toBe(3);
  expect(() => readAnkiText("#separator:constructor\nacb", "a.txt")).not.toThrow();
});

it("stops when the text of all cards together grows past the limit", () => {
  expect(() => readAnkiText("aaaaaaaaaa\tb\ncccccccccc\td", "a.txt", { maxOutputChars: 15 }))
    .toThrow(expect.objectContaining({ code: "too_large" }));
});
