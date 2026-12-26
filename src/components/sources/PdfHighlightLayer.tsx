"use client";

import { useEffect, useMemo, useState, type RefObject } from "react";
import { quoteBoxes } from "@/components/sources/pdf-text-layer";
import { rotateBox, type Box, type PdfHighlightItem } from "@/lib/reader/pdf-highlights";

const NONE: ReadonlyMap<string, readonly Box[]> = new Map();

/**
 * The highlights of one rendered page, between its canvas and its text layer.
 * It never takes the pointer, so selecting text works as before.
 */
export function PdfHighlightLayer({
  pageNumber,
  rotation,
  items,
  pageRef,
  textLayer,
}: {
  pageNumber: number;
  rotation: number;
  items: readonly PdfHighlightItem[];
  pageRef: RefObject<HTMLElement | null>;
  /** The page's text layer once its text is in place. */
  textLayer: HTMLElement | null;
}) {
  const onPage = useMemo(
    () => items.filter((item) => item.fromPage <= pageNumber && pageNumber <= item.toPage),
    [items, pageNumber],
  );
  const [found, setFound] = useState(NONE);

  useEffect(() => {
    const page = pageRef.current;
    const quotes = onPage.filter((item) => "quote" in item);
    if (!page || !textLayer || quotes.length === 0) return;
    // The viewer stays mounted while the reading view is open. Text has no
    // position until the page is shown again.
    const observer = new ResizeObserver(() => {
      if (!page.clientWidth) return;
      observer.disconnect();
      setFound(new Map(quotes.map((item) => [item.id, quoteBoxes(page, textLayer, item.quote)])));
    });
    observer.observe(page);
    return () => observer.disconnect();
  }, [onPage, pageRef, textLayer]);

  const drawn = onPage.flatMap((item) => {
    const boxes = "rects" in item ? item.rects.filter((rect) => rect.page === pageNumber) : found.get(item.id) ?? [];
    return boxes.length ? [{ id: item.id, color: item.color, boxes }] : [];
  });
  if (drawn.length === 0) return null;

  return (
    // Multiplied with the page, so black text stays black in every theme.
    <div aria-hidden className="pointer-events-none absolute inset-0 z-1 mix-blend-multiply">
      {drawn.map(({ id, color, boxes }) => (
        // One opacity for the whole highlight: touching lines do not add up.
        <div key={id} data-pdf-highlight={id} className="opacity-40">
          {boxes.map((stored, i) => {
            const box = rotateBox(stored, rotation);
            return (
              <div
                key={i}
                className="absolute rounded-[2px]"
                style={{
                  left: `${box.x * 100}%`,
                  top: `${box.y * 100}%`,
                  width: `${box.width * 100}%`,
                  height: `${box.height * 100}%`,
                  backgroundColor: color,
                }}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
