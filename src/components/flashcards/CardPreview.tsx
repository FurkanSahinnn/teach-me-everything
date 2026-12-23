"use client";

import { useLocalePick } from "@/i18n/IntlProvider";
import { hasCardFormatting } from "@/lib/cloze/card-markdown";
import { CardText } from "./CardText";

/** Shown under the fields only when the card will not look like what was typed. */
export function CardPreview({ question, answer }: { question: string; answer: string }) {
  const pick = useLocalePick();
  if (![question, answer].some(hasCardFormatting)) return null;
  return (
    <div className="space-y-2 rounded-[10px] border border-rule bg-paper-2 px-3 py-2">
      <p className="text-[12.5px] font-medium text-ink-2">{pick("Önizleme", "Preview")}</p>
      {question ? <CardText className="border-b border-rule-soft pb-2 text-[14px] break-words text-ink" text={question} /> : null}
      <CardText className="text-[13.5px] break-words" text={answer} />
    </div>
  );
}
