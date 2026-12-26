"use client";

import { ArrowRight, Trash2 } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { deleteHighlight } from "@/lib/db/highlights";
import type { SourceType } from "@/lib/db/types";
import { placeLabel, type PlacedHighlight } from "@/lib/highlights/passages";
import { cn } from "@/lib/utils/cn";

const ACTION =
  "inline-flex items-center gap-1.5 rounded-xs text-xs font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent";

type Props = {
  item: PlacedHighlight;
  sourceType: SourceType;
  chosen: boolean;
  onChoose: (include: boolean) => void;
  onJump?: (chunkId: string) => void;
};

export function HighlightItem({ item, sourceType, chosen, onChoose, onJump }: Props) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const inputId = useId();
  const [confirming, setConfirming] = useState(false);
  const { highlight, chunk } = item;
  const place = placeLabel(item, sourceType, pick);
  const note = highlight.userNote?.trim();
  const jumpLabel = <>{pick("Kaynakta aç", "Open in source")} <ArrowRight className="size-3.5" aria-hidden /></>;

  async function remove(): Promise<void> {
    try {
      await deleteHighlight(highlight.id);
    } catch {
      toast({ variant: "error", title: pick("Vurgu silinemedi", "Could not delete the highlight") });
    }
  }

  return (
    <li className="flex items-start gap-3 rounded-xl border border-rule bg-paper-2 p-3">
      <input
        id={inputId}
        type="checkbox"
        checked={chosen}
        onChange={(event) => onChoose(event.target.checked)}
        className="mt-1 size-4 shrink-0 cursor-pointer accent-accent"
      />
      <div className="min-w-0 flex-1 border-l-2 pl-3" style={{ borderColor: highlight.color }}>
        <label htmlFor={inputId} className="block cursor-pointer whitespace-pre-line text-sm leading-6 text-ink [overflow-wrap:anywhere]">
          {highlight.text}
        </label>
        {note ? (
          <p className="mt-1.5 whitespace-pre-line text-[13px] leading-5 text-ink-2 [overflow-wrap:anywhere]">
            <span className="font-semibold">{pick("Notun:", "Your note:")}</span> {note}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-3">
          {place || !chunk ? (
            <span className="min-w-0 truncate" title={place}>
              {chunk ? place : pick("Kaynaktaki yeri bulunamadı", "Its place in the source was not found")}
            </span>
          ) : null}
          {!chunk ? null : onJump ? (
            <button type="button" className={cn(ACTION, "text-accent-ink")} onClick={() => onJump(chunk.id)}>{jumpLabel}</button>
          ) : (
            <Link href={`/w/${highlight.workspaceId}/read/${highlight.sourceId}?chunk=${encodeURIComponent(chunk.id)}`} className={cn(ACTION, "text-accent-ink")}>
              {jumpLabel}
            </Link>
          )}
          <button
            type="button"
            className={cn(ACTION, confirming ? "text-err" : "text-ink-3 hover:text-err")}
            onBlur={() => setConfirming(false)}
            onClick={() => {
              if (confirming) void remove();
              else setConfirming(true);
            }}
          >
            <Trash2 className="size-3.5" aria-hidden />
            {confirming ? pick("Silmek için tekrar bas", "Press again to delete") : pick("Sil", "Delete")}
          </button>
        </div>
      </div>
    </li>
  );
}
