import { highlightPassageText } from "@/lib/ai/prompts/highlights";
import type { ChunkRecord, HighlightRecord, SourceType } from "@/lib/db/types";
import { stripMarkdownHeading } from "@/lib/reader/markdown";
import { charEnd, foldText, type FoldedText } from "@/lib/reader/quote-match";
import { linkToChunks } from "@/lib/study/chunk-ref";
import { pageLabel } from "@/lib/study/page-label";

/** Characters of source text shown to the model on each side of a highlight. */
const CONTEXT_CHARS = 500;

/** A highlight and where it is in the source's current chunks. */
export type PlacedHighlight = {
  highlight: HighlightRecord;
  /** Missing when the highlighted passage can no longer be located. */
  chunk?: ChunkRecord;
  /** Where it was marked on the PDF, otherwise where its chunk starts. */
  page?: number;
  section?: string;
  context?: string;
};

type Span = { start: number; end: number };

/** Text to compare: a selection holds rendered text, without inline markdown marks. */
const flatten = (text: string): FoldedText => foldText(text.replace(/[*_`]/g, " "));

function findSpan(chunk: ChunkRecord, highlight: HighlightRecord, flat: FoldedText, needle: string): Span | undefined {
  // The stored place tells repeated text apart.
  if (chunk.id === highlight.chunkId && highlight.spanEnd > highlight.spanStart) {
    return { start: highlight.spanStart, end: highlight.spanEnd };
  }
  const from = needle ? flat.flat.indexOf(needle) : -1;
  if (from < 0) return undefined;
  return { start: flat.origin[from]!, end: charEnd(chunk.text, flat.origin[from + needle.length - 1]!) };
}

function contextAround(text: string, span: Span): string | undefined {
  const before = text.slice(0, span.start);
  const after = text.slice(span.end);
  if (!/[\p{L}\p{N}]/u.test(before + after)) return undefined;
  const head = before.length > CONTEXT_CHARS ? `…${before.slice(-CONTEXT_CHARS).replace(/^\S+/, "")}` : before;
  const tail = after.length > CONTEXT_CHARS ? `${after.slice(0, CONTEXT_CHARS).replace(/\S+$/, "")}…` : after;
  return `${head}${text.slice(span.start, span.end)}${tail}`.trim();
}

/**
 * Highlights in document order. Splitting a source again replaces its chunks,
 * so a highlight may name one that is gone (or none at all). It is then placed
 * by its text, but only when exactly one chunk contains it; otherwise it stays
 * without a chunk, and without a page too it comes last.
 */
export function placeHighlights(
  highlights: readonly HighlightRecord[],
  chunks: readonly ChunkRecord[],
): PlacedHighlight[] {
  const byId = new Map(chunks.map((chunk) => [chunk.id, chunk]));
  const flats = new Map<string, FoldedText>();
  const flatOf = (chunk: ChunkRecord): FoldedText => {
    const known = flats.get(chunk.id) ?? flatten(chunk.text);
    flats.set(chunk.id, known);
    return known;
  };

  const placed = highlights.map((highlight) => {
    const needle = flatten(highlight.text).flat;
    let chunk = highlight.chunkId ? byId.get(highlight.chunkId) : undefined;
    if (!chunk && needle) {
      const matches = chunks.filter((candidate) => flatOf(candidate).flat.includes(needle));
      if (matches.length === 1) chunk = matches[0];
    }
    const span = chunk ? findSpan(chunk, highlight, flatOf(chunk), needle) : undefined;
    const context = chunk && span ? contextAround(chunk.text, span) : undefined;
    const section = stripMarkdownHeading(chunk?.section ?? chunk?.headings?.[0] ?? "");
    const page = highlight.pdfRects?.[0]?.page ?? chunk?.page;
    // Without a chunk, the page still says between which chunks it belongs.
    const index = chunk?.index ?? (page === undefined
      ? undefined
      : chunks.reduce((last, { index: at, page: starts }) => (starts !== undefined && starts <= page ? Math.max(last, at) : last), -1));
    return {
      order: [index ?? Infinity, span?.start ?? Infinity, highlight.createdAt] as const,
      item: {
        highlight,
        ...(chunk ? { chunk } : {}),
        ...(page !== undefined ? { page } : {}),
        ...(section ? { section } : {}),
        ...(context ? { context } : {}),
      } satisfies PlacedHighlight,
    };
  });

  return placed
    .sort((a, b) => {
      const at = a.order.findIndex((value, i) => value !== b.order[i]);
      return at < 0 ? 0 : a.order[at]! - b.order[at]!;
    })
    .map((entry) => entry.item);
}

/** Section and page of a highlight, as far as they are known. */
export function placeLabel(
  { page, section }: PlacedHighlight,
  sourceType: SourceType,
  pick: (tr: string, en: string) => string,
): string {
  return [section, page === undefined ? undefined : pageLabel(sourceType, page, pick)].filter(Boolean).join(" · ");
}

/** What a generator is sent: one numbered block per highlight, from 1. */
export function highlightMaterial(
  placed: readonly PlacedHighlight[],
): { index: number; text: string; section?: string; page?: number }[] {
  return placed.map(({ highlight, page, section, context }, i) => {
    const note = highlight.userNote?.trim();
    return {
      index: i + 1,
      ...(section ? { section } : {}),
      ...(page !== undefined ? { page } : {}),
      text: highlightPassageText({ text: highlight.text, ...(note ? { note } : {}), ...(context ? { context } : {}) }),
    };
  });
}

/**
 * Replaces the `#N` of generated items with the chunk of the N-th highlight.
 * An item without a certain chunk gets no link and no section either: a section
 * the model made up would lead to the wrong place.
 */
export function linkToHighlights<T extends { sourceChunkId?: string | undefined; sourceSection?: string | undefined }>(
  items: readonly T[],
  placed: readonly PlacedHighlight[],
): T[] {
  const targets = placed.flatMap(({ chunk, section }, i) =>
    chunk ? [{ id: chunk.id, index: i + 1, section }] : []);
  return linkToChunks(items.map((item) => {
    const next = { ...item };
    delete next.sourceSection;
    // Everything comes from the only passage, whatever number the model wrote.
    if (placed.length === 1) next.sourceChunkId = "#1";
    return next;
  }), targets);
}
