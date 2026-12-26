import type { PdfHighlightRect } from "@/lib/db/types";
import { foldDom, foldedRange, textSpans, type FoldedDom } from "@/lib/reader/dom-text";
import { toPageBoxes, type Box } from "@/lib/reader/pdf-highlights";
import { locateOnPage, makeQuote, type Quote } from "@/lib/reader/quote-match";

const folded = new WeakMap<Element, FoldedDom>();

/** A page's text layer is filled once and never changes afterwards. */
function pageText(textLayer: Element): FoldedDom {
  let text = folded.get(textLayer);
  if (!text) {
    text = foldDom([textLayer]);
    folded.set(textLayer, text);
  }
  return text;
}

/** Page fractions of a range of the page's folded text. The page must be laid out. */
function boxesOf(page: HTMLElement, text: FoldedDom, from: number, to: number): Box[] {
  const rects = textSpans(text, from, to).flatMap(({ node, start, end }) => {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    return [...range.getClientRects()];
  });
  return toPageBoxes(rects, page.getBoundingClientRect(), Number(page.dataset.rotation) || 0);
}

/** Where a quote from another view is on this page. Empty if it is not there. */
export function quoteBoxes(page: HTMLElement, textLayer: Element, quote: Quote): Box[] {
  const text = pageText(textLayer);
  const found = locateOnPage(text.flat, quote);
  return found ? boxesOf(page, text, found.from, found.to) : [];
}

export type PdfSelection = {
  rects: PdfHighlightRect[];
  quote: Quote;
  firstPage: number;
  lastPage: number;
};

/** Reads the selected text and its place on each page from the PDF text layers. */
export function readPdfSelection(selection: Selection | null): PdfSelection | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const rects: PdfHighlightRect[] = [];
  const pages: number[] = [];
  let needle = "";
  let before = "";
  let after = "";
  for (const page of document.querySelectorAll<HTMLElement>("[data-pdf-scroll] [data-page-number]")) {
    const textLayer = range.intersectsNode(page) ? page.querySelector(".textLayer") : null;
    if (!textLayer) continue;
    const text = pageText(textLayer);
    const part = foldedRange(text, range);
    if (!part) continue;
    const quote = makeQuote(text.flat, part.from, part.to);
    const number = Number(page.dataset.pageNumber);
    if (pages.length === 0) before = quote.before;
    needle += quote.needle;
    after = quote.after;
    pages.push(number);
    for (const box of boxesOf(page, text, part.from, part.to)) rects.push({ page: number, ...box });
  }
  if (rects.length === 0) return null;
  return { rects, quote: { needle, before, after }, firstPage: pages[0]!, lastPage: pages.at(-1)! };
}
