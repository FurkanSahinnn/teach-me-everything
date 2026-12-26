import { describe, expect, it } from "vitest";
import {
  chunkOverlap,
  chunksOnPages,
  flowPdfText,
  foldText,
  highlightQuote,
  linkRendered,
  linkToChunk,
  locateOnPage,
  locateQuote,
  makeQuote,
  type Quote,
} from "./quote-match";

const fold = (text: string) => foldText(text).flat;

/** The quote `text` as selected in `page`; `nth` picks a repeated one. */
function quoteIn(page: string, text: string, nth = 0): Quote {
  const flat = fold(page);
  const needle = fold(text);
  let from = flat.indexOf(needle);
  for (let i = 0; i < nth; i += 1) from = flat.indexOf(needle, from + 1);
  return makeQuote(flat, from, from + needle.length);
}

describe("foldText", () => {
  it("ignores line breaks, hyphenation, ligatures and accent encoding", () => {
    expect(fold("An exam-\nple of e\uFB03cient\u00A0text")).toBe(fold("An example of efficient text"));
    expect(fold("g\u0306u\u0308n")).toBe(fold("ğün"));
    expect(fold("soft\u00ADware")).toBe("software");
  });

  it("maps every folded character back to its source", () => {
    const { flat, origin } = foldText("a \uFB01-\n𝑥b");
    expect(flat).toBe("afixb");
    expect(origin).toEqual([0, 2, 2, 5, 7]);
  });
});

describe("locateQuote", () => {
  const page = "The first rule holds for energy in closed systems. The second rule limits energy in heat engines.";

  it("uses the surrounding text to tell repeated words apart", () => {
    const flat = fold(page);
    expect(locateQuote(flat, quoteIn(page, "energy", 0))).toBe(flat.indexOf("energy"));
    expect(locateQuote(flat, quoteIn(page, "energy", 1))).toBe(flat.lastIndexOf("energy"));
  });

  it("refuses a match whose surroundings differ, unless lenient", () => {
    const quote = quoteIn("Completely different words before energy and unrelated words after", "energy");
    const other = fold("The first rule holds for energy in closed systems.");
    expect(locateQuote(other, quote)).toBeNull();
    expect(locateQuote(other, quote, true)).toBe(other.indexOf("energy"));
  });

  it("is not fooled by a paragraph repeated with another number", () => {
    const text = (n: number) => `Step ${n} heats the sample slowly and measures its mass again.`;
    expect(locateQuote(fold(text(1)), quoteIn(text(2), "the sample slowly"))).toBeNull();
  });

  it("never picks one of two equal places", () => {
    const twice = "Same heading text here. Same heading text here.";
    const quote = { needle: "heading", before: "", after: "" };
    expect(locateQuote(fold(twice), quote)).toBeNull();
    expect(locateQuote(fold(twice), quote, true)).toBeNull();
  });
});

describe("locateOnPage", () => {
  const pages = [
    "Intro words on the first page. A long passage starts right",
    "here and fills this whole short page completely",
    "before it ends on the third page. More text follows it.",
  ];
  const all = fold(pages.join("\n"));
  const from = all.indexOf(fold("A long passage"));
  const to = all.indexOf(fold("third page.")) + fold("third page.").length;
  const quote = makeQuote(all, from, to);

  it("splits a quote that runs over several pages", () => {
    const parts = pages.map((page) => {
      const flat = fold(page);
      const part = locateOnPage(flat, quote);
      return part && flat.slice(part.from, part.to);
    });
    expect(parts).toEqual([fold("A long passage starts right"), fold(pages[1]!), fold("before it ends on the third page.")]);
  });

  it("finds nothing on a page the quote is not on", () => {
    expect(locateOnPage(fold("An unrelated page with its own words."), quote)).toBeNull();
  });

  it("does not repeat a running header on the next page", () => {
    const first = "Journal of Optics\nLight bends when it enters glass.";
    const second = "Journal of Optics\nPrisms split white light into colours.";
    const header = quoteIn(`${first}\n${second}`, "Journal of Optics", 1);
    expect(locateOnPage(fold(first), header)).toBeNull();
    expect(locateOnPage(fold(second), header)).toEqual({ from: 0, to: fold("Journal of Optics").length });
  });
});

const chunks = [
  { id: "c0", page: 1, text: "Opening words of the paper.\nEnergy is conserved in a closed sys-\ntem at all times.\nShared overlap line." },
  { id: "c1", page: 2, text: "Shared overlap line.\nEntropy grows, so energy spreads out.\nThe chapter ends here." },
  { id: "c2", page: 4, text: "A later chapter talks about engines." },
];
const document = "Opening words of the paper.\nEnergy is conserved in a closed sys-\ntem at all times.\nShared overlap line.\nEntropy grows, so energy spreads out.\nThe chapter ends here.\nA later chapter talks about engines.";

function linked(text: string, nth = 0) {
  const link = linkToChunk(chunks, quoteIn(document, text, nth));
  return link && [link.chunkId, chunks.find((c) => c.id === link.chunkId)!.text.slice(link.spanStart, link.spanEnd)];
}

describe("linkToChunk", () => {
  it("finds the exact span across a hyphenated line end", () => {
    expect(linked("closed system at all")).toEqual(["c0", "closed sys-\ntem at all"]);
  });

  it("treats lines that two chunks share as one place", () => {
    expect(chunkOverlap(chunks[0]!.text, chunks[1]!.text)).toBe("Shared overlap line.".length);
    expect(linked("overlap line")).toEqual(["c0", "overlap line"]);
    expect(linked("overlap line. Entropy grows")).toEqual(["c1", "overlap line.\nEntropy grows"]);
  });

  it("links a quote over a chunk border to the chunk it starts in", () => {
    expect(linked("chapter ends here. A later chapter")).toEqual(["c1", "chapter ends here."]);
  });

  it("gives up when the text is not in the chunks", () => {
    expect(linkToChunk(chunks, { needle: "caption", before: "", after: "" })).toBeNull();
    expect(linkToChunk([], quoteIn(document, "Entropy"))).toBeNull();
  });
});

describe("linkRendered", () => {
  it("covers list numbers that rendering removed", () => {
    const list = [{ id: "l", page: 1, text: "Steps:\n1. First step\n2. Second step\nEnd." }];
    const shown = "Steps:\nFirst step\nSecond step\nEnd.";
    const text = "step\nSecond step";
    const link = linkRendered(list, quoteIn(shown, text))!;
    expect(list[0]!.text.slice(link.spanStart, link.spanEnd)).toBe("step\n2. Second step");
    // The PDF still has the number, so it is part of the quote looked for there.
    expect(highlightQuote(list, { ...link, text })?.quote.needle).toBe(fold("step 2. Second step"));
  });
});

describe("chunksOnPages", () => {
  it("includes a chunk that started on an earlier page", () => {
    expect(chunksOnPages(chunks, 3, 3).map((c) => c.id)).toEqual(["c1"]);
    expect(chunksOnPages(chunks, 1, 1).map((c) => c.id)).toEqual(["c0"]);
    expect(chunksOnPages(chunks, 2, 2).map((c) => c.id)).toEqual(["c0", "c1"]);
    expect(chunksOnPages(chunks, 9, 9).map((c) => c.id)).toEqual(["c2"]);
  });
});

describe("highlightQuote", () => {
  it("takes the surroundings from the stored span", () => {
    const text = "energy";
    const spanStart = chunks[1]!.text.indexOf(text);
    const found = highlightQuote(chunks, { chunkId: "c1", text, spanStart, spanEnd: spanStart + 6 });
    expect(found).toMatchObject({ fromPage: 2, toPage: 4 });
    expect(found?.quote.before.endsWith(fold("Entropy grows, so"))).toBe(true);
    expect(found?.quote.after.startsWith("spreadsout.")).toBe(true);
  });

  it("reads a span inside the lines shared with the previous chunk", () => {
    const found = highlightQuote(chunks, { chunkId: "c1", text: "overlap", spanStart: 7, spanEnd: 14 });
    expect(found?.quote.before.endsWith("Shared")).toBe(true);
  });

  it("falls back to unique text when the span is unknown", () => {
    expect(highlightQuote(chunks, { chunkId: "c1", text: "spreads out", spanStart: 0, spanEnd: 0 })).not.toBeNull();
    const repeated = [{ id: "c", page: 1, text: "one word and one word" }];
    expect(highlightQuote(repeated, { chunkId: "c", text: "word", spanStart: 0, spanEnd: 0 })).toBeNull();
  });

  it("returns nothing for a chunk that is gone", () => {
    expect(highlightQuote(chunks, { chunkId: "old", text: "energy", spanStart: 0, spanEnd: 0 })).toBeNull();
    expect(highlightQuote(chunks, { text: "energy", spanStart: 0, spanEnd: 0 })).toBeNull();
  });
});

describe("flowPdfText", () => {
  it("joins the lines of a PDF paragraph and words split at a line end", () => {
    expect(flowPdfText("Işığın kırıl-\nması bir ortam\ndeğişiminde görülür.")).toBe("Işığın kırılması bir ortam değişiminde görülür.");
    expect(flowPdfText("e\uFB03cient\0 text")).toBe("efficient text");
  });

  it("keeps the hyphen of a compound the source has unbroken", () => {
    const source = [{ text: "This is a well-known state-of-the-art result." }];
    expect(flowPdfText("a well-\nknown exam-\nple, state-\nof-the-art", source)).toBe("a well-known example, state-of-the-art");
  });

  it("keeps hyphens that are not a word split, and bullet lines", () => {
    expect(flowPdfText("pages 10-\n12 of well-known work")).toBe("pages 10- 12 of well-known work");
    expect(flowPdfText("Steps:\n• first\nline\n• second")).toBe("Steps:\n• first line\n• second");
  });
});
