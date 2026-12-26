// Finds a quote again in another copy of the same text: PDF text layer,
// stored chunk, or rendered reading view. The copies disagree about line
// breaks, hyphenation at line ends and ligatures, so all comparisons run on
// folded text. Pure: no DOM, no Dexie.

import type { ChunkRecord, HighlightRecord } from "@/lib/db/types";

/** Text without white space and hyphens; `origin[i]` is where `flat[i]` came from. */
export type FoldedText = { flat: string; origin: number[] };

/** A folded quote and the folded text around it. */
export type Quote = { needle: string; before: string; after: string };

export type ChunkSpan = Required<Pick<HighlightRecord, "spanStart" | "spanEnd">> & { chunkId: string };

type Chunk = Pick<ChunkRecord, "id" | "text" | "page">;

/** How much surrounding text a quote carries: enough to pass repeated phrases. */
const CONTEXT = 240;
/** Shortest part of a quote that is looked for alone when a page ends inside it. */
const MIN_PART = 12;

const IGNORED = /[\s\p{Cc}\p{Cf}\u2010\u2011-]/gu;

// A document uses few different characters, so each is worked out once.
const foldedChars = new Map<string, string>();

function foldChar(char: string): string {
  let folded = foldedChars.get(char);
  if (folded === undefined) {
    // NFKD also makes a precomposed letter equal to letter + accent.
    folded = char.normalize("NFKD").replace(IGNORED, "");
    foldedChars.set(char, folded);
  }
  return folded;
}

export function foldText(text: string): FoldedText {
  let flat = "";
  const origin: number[] = [];
  for (let i = 0; i < text.length;) {
    const code = text.codePointAt(i)!;
    const char = String.fromCodePoint(code);
    const folded = code > 0x20 && code < 0x7f && code !== 0x2d ? char : foldChar(char);
    for (let k = 0; k < folded.length; k += 1) origin.push(i);
    flat += folded;
    i += char.length;
  }
  return { flat, origin };
}

/** Offset just after the source character that starts at `offset`. */
export function charEnd(text: string, offset: number): number {
  return offset + (text.codePointAt(offset)! > 0xffff ? 2 : 1);
}

export function makeQuote(flat: string, from: number, to: number): Quote {
  return {
    needle: flat.slice(from, to),
    before: flat.slice(Math.max(0, from - CONTEXT), from),
    after: flat.slice(to, to + CONTEXT),
  };
}

/**
 * Matching characters just before `end`. They agree if nothing differs up to
 * the end of either text: a document that repeats a paragraph with one number
 * changed would otherwise be matched in the wrong place.
 */
function matchLeft(haystack: string, end: number, before: string): { score: number; agrees: boolean } {
  const available = Math.min(end, before.length);
  let score = 0;
  while (score < available && haystack[end - 1 - score] === before[before.length - 1 - score]) score += 1;
  return { score, agrees: score === available };
}

function matchRight(haystack: string, start: number, after: string): { score: number; agrees: boolean } {
  const available = Math.min(haystack.length - start, after.length);
  let score = 0;
  while (score < available && haystack[start + score] === after[score]) score += 1;
  return { score, agrees: score === available };
}

/**
 * Where the quote is in `haystack`, or null when no place, or more than one,
 * fits its surroundings. `lenient` accepts surroundings that differ (rendered
 * Markdown has lost its syntax) but still refuses to choose between equals.
 */
export function locateQuote(haystack: string, quote: Quote, lenient = false): number | null {
  const { needle, before, after } = quote;
  if (!needle) return null;
  let best: number | null = null;
  let bestScore = -1;
  let tie = false;
  for (let index = haystack.indexOf(needle); index >= 0; index = haystack.indexOf(needle, index + 1)) {
    const left = matchLeft(haystack, index, before);
    const right = matchRight(haystack, index + needle.length, after);
    if (!lenient && !(left.agrees && right.agrees)) continue;
    const score = left.score + right.score;
    if (score > bestScore) {
      best = index;
      bestScore = score;
      tie = false;
    } else if (score === bestScore) {
      tie = true;
    }
  }
  return tie ? null : best;
}

/**
 * The part of a quote that is on one page, as a range of the page's folded
 * text. A quote can start on an earlier page or continue on a later one.
 */
export function locateOnPage(page: string, quote: Quote): { from: number; to: number } | null {
  const { needle, before, after } = quote;
  const whole = locateQuote(page, quote);
  if (whole !== null) return { from: whole, to: whole + needle.length };
  const longest = Math.min(needle.length - 1, page.length);
  for (let size = longest; size >= MIN_PART; size -= 1) {
    const from = page.length - size;
    if (page.endsWith(needle.slice(0, size)) && matchLeft(page, from, before).agrees) {
      return { from, to: page.length };
    }
  }
  for (let size = longest; size >= MIN_PART; size -= 1) {
    if (page.startsWith(needle.slice(-size)) && matchRight(page, size, after).agrees) {
      return { from: 0, to: size };
    }
  }
  return page.length >= MIN_PART && needle.includes(page) ? { from: 0, to: page.length } : null;
}

/** Length of the lines `next` repeats from the end of `previous` (chunk overlap). */
export function chunkOverlap(previous: string, next: string): number {
  // The chunker repeats at most 100 tokens; the margin covers older sources.
  const limit = Math.min(next.length, 1000);
  let overlap = 0;
  for (let end = next.indexOf("\n"); end >= 0 && end <= limit; end = next.indexOf("\n", end + 1)) {
    const start = previous.length - end;
    if (start >= 0 && (start === 0 || previous[start - 1] === "\n") && previous.endsWith(next.slice(0, end))) {
      overlap = end;
    }
  }
  return overlap;
}

/** Consecutive chunks as one folded text, without the lines they share. */
type JoinedChunks = {
  flat: string;
  /** `base` is where the chunk's own folded text begins, shared lines included. */
  parts: { chunk: Chunk; folded: FoldedText; base: number }[];
};

const foldedChunks = new WeakMap<Chunk, FoldedText>();

function foldChunk(chunk: Chunk): FoldedText {
  let folded = foldedChunks.get(chunk);
  if (!folded) {
    folded = foldText(chunk.text);
    foldedChunks.set(chunk, folded);
  }
  return folded;
}

function joinChunks(chunks: readonly Chunk[]): JoinedChunks {
  let flat = "";
  const parts: JoinedChunks["parts"] = [];
  for (const [i, chunk] of chunks.entries()) {
    const folded = foldChunk(chunk);
    const previous = chunks[i - 1];
    const shared = previous ? foldText(chunk.text.slice(0, chunkOverlap(previous.text, chunk.text))).flat.length : 0;
    parts.push({ chunk, folded, base: flat.length - shared });
    flat += folded.flat.slice(shared);
  }
  return { flat, parts };
}

const LIST_MARKER = /^[ \t]*(?:\d{1,9}[.)]|[-+*>]|#{1,6})(?=\s)/gm;

/**
 * Rendering turns "1. Title" into a list item, and its number is no longer
 * text. Blanks of the same length keep all offsets valid.
 */
function withoutListMarkers(text: string): string {
  return text.replace(LIST_MARKER, (marker) => " ".repeat(marker.length));
}

/** `linkToChunk` for text selected in the rendered reading view. */
export function linkRendered(chunks: readonly Chunk[], quote: Quote): ChunkSpan | null {
  return linkToChunk(chunks, quote, true)
    ?? linkToChunk(chunks.map((chunk) => ({ ...chunk, text: withoutListMarkers(chunk.text) })), quote, true);
}

/** A highlight's text as the reading view renders it, or null without a span. */
export function renderedNeedle(chunk: Chunk, { spanStart, spanEnd }: Pick<HighlightRecord, "spanStart" | "spanEnd">): string | null {
  if (spanEnd <= spanStart) return null;
  // Whole lines, one character past the span: a marker needs its surroundings.
  const lineStart = spanStart === 0 ? 0 : chunk.text.lastIndexOf("\n", spanStart - 1) + 1;
  const masked = withoutListMarkers(chunk.text.slice(lineStart, spanEnd + 1));
  return foldText(masked.slice(spanStart - lineStart, spanEnd - lineStart)).flat || null;
}

/**
 * Finds the chunk a quote starts in. A quote that runs into the next chunk is
 * linked to its first one, with the span cut at that chunk's end.
 */
export function linkToChunk(chunks: readonly Chunk[], quote: Quote, lenient = false): ChunkSpan | null {
  const { flat, parts } = joinChunks(chunks);
  const start = locateQuote(flat, quote, lenient);
  if (start === null) return null;
  const end = start + quote.needle.length;
  const holds = (part: JoinedChunks["parts"][number], to: number) =>
    part.base <= start && to <= part.base + part.folded.flat.length;
  const part = parts.find((p) => holds(p, end)) ?? parts.find((p) => holds(p, start + 1));
  if (!part) return null;
  const { chunk, folded, base } = part;
  const last = folded.origin[Math.min(end - base, folded.origin.length) - 1]!;
  return { chunkId: chunk.id, spanStart: folded.origin[start - base]!, spanEnd: charEnd(chunk.text, last) };
}

/** Chunks that can hold text of the given pages. A chunk stores its first page only. */
export function chunksOnPages<T extends Chunk>(chunks: readonly T[], first: number, last: number): T[] {
  return chunks.filter((chunk, i) => {
    const end = chunks[i + 1]?.page ?? Infinity;
    return (chunk.page ?? first) <= last && end >= first;
  });
}

/**
 * A stored highlight as a quote with its surroundings in the chunk text, and
 * the pages it can be on. Null when the chunk is gone or the text is not in it
 * at a known place.
 */
export function highlightQuote(
  chunks: readonly Chunk[],
  highlight: Pick<HighlightRecord, "chunkId" | "text" | "spanStart" | "spanEnd">,
): { quote: Quote; fromPage: number | undefined; toPage: number } | null {
  const index = highlight.chunkId ? chunks.findIndex((c) => c.id === highlight.chunkId) : -1;
  const chunk = chunks[index];
  let needle = foldText(highlight.text).flat;
  if (!chunk || !needle) return null;
  // Selected as rendered: the span also covers the list numbers left out there.
  if (needle === renderedNeedle(chunk, highlight)) {
    needle = foldText(chunk.text.slice(highlight.spanStart, highlight.spanEnd)).flat;
  }

  const first = Math.max(0, index - 1);
  let last = index + 1;
  for (let room = needle.length; room > 0 && last < chunks.length; last += 1) room -= chunks[last]!.text.length;
  const { flat, parts } = joinChunks(chunks.slice(first, last + 1));
  const own = parts[index - first]!;

  const offset = own.folded.origin.findIndex((source) => source >= highlight.spanStart);
  let start = own.base + Math.max(offset, 0);
  if (!flat.startsWith(needle, start)) {
    // Older rows, and text that Markdown rendering changed, have no usable span.
    start = flat.indexOf(needle, own.base);
    if (start < 0 || start >= own.base + own.folded.flat.length || flat.indexOf(needle, start + 1) >= 0) return null;
  }
  const end = start + needle.length;
  const after = parts.find((p) => p.base >= end);
  return {
    quote: makeQuote(flat, start, end),
    fromPage: chunk.page,
    toPage: after ? after.chunk.page ?? Infinity : Infinity,
  };
}

const LIGATURES = /[\uFB00-\uFB06]/g;

/**
 * Selected PDF text as running text. A PDF breaks every line, so the breaks
 * are joined. A word split at a line end is put together again, but a compound
 * keeps its hyphen if `source` also has it unbroken ("well-known"). A line that
 * starts with a bullet keeps its own line.
 */
export function flowPdfText(text: string, source: readonly Pick<Chunk, "text">[] = []): string {
  return text
    .replace(/\0/g, "")
    .replace(LIGATURES, (c) => c.normalize("NFKC"))
    .replace(/(\p{L}+)([\u00AD\u2010-])\s*\n\s*(\p{Ll}+)/gu, (_, start: string, hyphen: string, end: string) => {
      const compound = `${start}-${end}`;
      const kept = hyphen !== "\u00AD" && source.some((chunk) => chunk.text.includes(compound));
      return kept ? compound : start + end;
    })
    .replace(/\s*\n\s*(?![•▪◦‣])/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
}
