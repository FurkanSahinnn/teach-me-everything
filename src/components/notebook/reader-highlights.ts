import type { ChunkRecord, HighlightRecord } from "@/lib/db/types";
import { foldDom, foldedRange, textSpans, type FoldedDom } from "@/lib/reader/dom-text";
import {
  chunkOverlap,
  foldText,
  highlightQuote,
  linkRendered,
  locateQuote,
  makeQuote,
  renderedNeedle,
  type ChunkSpan,
} from "@/lib/reader/quote-match";

const MARK = "mark[data-highlight]";
const TEXT = ".markdown-preview";

/** The chunk a DOM selection starts in, from the reading view's section ids. */
export function selectedChunkId(selection: Selection | null): string | undefined {
  if (!selection || selection.rangeCount === 0) return undefined;
  const start = selection.getRangeAt(0).startContainer;
  const element = start instanceof Element ? start : start.parentElement;
  return element?.closest("[data-reader-chunk]")?.id.replace(/^chunk-/, "") || undefined;
}

/**
 * Where the selected text is in the stored chunk text. Null when Markdown
 * rendering changed it too much to tell which place was selected.
 */
export function selectedChunkSpan(selection: Selection | null, chunks: readonly ChunkRecord[]): ChunkSpan | null {
  const chunkId = selectedChunkId(selection);
  const index = chunks.findIndex((chunk) => chunk.id === chunkId);
  const section = document.getElementById(`chunk-${chunkId}`);
  if (!selection || index < 0 || !section) return null;
  // A selection can run into the next section.
  const sections = [section, section.nextElementSibling].filter((el) => el !== null);
  const text = foldDom(sections.flatMap((el) => [...el.querySelectorAll(TEXT)]));
  const part = foldedRange(text, selection.getRangeAt(0));
  if (!part) return null;
  return linkRendered(chunks.slice(index, index + 2), makeQuote(text.flat, part.from, part.to));
}

/**
 * Wraps the stored quotes of `root`'s chunks in <mark>. Matching ignores white
 * space, because a selection and the rendered text nodes disagree about line
 * breaks. A quote that is no longer found is simply left unmarked. Only the
 * markdown containers are touched: their DOM is not reconciled by React.
 */
export function applyHighlights(
  root: HTMLElement,
  highlights: readonly HighlightRecord[],
  chunks: readonly ChunkRecord[],
): void {
  for (const mark of root.querySelectorAll(MARK)) {
    const parent = mark.parentNode!;
    mark.replaceWith(...mark.childNodes);
    parent.normalize();
  }
  for (const highlight of highlights) {
    if (!highlight.chunkId) continue;
    const section = root.querySelector(`[id="chunk-${highlight.chunkId}"]`);
    if (section) markHighlight(section, highlight, chunks);
  }
}

function markHighlight(section: Element, highlight: HighlightRecord, chunks: readonly ChunkRecord[]): void {
  const quote = highlightQuote(chunks, highlight)?.quote ?? {
    needle: foldText(highlight.text).flat,
    before: "",
    after: "",
  };
  const own = foldDom(section.querySelectorAll(TEXT));
  let text = own;
  if (!own.flat.includes(quote.needle)) {
    const chunk = chunks.find((c) => c.id === highlight.chunkId);
    const rendered = chunk && renderedNeedle(chunk, highlight);
    if (rendered && own.flat.includes(rendered)) quote.needle = rendered;
    else text = withNextSection(own, section, highlight, chunks);
  }
  let from = locateQuote(text.flat, quote, true);
  // Reading highlights always marked the first match. A PDF highlight has its
  // own place on the page, so it is left out here rather than put in the wrong one.
  if (from === null && !highlight.pdfRects) from = text.flat.indexOf(quote.needle);
  if (from === null || from < 0 || from >= own.flat.length) return;
  mark(text, from, from + quote.needle.length);
}

/** The section's text continued by the next one, without the lines they share. */
function withNextSection(
  own: FoldedDom,
  section: Element,
  highlight: HighlightRecord,
  chunks: readonly ChunkRecord[],
): FoldedDom {
  const index = chunks.findIndex((chunk) => chunk.id === highlight.chunkId);
  const chunk = chunks[index];
  const following = chunks[index + 1];
  const next = section.nextElementSibling;
  if (!chunk || !following || next?.id !== `chunk-${following.id}`) return own;
  const more = foldDom(next.querySelectorAll(TEXT));
  const shared = foldText(following.text.slice(0, chunkOverlap(chunk.text, following.text))).flat;
  const skip = more.flat.startsWith(shared) ? shared.length : 0;
  return { flat: own.flat + more.flat.slice(skip), origin: [...own.origin, ...more.origin.slice(skip)] };
}

function mark(text: FoldedDom, from: number, to: number): void {
  for (const { node, start, end } of textSpans(text, from, to)) {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    const element = document.createElement("mark");
    element.dataset.highlight = "";
    element.className = "rounded-[3px] bg-accent-soft/60 text-inherit";
    range.surroundContents(element);
  }
}
