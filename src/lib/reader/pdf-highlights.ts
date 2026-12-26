// Geometry of highlights on a PDF page, and the plan of what to draw where.
// Stored rectangles are fractions of the page at rotation 0, so zoom, fit mode
// and rotation never change them. Pure: no DOM.

import type { ChunkRecord, HighlightRecord, PdfHighlightRect } from "@/lib/db/types";
import { highlightQuote, type Quote } from "./quote-match";

export type Box = { x: number; y: number; width: number; height: number };

/** Turns a box in page fractions clockwise by a multiple of 90 degrees. */
export function rotateBox({ x, y, width, height }: Box, rotation: number): Box {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x: 1 - y - height, y: x, width: height, height: width };
    case 180:
      return { x: 1 - x - width, y: 1 - y - height, width, height };
    case 270:
      return { x: y, y: 1 - x - width, width: height, height: width };
    default:
      return { x, y, width, height };
  }
}

/** Joins neighbouring boxes of one text line, so word gaps are filled. */
function mergeLines(boxes: readonly Box[]): Box[] {
  const lines: Box[] = [];
  for (const box of boxes) {
    const line = lines.at(-1);
    if (line) {
      const height = Math.min(line.height, box.height);
      const overlap = Math.min(line.y + line.height, box.y + box.height) - Math.max(line.y, box.y);
      const gap = Math.max(line.x, box.x) - Math.min(line.x + line.width, box.x + box.width);
      // Justified lines can have wide word gaps; a wider one is another column.
      if (overlap >= height * 0.6 && gap <= height * 2) {
        const x = Math.min(line.x, box.x);
        const y = Math.min(line.y, box.y);
        line.width = Math.max(line.x + line.width, box.x + box.width) - x;
        line.height = Math.max(line.y + line.height, box.y + box.height) - y;
        line.x = x;
        line.y = y;
        continue;
      }
    }
    lines.push({ ...box });
  }
  return lines;
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/**
 * Client rectangles of text on one displayed page → stored page fractions.
 * `page` is the page element's client rectangle at `rotation`.
 */
export function toPageBoxes(rects: readonly Box[], page: Box, rotation: number): Box[] {
  if (!page.width || !page.height) return [];
  const turned = rotation === 90 || rotation === 270;
  const width = turned ? page.height : page.width;
  const height = turned ? page.width : page.height;
  // Merging compares gaps with line heights, so it needs one unit on both axes.
  const upright = rects.flatMap((rect) => {
    if (rect.width < 0.5 || rect.height < 0.5) return [];
    const box = rotateBox(
      {
        x: (rect.x - page.x) / page.width,
        y: (rect.y - page.y) / page.height,
        width: rect.width / page.width,
        height: rect.height / page.height,
      },
      -rotation,
    );
    const left = Math.max(0, box.x);
    const top = Math.max(0, box.y);
    const right = Math.min(1, box.x + box.width);
    const bottom = Math.min(1, box.y + box.height);
    if (right <= left || bottom <= top) return [];
    return [{ x: left * width, y: top * height, width: (right - left) * width, height: (bottom - top) * height }];
  });
  return mergeLines(upright).map((box) => ({
    x: round(box.x / width),
    y: round(box.y / height),
    width: round(box.width / width),
    height: round(box.height / height),
  }));
}

/** What to draw for one highlight: known rectangles, or a quote to look for. */
export type PdfHighlightItem = {
  id: string;
  color: string;
  fromPage: number;
  toPage: number;
} & ({ rects: readonly PdfHighlightRect[] } | { quote: Quote });

/**
 * A highlight made on the PDF is drawn where it was made. One made in the
 * reading view is looked up by its text, only on the pages its chunk covers.
 */
export function planPdfHighlights(
  highlights: readonly HighlightRecord[],
  chunks: readonly ChunkRecord[],
): PdfHighlightItem[] {
  return highlights.flatMap((highlight): PdfHighlightItem[] => {
    const { id, color, pdfRects } = highlight;
    if (pdfRects?.length) {
      const pages = pdfRects.map((rect) => rect.page);
      return [{ id, color, rects: pdfRects, fromPage: Math.min(...pages), toPage: Math.max(...pages) }];
    }
    const found = highlightQuote(chunks, highlight);
    if (!found || found.fromPage === undefined) return [];
    return [{ id, color, quote: found.quote, fromPage: found.fromPage, toPage: found.toPage }];
  });
}
