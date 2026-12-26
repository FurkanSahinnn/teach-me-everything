import { describe, expect, it } from "vitest";
import type { ChunkRecord, HighlightRecord } from "@/lib/db/types";
import { highlightMaterial, linkToHighlights, placeHighlights, placeLabel } from "./passages";

const chunk = (id: string, index: number, text: string, extra: Partial<ChunkRecord> = {}): ChunkRecord => ({
  id, index, text, sourceId: "s", workspaceId: "w", tokenCount: 1, createdAt: 1, ...extra,
});
const mark = (id: string, text: string, extra: Partial<HighlightRecord> = {}): HighlightRecord => ({
  id, text, sourceId: "s", workspaceId: "w", color: "c", spanStart: 0, spanEnd: 0, createdAt: 1, updatedAt: 1, ...extra,
});

const CHUNKS = [
  chunk("a", 0, "Light travels in straight lines. Light bends in glass.", { section: "## Light", page: 2 }),
  chunk("b", 1, "The **speed of\nlight** is constant.", { page: 3 }),
];

describe("placeHighlights", () => {
  it("orders by chunk, then by place in the chunk, not by creation", () => {
    const placed = placeHighlights([
      mark("late", "speed of light", { chunkId: "b", createdAt: 1 }),
      mark("second", "bends in glass", { chunkId: "a", createdAt: 2 }),
      mark("first", "straight lines", { chunkId: "a", createdAt: 3 }),
    ], CHUNKS);
    expect(placed.map((p) => p.highlight.id)).toEqual(["first", "second", "late"]);
  });

  it("finds rendered text in its markdown and gives the surroundings as context", () => {
    const [placed] = placeHighlights([mark("h", "speed of light", { chunkId: "b" })], CHUNKS);
    expect(placed?.chunk?.id).toBe("b");
    expect(placed?.context).toBe("The **speed of\nlight** is constant.");
  });

  it("gives no context when the highlight is the whole chunk or is not found in it", () => {
    const chunks = [chunk("a", 0, "Only this.")];
    expect(placeHighlights([mark("h", "Only this.", { chunkId: "a" })], chunks)[0]?.context).toBeUndefined();
    const lost = placeHighlights([mark("h", "Something else", { chunkId: "a" })], chunks)[0];
    expect(lost?.chunk?.id).toBe("a");
    expect(lost?.context).toBeUndefined();
  });

  it("cuts long surroundings at word boundaries", () => {
    const word = "word ".repeat(400);
    const [placed] = placeHighlights([mark("h", "MARK", { chunkId: "a" })], [chunk("a", 0, `${word}MARK ${word}`)]);
    expect(placed?.context).toMatch(/^… word .* MARK .* word …$/);
    expect(placed!.context!.length).toBeLessThan(1100);
  });

  it("finds the new chunk after a re-chunk only when the text is in exactly one", () => {
    const chunks = [chunk("n1", 0, "Atoms are small."), chunk("n2", 1, "Atoms bind. Electrons orbit the nucleus.")];
    const placed = placeHighlights([
      mark("twice", "Atoms", { chunkId: "gone" }),
      mark("once", "orbit the nucleus", { chunkId: "gone" }),
      mark("never", "Protons", {}),
    ], chunks);
    expect(placed.map((p) => [p.highlight.id, p.chunk?.id])).toEqual([
      ["once", "n2"], ["twice", undefined], ["never", undefined],
    ]);
  });
});

describe("highlights made on the PDF", () => {
  const rects = (page: number) => ({ pdfRects: [{ page, x: 0, y: 0, width: 0.1, height: 0.1 }] });

  it("have a page and a place in the order even without a chunk", () => {
    const placed = placeHighlights([
      mark("lost", "Nowhere"),
      mark("later", "speed of light", { chunkId: "b" }),
      mark("figure", "Fig. 1", rects(2)),
    ], CHUNKS);
    expect(placed.map((p) => p.highlight.id)).toEqual(["figure", "later", "lost"]);
    expect(placed.map((p) => placeLabel(p, "pdf", (tr) => tr))).toEqual(["s. 2", "s. 3", ""]);
  });

  it("show the page they were made on, not the one their chunk starts on", () => {
    const [placed] = placeHighlights([mark("h", "bends in glass", { chunkId: "a", ...rects(3) })], CHUNKS);
    expect(placeLabel(placed!, "pdf", (tr) => tr)).toBe("Light · s. 3");
  });
});

it("takes the surroundings of the occurrence that was marked", () => {
  const text = `Light is fast. ${"word ".repeat(300)}Light is bright.`;
  const spanStart = text.lastIndexOf("Light");
  const [placed] = placeHighlights(
    [mark("h", "Light", { chunkId: "a", spanStart, spanEnd: spanStart + 5 })], [chunk("a", 0, text)]);
  expect(placed?.context).toContain("Light is bright.");
  expect(placed?.context).not.toContain("fast");
});

it("finds PDF text whose line ends the reader joined", () => {
  const text = "An exam-\nple of well known method, and more.";
  const [placed] = placeHighlights([
    mark("h", "example of well known method", { chunkId: "a", spanStart: 3, spanEnd: text.indexOf(",") }),
  ], [chunk("a", 0, text)]);
  expect(placed?.context).toBe(text);
  const [searched] = placeHighlights([mark("h", "example of well known method")], [chunk("a", 0, text)]);
  expect(searched?.context).toBe(text);
});

describe("highlightMaterial", () => {
  it("numbers the passages and marks which part is highlighted", () => {
    const placed = placeHighlights([
      mark("h1", "bends in glass", { chunkId: "a", userNote: " Refraction! " }),
      mark("h2", "Not in the source", {}),
    ], CHUNKS);
    const [first, second] = highlightMaterial(placed);
    expect(first).toMatchObject({ index: 1, section: "Light", page: 2 });
    expect(first?.text).toContain("<highlighted>\nbends in glass\n</highlighted>");
    expect(first?.text).toContain("<reader_note>\nRefraction!\n</reader_note>");
    expect(first?.text).toContain("<context>\nLight travels in straight lines.");
    expect(second).toEqual({ index: 2, text: "<highlighted>\nNot in the source\n</highlighted>" });
  });
});

describe("linkToHighlights", () => {
  const placed = placeHighlights([
    mark("h1", "bends in glass", { chunkId: "a" }),
    mark("h2", "Not in the source", { chunkId: "gone" }),
  ], CHUNKS);

  type Item = { q: string; sourceChunkId?: string; sourceSection?: string };
  const link = (items: Item[], from = placed) => linkToHighlights(items, from);

  it("turns the number into the highlight's chunk id and section", () => {
    expect(link([{ q: "x", sourceChunkId: "#1", sourceSection: "made up" }]))
      .toEqual([{ q: "x", sourceChunkId: "a", sourceSection: "Light" }]);
  });

  it("leaves no link for a lost passage, an unknown number or a missing one", () => {
    expect(link([
      { q: "lost", sourceChunkId: "#2", sourceSection: "made up" },
      { q: "unknown", sourceChunkId: "#9" },
      { q: "missing", sourceSection: "made up" },
    ])).toEqual([{ q: "lost" }, { q: "unknown" }, { q: "missing" }]);
  });

  it("needs no number when only one passage was sent", () => {
    expect(link([{ q: "x" }], placed.slice(0, 1)))
      .toEqual([{ q: "x", sourceChunkId: "a", sourceSection: "Light" }]);
  });
});
