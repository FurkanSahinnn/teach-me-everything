"use client";

import { useCallback } from "react";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { useLocalePick } from "@/i18n/IntlProvider";
import { type CardMarkdownOptions, renderCardHtml } from "@/lib/cloze/card-markdown";
import { cn } from "@/lib/utils/cn";

// A long formula scrolls inside the card instead of widening the page.
const BLOCK = "max-w-full overflow-x-auto overflow-y-hidden [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden";
// `.markdown-preview mark` is the note highlighter; the revealed word uses the accent.
const ANSWER =
  "[&_mark.card-cloze-answer]:!bg-accent-wash [&_mark.card-cloze-answer]:!text-accent-ink [&_.katex_.card-cloze-answer]:text-accent-ink [&_.katex_.card-cloze-blank]:text-accent-ink";

/**
 * One side of a flashcard, with its Markdown and math. `cloze` turns `text` into
 * the marked sentence of a fill-in-the-blank card.
 */
export function CardText({
  text,
  cloze,
  compact = false,
  className,
}: {
  text: string;
  cloze?: CardMarkdownOptions["cloze"];
  /** One line for lists; the caller clamps or truncates it. */
  compact?: boolean;
  className?: string;
}) {
  const pick = useLocalePick();
  const index = cloze?.index;
  const revealed = cloze?.revealed ?? false;
  const render = useCallback(
    (value: string) =>
      renderCardHtml(value, {
        compact,
        ...(index === undefined ? {} : { cloze: { index, revealed } }),
        labels: {
          blank: pick("boşluk", "blank"),
          hint: (hint) => pick(`boşluk, ipucu: ${hint}`, `blank, hint: ${hint}`),
        },
      }),
    [compact, index, revealed, pick],
  );
  return <MarkdownPreview text={text} render={render} className={cn("min-w-0", !compact && BLOCK, ANSWER, className)} />;
}
